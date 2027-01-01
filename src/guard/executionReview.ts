/* Production Guard · one execution review for every terminal path (Phase 10C).
 *
 * Ask Glyph’s Run command, Suggest command’s Run, Terminal Pilot and workflows
 * all prepare the same review before anything reaches a shell. A review
 * answers: what exactly runs, in which terminal and session, on this computer
 * or which SSH host, in which folder, against which Kubernetes context, cloud
 * profile, Terraform workspace or other target, what it is expected to do, and
 * at which protection level. Every fact says whether Glyph verified it.
 *
 * The decision follows the policy (policy.ts):
 *   - Production protected: nothing runs. A verified terminal can receive the
 *     command at its prompt without Enter, or it can be copied.
 *   - Reviewed execution: each command waits for its own approval.
 *   - Trusted development: plain local work runs; anything destructive,
 *     unknown, infrastructure-changing, elevated, credential-revealing, or
 *     caught by the older safeguards still waits for approval.
 *
 * An approval is bound to the exact command, terminal session and PTY
 * generation, location, folder, the repository, worktree and HEAD that folder
 * is in, prompt revision, observed contexts and the protection that applied.
 * Anything that changes before sending makes it stale, and the caller
 * prepares a new review instead of running. A task's own record of its
 * repository (repositoryProvenance.ts) can only ask for approval too. The
 * command classifier only adds caution: it can ask for approval, never skip
 * one. */

import { scanForSecrets } from "../ai/contextItems";
import { repositoryChange, repositoryKey, UNKNOWN_REPOSITORY, type RepositoryChange, type RepositoryState } from "./repositoryProvenance";
import { readRepositoryState } from "./repositoryRead";
import { environmentRunReview } from "../terminal/envSignals";
import { classifyCommand, classifySteps, RISK_LABEL, type CommandClassification, type InfraTarget, type SensitiveKind } from "./classify";
import { getProtectionAssignments } from "./assignments";
import { canonicalLocalPaths, CANONICAL_LIMIT, captureTerminalEvidence, localHome, observeTerminalContexts, rawLocalPath, resolveLocalPath, type ObservedContexts, type TerminalEvidence } from "./executionTarget";
import { hasGlob } from "./glob";
import { getActiveTerminalLeafId } from "../terminal/registry";
import { hasHiddenCharacters } from "./hiddenCharacters";
import {
  componentLabel,
  normalizeFolder,
  PROTECTION_LEVEL_LABEL,
  resolveProtection,
  type ProtectionAssignment,
  type ProtectionLevel,
  type ProtectionResolution,
  type TargetComponent,
} from "./policy";

export type ReviewPath = "ask" | "suggest" | "pilot" | "workflow" | "retry";

export type FactStatus = "verified" | "unverified" | "unknown";

export type ReviewFact = {
  id: "command" | "terminal" | "host" | "folder" | "kubernetes" | "cloud" | "terraform" | "targets" | "resources" | "operation" | "impact" | "output";
  label: string;
  value: string;
  status: FactStatus;
  note?: string;
};

export type ExecutionDecision =
  | { kind: "run" }
  | { kind: "approve"; reasons: string[] }
  | { kind: "blocked"; reason: string; canStage: boolean };

/** What an approval is bound to. Compared field by field before sending. */
export type ApprovalBinding = {
  command: string;
  leafId: number | null;
  ptyId: number | null;
  scopeToken: string | null;
  scopeKey: string | null;
  promptRevision: number | null;
  location: string;
  folder: string | null;
  /** repositoryKey of the folder's repository, worktree and HEAD. */
  repository: string;
  environment: string;
  level: ProtectionLevel;
  protection: string;
};

export type ExecutionReview = {
  id: string;
  path: ReviewPath;
  command: string;
  classification: CommandClassification;
  evidence: TerminalEvidence;
  components: TargetComponent[];
  protection: ProtectionResolution;
  decision: ExecutionDecision;
  facts: ReviewFact[];
  binding: ApprovalBinding;
  /** Output may hold credentials or customer data: never send it to an AI
   *  provider without the person seeing this first. */
  sensitive: SensitiveKind | null;
  notes: string[];
  /** The folder's repository, read for this review; unknown when it was not
   *  read (not a verified local folder) or could not be. */
  repository: RepositoryState;
  /** How it differs from `expectRepository`, when one was given. */
  repositoryChange: RepositoryChange | null;
};

export type ExecutionReviewOptions = {
  path: ReviewPath;
  /** The terminal; the active one when omitted. */
  leafId?: number | null;
  /** Workflow steps, classified one by one (the compiled wrapper hides them). */
  steps?: readonly string[];
  /** A caller’s own reason to ask even at Trusted development. */
  requireApproval?: string | null;
  /** Where the output goes next, such as the Pilot’s provider and model. */
  outputDestination?: string | null;
  terminalLabel?: string | null;
  /** Defaults to the stored assignments. */
  assignments?: readonly ProtectionAssignment[];
  /** The repository, worktree and HEAD a running task works in. A command
   *  whose folder differs waits for approval, even at Trusted development. */
  expectRepository?: RepositoryState | null;
};

/* The older Ask Glyph safeguard, kept as an extra approval trigger. */
const DANGEROUS_PATTERNS = [
  /\brm\s+-rf\s+\//i,
  /\brm\s+(-[rfia]+\s+)?\//i,
  /\bdd\s+if=/i,
  /\bmkfs\./i,
  /\bsudo\s+/i,
  /\bsu\s+-/i,
  /\bchmod\s+-R\s+777\b/i,
  />\s*\/dev\/null\s+.*\b(sda|disk0|rdisk0)\b/i,
  /\bcurl\s+.*\|\s*(sh|bash|zsh|csh|tcsh|fish)\b/i,
  /\bwget\s+.*-O\s*-\s*\|\s*(sh|bash|zsh|csh|tcsh|fish)\b/i,
];

export function isDangerousCommand(command: string): boolean {
  return DANGEROUS_PATTERNS.some((pattern) => pattern.test(command.trim()));
}

const SINGLE_LINE = /^[^\x00-\x1f\x7f\u2028\u2029]+$/;

/* ── Components: what infrastructure is in play ───────────────────────────── */

function componentsFor(classification: CommandClassification, evidence: TerminalEvidence, observed: ObservedContexts | null): TargetComponent[] {
  const local = evidence.location.kind === "local";
  const found: TargetComponent[] = [];
  for (const target of classification.targets) {
    const elsewhere = !local || target.host !== null || target.container !== null;
    found.push(...componentFor(target, elsewhere, observed));
  }
  return found;
}

function componentFor(target: InfraTarget, elsewhere: boolean, observed: ObservedContexts | null): TargetComponent[] {
  const base = { kind: target.kind, ...(target.scope ? { scope: target.scope } : {}) };
  if (target.source === "command") {
    // A name typed in the command means the same target only on this
    // computer; on another host its configuration may differ.
    return [{ ...base, value: target.value, ...(target.ambiguous || elsewhere ? { ambiguous: true } : {}) }];
  }
  if (elsewhere || target.ambiguous) return [{ ...base, value: null }];
  if (target.fromShell) {
    // The terminal's value of the AWS variable the command leaves alone. Access
    // keys it exports win over both variables, and their account is unknown.
    const shell = observed?.awsShell;
    if (!shell || shell.keys) return [{ ...base, value: null }];
    const value = target.fromShell === "AWS_PROFILE" ? shell.profile : shell.defaultProfile;
    return value ? [{ ...base, value }] : [];
  }
  if (target.kind === "kubernetes-context") return [{ ...base, value: observed?.kubernetes?.context ?? null }];
  if (target.kind === "other" && target.scope === "docker-context") {
    // Named in the command, the default context is this computer’s own engine
    // only if the terminal exports no DOCKER_HOST, which Docker uses for it.
    if (target.value === "default") return observed?.dockerHost === false ? [] : [{ ...base, value: null }];
    // The default context is this computer’s own engine.
    if (observed?.docker?.context === "default") return [];
    return [{ ...base, value: observed?.docker?.context ?? null }];
  }
  if (target.kind === "cloud-profile" || target.kind === "terraform-workspace") {
    const names = selectedNames(target, observed);
    return names.length ? names.map((value) => ({ ...base, value })) : [{ ...base, value: null }];
  }
  return [{ ...base, value: null }];
}

/** The names the terminal's configuration selects for a default cloud or
 *  Terraform target (10D), as the Context Bar reads them. Where two names
 *  identify it, a Google Cloud configuration and its project or an Azure
 *  subscription's name and id, both count and the strictest assignment wins.
 *  AWS credentials in the environment override the profile, so the profile
 *  says nothing then. */
function selectedNames(target: InfraTarget, observed: ObservedContexts | null): string[] {
  const names = target.kind === "terraform-workspace" ? [observed?.terraform?.workspace]
    : target.scope === "aws" ? [observed?.aws && !observed.aws.environmentCredentials ? observed.aws.profile : null]
      : target.scope === "gcloud" ? [observed?.gcloud?.configuration, observed?.gcloud?.project]
        : target.scope === "azure" ? [observed?.azure?.subscription, observed?.azure?.subscriptionId]
          : target.scope === "oci" ? [observed?.oci?.profile]
            : [];
  return [...new Set(names.filter((name): name is string => typeof name === "string" && name.length > 0))];
}

/* ── Folders and paths ───────────────────────────────────────────────────── */

/** raw: each path as the system resolves it, before `..` is collapsed. */
type FolderPlan = { moves: (string | null)[]; actsIn: (string | null)[]; paths: (string | null)[]; raw: string[] };

/** Resolve folder changes in order. A relative folder or path is resolved
 *  against every folder the shell may be in at that point, so a cd inside a
 *  subshell can only add folders, never hide one. A plain name in a folder
 *  Glyph cannot name counts as a path it cannot resolve when some folder is
 *  assigned above Trusted development, where it could be; with none, it can
 *  reach nothing. */
function planFolders(classification: CommandClassification, start: string | null, home: string | null, assigned: boolean): FolderPlan {
  let current: (string | null)[] = [start];
  const moves: (string | null)[] = [];
  const actsIn: (string | null)[] = [];
  for (const use of classification.folders) {
    const resolved = use.path === null ? [null] : [...new Set(current.map((base) => resolveLocalPath(base, use.path!, home)))];
    if (use.moves) {
      moves.push(...resolved);
      // Past 32 possible folders the rest count as one Glyph cannot name.
      const next = [...new Set([...current, ...resolved])];
      current = next.length > 32 ? [...next.slice(0, 31), null] : next;
    } else {
      actsIn.push(...resolved);
    }
  }
  // A path Glyph cannot resolve (built at run time, ~user, no home folder)
  // stays in the plan as null, which the policy treats as at least Reviewed.
  const paths = new Set<string | null>();
  const raw = new Set<string>();
  const add = (base: string | null, path: string) => {
    paths.add(resolveLocalPath(base, path, home));
    const spelled = rawLocalPath(base, path, home);
    if (spelled) raw.add(spelled);
  };
  for (const path of classification.paths) {
    if (path === null) { paths.add(null); continue; }
    for (const base of current) add(base, path);
  }
  for (const name of classification.names) {
    for (const base of current) {
      if (base) add(base, name);
      else if (assigned) paths.add(null);
    }
  }
  return { moves, actsIn, paths: [...paths], raw: [...raw] };
}

type CanonicalForms = { folders: (string | null)[]; paths: (string | null)[]; assignments: ProtectionAssignment[] };

/** The literal folders a pattern starts with, and the rest: only those can
 *  be resolved. */
function literalStart(path: string): { start: string; rest: string } {
  const parts = path.split("/");
  const at = parts.findIndex((part) => hasGlob(part) || /[{}]/.test(part));
  if (at < 0) return { start: path, rest: "" };
  return { start: parts.slice(0, at).join("/") || "/", rest: `/${parts.slice(at).join("/")}` };
}

/** Symbolic links, a `..` after one and macOS firmlinks give a folder more
 *  than one spelling, so the folders and paths of a command, and the folders
 *  assigned above Trusted development, are compared in their canonical form
 *  too (guard_canonical_paths). A target counts as protected when either
 *  form is; one the system cannot resolve counts as a path Glyph cannot know,
 *  never as an unprotected one. A trusted assignment gets no second spelling,
 *  so it can never lower what a canonical path is. */
async function canonicalForms(plan: FolderPlan, folder: string | null, assignments: readonly ProtectionAssignment[]): Promise<CanonicalForms> {
  const folders = [...new Set([folder, ...plan.moves, ...plan.actsIn].filter((value): value is string => value !== null && value.startsWith("/")))];
  const paths = plan.raw.map(literalStart);
  const stricter = assignments.filter((assignment) => assignment.kind === "workspace" && assignment.level !== "trusted" && assignment.value.startsWith("/"));
  const requests = [...folders, ...paths.map((path) => path.start), ...stricter.map((assignment) => assignment.value)];
  const unique = [...new Set(requests)];
  const answers = await canonicalLocalPaths(unique);
  const byPath = new Map(unique.map((path, index) => [path, answers[index]]));
  const resolved = requests.map((path) => byPath.get(path) ?? null);
  const result: CanonicalForms = { folders: [], paths: [], assignments: [] };
  folders.forEach((value, index) => {
    const canonical = resolved[index];
    if (canonical === null) result.folders.push(null);
    else if (normalizeFolder(canonical) !== normalizeFolder(value)) result.folders.push(canonical);
  });
  paths.forEach((path, index) => {
    const canonical = resolved[folders.length + index];
    result.paths.push(canonical === null ? null : `${canonical === "/" && path.rest ? "" : canonical}${path.rest}`);
  });
  stricter.forEach((assignment, index) => {
    const canonical = resolved[folders.length + paths.length + index];
    if (canonical !== null && normalizeFolder(canonical) !== normalizeFolder(assignment.value)) result.assignments.push({ ...assignment, value: normalizeFolder(canonical) });
  });
  // Past the limit, an assigned folder may have a spelling Glyph did not
  // read, so the command counts as naming a path it cannot know.
  if (unique.length > CANONICAL_LIMIT) result.paths.push(null);
  return result;
}

/** Programs that print what is in the files they are given, so where those
 *  files lead decides what their output can show. */
const CONTENT_READERS = new Set([
  "cat", "tac", "nl", "head", "tail", "less", "more", "bat", "batcat", "view",
  "grep", "egrep", "fgrep", "rg", "ag", "ack", "jq", "yq", "awk", "gawk", "mawk", "sed",
  "sort", "uniq", "cut", "paste", "column", "diff", "colordiff", "comm",
  "xxd", "hexdump", "od", "strings", "base64", "fold", "fmt", "pr", "rev", "iconv", "plutil",
]);

function readsFileContents(classification: CommandClassification): boolean {
  return classification.invocations.some((item) => item.host === null && item.container === null
    && CONTENT_READERS.has(item.program.slice(item.program.lastIndexOf("/") + 1)));
}

/** The paths a local command names that lead, through a link, to a file
 *  whose name marks credentials: `deploy/settings.yaml` that is
 *  `~/.kube/config`. The path as written looks ordinary, so without this its
 *  output would count as ordinary too. Only names are resolved; no file is
 *  opened. */
async function linkedCredentials(raw: readonly string[]): Promise<string[]> {
  const literal = [...new Set(raw.filter((path) => literalStart(path).rest === ""))].slice(0, CANONICAL_LIMIT);
  if (!literal.length) return [];
  const answers = await canonicalLocalPaths(literal);
  return literal.filter((path, index) => {
    const canonical = answers[index];
    return canonical !== null && canonical !== path && scanForSecrets(canonical, "").length > 0 && scanForSecrets(path, "").length === 0;
  });
}

/* ── Facts ───────────────────────────────────────────────────────────────── */

const joinValues = (values: readonly string[], limit = 4) => {
  const unique = [...new Set(values)];
  return unique.length > limit ? `${unique.slice(0, limit).join(", ")} and ${unique.length - limit} more` : unique.join(", ");
};

function componentText(component: TargetComponent): string {
  return component.value ?? "not identified";
}

function buildFacts(command: string, review: { classification: CommandClassification; evidence: TerminalEvidence; components: TargetComponent[]; observed: ObservedContexts | null; plan: FolderPlan | null }, options: ExecutionReviewOptions): ReviewFact[] {
  const { classification, evidence, components, observed, plan } = review;
  const facts: ReviewFact[] = [];
  facts.push({ id: "command", label: "Command", value: command, status: "verified", note: "Exactly what will be sent" });
  facts.push(evidence.leafId === null
    ? { id: "terminal", label: "Terminal", value: "No terminal selected", status: "unknown" }
    : { id: "terminal", label: "Terminal", value: options.terminalLabel || `Terminal ${evidence.leafId}`, status: evidence.scopeToken ? "verified" : "unknown",
      note: evidence.scopeToken ? "This session only; a restart or reconnect needs a new review" : "Glyph could not verify this terminal’s session" });
  const location = evidence.location;
  facts.push(location.kind === "local"
    ? { id: "host", label: "Runs on", value: "This computer", status: evidence.verified ? "verified" : "unverified", ...(evidence.verified ? {} : { note: `Not proved: ${evidence.reason}` }) }
    : location.kind === "ssh"
      // The name typed after ssh; SSH's own configuration may send it elsewhere.
      ? { id: "host", label: "Runs on", value: `${location.host} (SSH)`, status: "unverified", note: "The host name typed for SSH, not resolved through SSH configuration" }
      : { id: "host", label: "Runs on", value: "Not verified", status: "unknown", note: `Glyph cannot tell where this runs: ${location.reason}` });

  const moves = plan ? plan.moves.map((folder) => folder ?? "a folder chosen at run time") : [];
  const actsIn = plan ? plan.actsIn.map((folder) => folder ?? "a folder chosen at run time") : [];
  const after = [moves.length ? `then ${moves.join(" → ")}` : "", actsIn.length ? `also acts in ${joinValues(actsIn, 3)}` : ""].filter(Boolean).join("; ");
  if (location.kind === "local") {
    facts.push({ id: "folder", label: "Folder", value: [evidence.folder ?? "Not reported", after].filter(Boolean).join("; "),
      status: evidence.folder ? (after ? "unverified" : "verified") : "unknown",
      ...(after ? { note: "The starting folder is verified; later folders are read from the command" } : {}) });
  } else if (location.kind === "ssh") {
    facts.push({ id: "folder", label: "Folder", value: evidence.folder ?? "Not reported by the remote shell", status: evidence.folder ? "unverified" : "unknown",
      note: "Reported by the remote shell" });
  } else {
    facts.push({ id: "folder", label: "Folder", value: evidence.folder ?? "Not reported", status: evidence.folder ? "unverified" : "unknown" });
  }

  const kube = components.filter((component) => component.kind === "kubernetes-context");
  if (kube.length) {
    const namespaces = classification.invocations.flatMap((item) => item.selectors).filter((selector) => selector.kind === "kubernetes-namespace").map((selector) => selector.value ?? "chosen at run time");
    const observedNamespace = kube.some((component) => component.value !== null && component.value === observed?.kubernetes?.context) ? observed?.kubernetes?.namespace ?? null : null;
    const namespace = namespaces.length ? joinValues(namespaces) : observedNamespace ? `${observedNamespace} (from kubeconfig)` : null;
    const value = `${joinValues(kube.map(componentText))}${namespace ? ` · namespace ${namespace}` : ""}`;
    facts.push({ id: "kubernetes", label: "Kubernetes context", value, status: kube.every((component) => component.value !== null) ? "unverified" : "unknown",
      note: kube.some((component) => component.value === null)
        ? observed?.kubernetesReason ?? "Glyph could not identify the context this command uses"
        : "Read from the command or the terminal’s kubeconfig; Glyph does not check which cluster the name points to" });
  }
  const cloud = components.filter((component) => component.kind === "cloud-profile");
  if (cloud.length) {
    const regions = classification.invocations.flatMap((item) => item.selectors).filter((selector) => selector.kind === "cloud-region").map((selector) => selector.value ?? "chosen at run time");
    const value = `${joinValues(cloud.map((component) => `${componentLabel(component)} ${componentText(component)}`), 3)}${regions.length ? ` · region ${joinValues(regions)}` : ""}`;
    facts.push({ id: "cloud", label: "Cloud account", value, status: cloud.every((component) => component.value !== null) ? "unverified" : "unknown",
      note: cloud.some((component) => component.value === null)
        ? observed?.aws?.environmentCredentials
          ? "AWS credentials in this terminal’s environment override the profile, so Glyph cannot tell which account this uses"
          : `The CLI’s current profile, project or subscription applies, and Glyph could not read it${observed?.cloudReason ? `: ${observed.cloudReason}` : ""}`
        : "Read from the command or the terminal’s configuration; Glyph does not check which account the name points to" });
  }
  const terraform = components.filter((component) => component.kind === "terraform-workspace");
  if (terraform.length) {
    facts.push({ id: "terraform", label: "Terraform workspace", value: joinValues(terraform.map(componentText)), status: terraform.every((component) => component.value !== null) ? "unverified" : "unknown",
      note: terraform.some((component) => component.value === null)
        ? `Glyph could not read the selected workspace${observed?.cloudReason ? `: ${observed.cloudReason}` : ""}`
        : "Read from the command or the terminal’s folder" });
  }
  const others = components.filter((component) => component.kind === "ssh-host" || component.kind === "other");
  if (others.length) {
    facts.push({ id: "targets", label: "Other targets", value: joinValues(others.map((component) => `${componentLabel(component)} ${componentText(component)}`), 4),
      status: others.every((component) => component.value !== null) ? "unverified" : "unknown", note: "Read from the command or the terminal’s configuration" });
  }

  const resources = classification.invocations.flatMap((item) => item.resources);
  if (resources.length) facts.push({ id: "resources", label: "Resources", value: joinValues(resources, 6), status: "unverified", note: "Read from the command text" });
  const ordered = [...classification.invocations].sort((a, b) => RISK_ORDER[b.risk] - RISK_ORDER[a.risk]);
  facts.push({ id: "operation", label: "Operation", value: ordered.length ? joinValues(ordered.map((item) => item.host ? `${item.operation} on ${item.host}` : item.container ? `${item.operation} in ${item.container}` : item.operation), 4) : "Nothing Glyph can read",
    status: "unverified", note: "Read from the command text" });
  const worst = ordered[0];
  const reasons = classification.reasons.slice(0, 2);
  facts.push({ id: "impact", label: "Potential impact", value: `${RISK_LABEL[classification.risk]}. ${worst?.impact ?? "Glyph cannot tell what this does."}${reasons.length ? ` ${reasons.join(" ")}` : ""}`,
    status: "unverified", note: "An estimate from the command text; it only adds caution" });
  if (options.outputDestination) facts.push({ id: "output", label: "Output goes to", value: options.outputDestination, status: "verified" });
  return facts;
}

const RISK_ORDER: Readonly<Record<CommandClassification["risk"], number>> = { "read-only": 0, mutating: 1, unknown: 2, destructive: 3 };

/* ── Decision ────────────────────────────────────────────────────────────── */

function decide(command: string, classification: CommandClassification, evidence: TerminalEvidence, components: TargetComponent[], protection: ProtectionResolution, credentialText: string[], change: RepositoryChange | null, options: ExecutionReviewOptions): ExecutionDecision {
  if (evidence.leafId === null || evidence.ptyId === null) {
    return { kind: "blocked", reason: "No running terminal is selected, so nothing can run.", canStage: false };
  }
  if (protection.level === "protected") {
    const why = protection.reasons.find((reason) => reason.level === "protected")?.text ?? "This target is Production protected.";
    return { kind: "blocked", reason: `${why} AI and automation do not run commands here; put it at the prompt to run it yourself, or copy it.`,
      canStage: evidence.verified && evidence.scopeToken !== null && SINGLE_LINE.test(command) };
  }
  const reasons: string[] = [];
  if (protection.level === "reviewed") {
    reasons.push(protection.reasons.find((reason) => reason.level === "reviewed")?.text ?? "Reviewed execution: every command waits for its own approval.");
  }
  if (options.requireApproval) reasons.push(options.requireApproval);
  // An unproved terminal's reports could come from anything it displays.
  if (!evidence.verified && evidence.reason && evidence.location.kind !== "unknown") reasons.push(`Where this runs is not proved: ${evidence.reason}.`);
  if (change) reasons.push(change.message);
  const first = classification.reasons[0];
  if (classification.risk === "destructive") reasons.push(`It is destructive${first ? `: ${first}` : "."}`);
  else if (classification.risk === "unknown") reasons.push(`Glyph cannot tell what it does${first ? `: ${first}` : "."}`);
  else if (classification.risk === "mutating" && (classification.infrastructure || components.length > 0)) reasons.push("It changes infrastructure or another system.");
  if (classification.sensitive === "secrets") reasons.push("Its output can show credentials or secret values.");
  // Output that goes on to a provider by itself (the Pilot) is asked about first.
  else if (classification.sensitive === "data" && options.outputDestination) reasons.push(`Its output can contain customer data, and it would go to ${options.outputDestination}.`);
  if (credentialText.length) reasons.push(`The command text contains what looks like a credential (${joinValues(credentialText)}).`);
  if (classification.elevated) reasons.push("It runs with elevated privileges.");
  if (isDangerousCommand(command)) reasons.push("It matches a pattern Glyph always asks about.");
  // Tabs show as space; line feeds are workflow lines.
  if (hasHiddenCharacters(command, { tab: false })) reasons.push("The command contains hidden or direction-changing characters, so what you see may not be what runs.");
  const environment = environmentRunReview(command, evidence.location.kind === "ssh" ? evidence.location.host : null);
  // The older check calls a production-looking name a "protected target"; a
  // name is only a hint here, so the review says so instead.
  if (environment) reasons.push(environment.productionTarget
    ? `Infrastructure-changing command naming “${environment.productionTarget}”, which looks like production. Names never set protection; verify the target before approving.`
    : environment.message);
  return reasons.length ? { kind: "approve", reasons: [...new Set(reasons)] } : { kind: "run" };
}

/* ── Binding ─────────────────────────────────────────────────────────────── */

function locationKey(evidence: TerminalEvidence): string {
  return evidence.location.kind === "local" ? "local" : evidence.location.kind === "ssh" ? `ssh:${evidence.location.host}` : "unknown";
}

function bindingFor(command: string, evidence: TerminalEvidence, components: TargetComponent[], observed: ObservedContexts | null, protection: ProtectionResolution, repository: RepositoryState): ApprovalBinding {
  const environment = JSON.stringify({
    components: components.map((component) => [component.kind, component.scope ?? "", component.value, component.ambiguous === true])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    namespace: observed?.kubernetes?.namespace ?? null,
  });
  return {
    command, leafId: evidence.leafId, ptyId: evidence.ptyId, scopeToken: evidence.scopeToken, scopeKey: evidence.scopeKey,
    promptRevision: evidence.promptRevision, location: locationKey(evidence), folder: evidence.folder, repository: repositoryKey(repository), environment,
    level: protection.level,
    protection: JSON.stringify(protection.reasons.map((reason) => [reason.kind, reason.scope ?? "", reason.value, reason.level, reason.source])),
  };
}

const CHANGE_MESSAGES: readonly [keyof ApprovalBinding, string][] = [
  ["command", "The command changed."],
  ["leafId", "A different terminal is selected."],
  ["ptyId", "The terminal restarted or reconnected."],
  ["scopeToken", "The terminal restarted or reconnected."],
  ["scopeKey", "The terminal’s connection changed."],
  ["location", "The terminal’s connection changed."],
  ["folder", "The folder changed."],
  ["repository", "The repository, branch or worktree changed since the review."],
  ["promptRevision", "The terminal showed a new prompt since the review, so something else may have run."],
  ["environment", "The Kubernetes, Docker, cloud or Terraform context changed."],
  ["level", "The protection level changed."],
  // The reasons behind the level: an edited assignment, or another target
  // (a switched context) matching a different assignment or none.
  ["protection", "The protection assignment that applies changed."],
];

export type ApprovalCheck = { ok: true } | { ok: false; changes: string[] };

/** Compare an approved binding with the current one. */
export function checkApproval(approved: ApprovalBinding, current: ApprovalBinding): ApprovalCheck {
  const changes = new Set<string>();
  for (const [key, message] of CHANGE_MESSAGES) {
    if (approved[key] !== current[key]) changes.add(message);
  }
  return changes.size ? { ok: false, changes: [...changes] } : { ok: true };
}

/** A synchronous check right before writing: the terminal, its session, its
 *  location, folder and prompt revision are still the reviewed ones. Contexts
 *  and assignments were re-read by the full check a moment earlier. */
export function isBindingCurrent(binding: ApprovalBinding): ApprovalCheck {
  const evidence = captureTerminalEvidence(binding.leafId);
  const current: ApprovalBinding = { ...binding, ptyId: evidence.ptyId, scopeToken: evidence.scopeToken, scopeKey: evidence.scopeKey,
    promptRevision: evidence.promptRevision, location: locationKey(evidence), folder: evidence.folder };
  return checkApproval(binding, current);
}

/** isBindingCurrent, and the reviewed terminal is still the selected one:
 *  a write that goes to the selected terminal must never land in another
 *  terminal selected while the review ran. isBindingCurrent then compares
 *  that terminal's session, connection, folder and prompt. */
export function isBindingActive(binding: ApprovalBinding): ApprovalCheck {
  const active = getActiveTerminalLeafId();
  if (binding.leafId === null || active !== binding.leafId) return { ok: false, changes: ["A different terminal is selected now."] };
  return isBindingCurrent(binding);
}

/* ── Preparing a review ─────────────────────────────────────────────────── */

/** Only a verified local folder is read; an SSH host's repository is not. */
function reviewedRepository(evidence: TerminalEvidence): Promise<RepositoryState> {
  return evidence.location.kind === "local" && evidence.verified && evidence.folder
    ? readRepositoryState(evidence.folder) : Promise.resolve(UNKNOWN_REPOSITORY);
}

let sequence = 0;

/** Prepare the review for `command` in the selected terminal. Reads local
 *  state only: what the terminal observed, the folder's repository (Git's
 *  read-only plumbing) and, when needed, contexts and canonical paths. Never
 *  runs the command or sends anything. */
export async function prepareExecutionReview(command: string, options: ExecutionReviewOptions): Promise<ExecutionReview> {
  const exact = command;
  const classification = options.steps ? classifySteps(options.steps, exact) : classifyCommand(exact);
  const evidence = captureTerminalEvidence(options.leafId === undefined ? undefined : options.leafId);
  const local = evidence.location.kind === "local" && evidence.verified;
  const wantKubernetes = local && classification.targets.some((target) => target.kind === "kubernetes-context" && target.source === "default" && !target.ambiguous && target.host === null && target.container === null);
  const wantDocker = local && classification.targets.some((target) => target.kind === "other" && target.scope === "docker-context" && target.source === "default" && target.host === null && target.container === null);
  // 10D: a cloud or Terraform command without a flag uses the terminal's selection.
  const wantDefault = (kind: InfraTarget["kind"], scope?: string) => local && classification.targets.some((target) => target.kind === kind
    && (scope === undefined || target.scope === scope) && target.source === "default" && !target.ambiguous && target.host === null && target.container === null);
  const want = {
    kubernetes: wantKubernetes, docker: wantDocker,
    aws: wantDefault("cloud-profile", "aws"), gcloud: wantDefault("cloud-profile", "gcloud"), azure: wantDefault("cloud-profile", "azure"),
    oci: wantDefault("cloud-profile", "oci"), terraform: wantDefault("terraform-workspace"),
  };
  const needsHome = local && (classification.folders.some((use) => use.path?.startsWith("~")) || classification.paths.some((path) => path !== null && path.startsWith("~")));
  const [observed, home, repository] = await Promise.all([
    Object.values(want).some(Boolean) ? observeTerminalContexts(evidence, want) : Promise.resolve(null),
    needsHome ? localHome() : Promise.resolve(null),
    reviewedRepository(evidence),
  ]);
  // The contexts belong to the evidence captured before the read; anything
  // that changed meanwhile shows in the binding when the approval is checked.
  const components = componentsFor(classification, evidence, observed);
  const assignments = options.assignments ?? getProtectionAssignments();
  const assigned = assignments.some((assignment) => assignment.kind === "workspace" && assignment.level !== "trusted");
  const plan = evidence.location.kind === "local" ? planFolders(classification, evidence.folder, home, assigned) : null;
  // With nothing assigned above Trusted development, no spelling can matter
  // to protection; where a path leads matters to what its output shows.
  const [canonical, linked] = await Promise.all([
    plan && assigned ? canonicalForms(plan, evidence.folder, assignments) : Promise.resolve(null),
    plan && readsFileContents(classification) ? linkedCredentials(plan.raw) : Promise.resolve([] as string[]),
  ]);
  const reviewed: CommandClassification = linked.length
    ? { ...classification, sensitive: "secrets", reasons: [...classification.reasons, `${joinValues(linked)} ${linked.length === 1 ? "leads" : "lead"} through a link to a credential file.`] }
    : classification;
  const protection = resolveProtection({
    location: evidence.location,
    components,
    ...(plan ? {
      folders: [...plan.moves, ...plan.actsIn, ...(canonical?.folders ?? [])],
      paths: [...plan.paths, ...(canonical?.paths ?? [])],
      reachesBelow: classification.risk !== "read-only",
    } : {}),
  }, canonical?.assignments.length ? [...assignments, ...canonical.assignments] : assignments);
  const credentialText = scanForSecrets("command", exact);
  const change = options.expectRepository ? repositoryChange(options.expectRepository, repository) : null;
  const decision = decide(exact, reviewed, evidence, components, protection, credentialText, change, options);
  const facts = buildFacts(exact, { classification: reviewed, evidence, components, observed, plan }, options);
  const sensitive: SensitiveKind | null = reviewed.sensitive === "secrets" || credentialText.length ? "secrets" : reviewed.sensitive;
  return {
    id: `review-${Date.now().toString(36)}-${++sequence}`,
    path: options.path,
    command: exact,
    classification: reviewed,
    evidence,
    components,
    protection,
    decision,
    facts,
    binding: bindingFor(exact, evidence, components, observed, protection, repository),
    sensitive,
    notes: protection.warnings,
    repository,
    repositoryChange: change,
  };
}

export type Reconfirmation =
  | { ok: true; review: ExecutionReview }
  | { ok: false; review: ExecutionReview; changes: string[] };

/** Run or Approve was selected on `reviewed`: review the same command again
 *  with the same options and compare every bound fact. Only an unchanged,
 *  still current, unblocked review may run; anything else returns the fresh
 *  review and what changed, and nothing runs. Every execution path uses this. */
export async function reconfirmExecutionReview(reviewed: ExecutionReview, options: ExecutionReviewOptions): Promise<Reconfirmation> {
  const fresh = await prepareExecutionReview(reviewed.command, options);
  if (reviewed.decision.kind === "blocked") return { ok: false, review: fresh, changes: ["Production Guard did not allow this command to run."] };
  const check = checkApproval(reviewed.binding, fresh.binding);
  if (!check.ok) return { ok: false, review: fresh, changes: check.changes };
  if (fresh.decision.kind === "blocked") return { ok: false, review: fresh, changes: [fresh.decision.reason] };
  if (fresh.decision.kind === "approve" && reviewed.decision.kind !== "approve") {
    return { ok: false, review: fresh, changes: ["This command now needs your approval."] };
  }
  const current = isBindingCurrent(fresh.binding);
  return current.ok ? { ok: true, review: fresh } : { ok: false, review: fresh, changes: current.changes };
}

/** Before a command is chosen: where Run would send it and the level of that
 *  terminal and folder alone. The command’s own targets can only raise it,
 *  which the review shows when Run is selected. */
export function runTargetSummary(assignments: readonly ProtectionAssignment[] = getProtectionAssignments(), leafId?: number | null): { text: string; title: string; level: ProtectionLevel } {
  const evidence = captureTerminalEvidence(leafId === undefined ? undefined : leafId);
  const protection = resolveProtection({ location: evidence.location, components: [] }, assignments);
  const text = reviewRunLabel({ evidence, protection });
  return {
    text,
    level: protection.level,
    title: `Runs in ${text}. Glyph reviews the exact command, its folder and any Kubernetes, cloud or other target when you select Run.`,
  };
}

/** A short line for a Run control: where it runs and at which level. */
export function reviewRunLabel(review: Pick<ExecutionReview, "evidence" | "protection">): string {
  const { evidence } = review;
  const where = evidence.location.kind === "local" ? `This computer${evidence.folder ? ` · ${evidence.folder}` : ""}`
    : evidence.location.kind === "ssh" ? `${evidence.location.host} (SSH)${evidence.folder ? ` · ${evidence.folder}` : ""}`
      : "Location not verified";
  return `${where} · ${PROTECTION_LEVEL_LABEL[review.protection.level]}`;
}
