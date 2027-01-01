/* Production Guard · the execution policy (Phase 10C; PRODUCTION_GUARD.md §5).
 *
 * Three levels, assigned explicitly to targets Glyph can identify, and a
 * conservative default for infrastructure nobody assigned:
 *   - Production protected: analysis and reviewed suggestions only. AI and
 *     automation never run anything; a command can be staged or copied.
 *   - Reviewed execution: every command is approved on its own.
 *   - Trusted development: narrowly scoped automation keeps working.
 *
 * A local folder with no infrastructure in play is trusted development. An SSH
 * host, Kubernetes context, cloud profile, Terraform workspace or other target
 * that nobody assigned is reviewed execution at minimum, and so is one Glyph
 * could not identify. Names are never the boundary: a "prod" in a name adds a
 * warning and never lowers protection or stands in for an assignment.
 *
 * Everything here is pure: no terminal, file, network or preference access. */

import { hasGlob, patternReaches } from "./glob";

export type ProtectionLevel = "protected" | "reviewed" | "trusted";

export const PROTECTION_LEVELS: readonly ProtectionLevel[] = ["protected", "reviewed", "trusted"];

export const PROTECTION_LEVEL_LABEL: Readonly<Record<ProtectionLevel, string>> = {
  protected: "Production protected",
  reviewed: "Reviewed execution",
  trusted: "Trusted development",
};

export const PROTECTION_LEVEL_DESCRIPTION: Readonly<Record<ProtectionLevel, string>> = {
  protected: "Analysis and reviewed suggestions only. AI never runs a command here; it can put one at the prompt for you to run, or copy it.",
  reviewed: "Every command from AI or automation waits for its own explicit approval.",
  trusted: "Narrowly scoped automation runs. Commands Glyph recognises as infrastructure changes, destructive or unknown still wait for approval; recognition reads the command text and is not a guarantee.",
};

const RANK: Readonly<Record<ProtectionLevel, number>> = { trusted: 0, reviewed: 1, protected: 2 };

export function stricterLevel(a: ProtectionLevel, b: ProtectionLevel): ProtectionLevel {
  return RANK[a] >= RANK[b] ? a : b;
}

export function isProtectionLevel(value: unknown): value is ProtectionLevel {
  return value === "protected" || value === "reviewed" || value === "trusted";
}

export type ProtectionTargetKind = "workspace" | "ssh-host" | "kubernetes-context" | "cloud-profile" | "terraform-workspace" | "other";

export const PROTECTION_TARGET_KINDS: readonly ProtectionTargetKind[] = [
  "workspace", "ssh-host", "kubernetes-context", "cloud-profile", "terraform-workspace", "other",
];

export const PROTECTION_TARGET_LABEL: Readonly<Record<ProtectionTargetKind, string>> = {
  workspace: "Workspace folder",
  "ssh-host": "SSH host",
  "kubernetes-context": "Kubernetes context",
  "cloud-profile": "Cloud profile",
  "terraform-workspace": "Terraform workspace",
  other: "Other target",
};

/** Cloud CLIs whose profile, subscription, project or cloud Glyph can read
 *  from a command. The scope of a cloud-profile assignment is one of these. */
export type CloudProvider = "aws" | "azure" | "gcloud" | "oci" | "openstack";
export const CLOUD_PROVIDERS: readonly CloudProvider[] = ["aws", "azure", "gcloud", "oci", "openstack"];
export const CLOUD_PROVIDER_LABEL: Readonly<Record<CloudProvider, string>> = {
  aws: "AWS profile",
  azure: "Azure subscription",
  gcloud: "Google Cloud project or configuration",
  oci: "Oracle Cloud profile",
  openstack: "OpenStack cloud",
};

/** Categories of the extensible "other" kind that Glyph can read today. A
 *  later adapter adds a category here; an assignment for an unknown category
 *  is kept and simply never matches. */
export const OTHER_TARGET_CATEGORIES: Readonly<Record<string, string>> = {
  "docker-context": "Docker context",
  database: "Database host",
  vault: "Vault server",
  "pulumi-stack": "Pulumi stack",
  "ansible-inventory": "Ansible inventory",
};

export type ProtectionAssignment = {
  kind: ProtectionTargetKind;
  /** An absolute folder, an SSH host, or the exact context, profile, workspace
   *  or other target name. */
  value: string;
  level: ProtectionLevel;
  /** cloud-profile: the provider. other: the category. Absent otherwise. */
  scope?: string;
};

export const MAX_PROTECTION_ASSIGNMENTS = 512;
const MAX_VALUE = 1024;
const MAX_FOLDER = 4096;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

function isAbsoluteFolder(value: string): boolean {
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || /^\\\\[^\\]+\\[^\\]+/.test(value);
}

/** One spelling per folder: Unicode NFC (macOS file systems treat the
 *  composed and decomposed forms of a name as the same), and for POSIX
 *  paths no repeated separators, no `.` parts and `..` applied. The root
 *  stays the root. Symbolic links are not resolved. */
export function normalizeFolder(value: string): string {
  const trimmed = value.trim().normalize("NFC");
  if (/^[\\/]+$/.test(trimmed)) return "/";
  if (trimmed.startsWith("/")) {
    const parts: string[] = [];
    for (const part of trimmed.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") parts.pop();
      else parts.push(part);
    }
    return `/${parts.join("/")}`;
  }
  const stripped = trimmed.replace(/[\\/]+$/, "");
  return /^[A-Za-z]:$/.test(stripped) ? `${stripped}\\` : stripped;
}

/** The value an assignment stores for `kind`, or null when it cannot identify
 *  a target: empty, too long, a control character, or a relative folder. */
export function normalizeAssignmentValue(kind: ProtectionTargetKind, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || CONTROL.test(trimmed)) return null;
  if (kind === "workspace") {
    if (trimmed.length > MAX_FOLDER || !isAbsoluteFolder(trimmed)) return null;
    return normalizeFolder(trimmed);
  }
  if (trimmed.length > MAX_VALUE) return null;
  if (kind === "ssh-host" && /\s/.test(trimmed)) return null;
  return trimmed;
}

function normalizeScope(kind: ProtectionTargetKind, scope: unknown): string | undefined | null {
  if (kind === "cloud-profile") return typeof scope === "string" && (CLOUD_PROVIDERS as readonly string[]).includes(scope) ? scope : null;
  if (kind === "other") {
    if (typeof scope !== "string") return null;
    const value = scope.trim().toLowerCase();
    return /^[a-z0-9][a-z0-9-]{0,63}$/.test(value) ? value : null;
  }
  return undefined;
}

/** One identity per target: the same folder, host or name is one assignment. */
export function assignmentKey(assignment: Pick<ProtectionAssignment, "kind" | "value" | "scope">): string {
  const value = assignment.kind === "ssh-host" ? sshHostPart(assignment.value)
    : assignment.kind === "workspace" ? normalizeFolder(assignment.value) : assignment.value;
  return JSON.stringify([assignment.kind, assignment.scope ?? "", value]);
}

/** Recover each entry independently. Invalid entries are dropped; duplicates
 *  keep the strictest level, so a hand-edited file can never lower protection
 *  by repeating a target. */
export function validateProtectionAssignments(value: unknown): ProtectionAssignment[] {
  if (!Array.isArray(value)) return [];
  const byKey = new Map<string, ProtectionAssignment>();
  for (const candidate of value.slice(0, MAX_PROTECTION_ASSIGNMENTS * 2)) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const record = candidate as Record<string, unknown>;
    const kind = record.kind;
    if (typeof kind !== "string" || !(PROTECTION_TARGET_KINDS as readonly string[]).includes(kind)) continue;
    const typedKind = kind as ProtectionTargetKind;
    if (!isProtectionLevel(record.level)) continue;
    const normalized = normalizeAssignmentValue(typedKind, record.value);
    const scope = normalizeScope(typedKind, record.scope);
    if (normalized === null || scope === null) continue;
    const assignment: ProtectionAssignment = { kind: typedKind, value: normalized, level: record.level, ...(scope ? { scope } : {}) };
    const key = assignmentKey(assignment);
    const previous = byKey.get(key);
    if (previous) previous.level = stricterLevel(previous.level, assignment.level);
    else if (byKey.size < MAX_PROTECTION_ASSIGNMENTS) byKey.set(key, assignment);
  }
  return [...byKey.values()];
}

/* ── Resolution ─────────────────────────────────────────────────────────── */

/** Where the command's shell runs, as the terminal reported it. */
export type ProtectionLocation =
  | { kind: "local"; folder: string | null }
  | { kind: "ssh"; host: string }
  | { kind: "unknown"; reason: string };

/** Infrastructure a command acts on beyond the shell itself. */
export type TargetComponent = {
  kind: Exclude<ProtectionTargetKind, "workspace">;
  /** cloud-profile: the provider; other: the category. */
  scope?: string;
  /** null: in play, but Glyph could not identify which one. */
  value: string | null;
  /** The command names this target alongside a different configuration file
   *  (kubectl --kubeconfig, KUBECONFIG=…), so the same name may mean another
   *  target. Such a component can raise protection but never lower it. */
  ambiguous?: boolean;
};

export type ProtectionSubject = {
  location: ProtectionLocation;
  components: readonly TargetComponent[];
  /** Local only: other folders the command moves to or runs in (cd, git -C,
   *  terraform -chdir), as absolute folders; null for one chosen at run time.
   *  Ignored unless the location is local. */
  folders?: readonly (string | null)[];
  /** Local only: absolute paths the command names. A path adds a reason only
   *  when it lies in a folder assigned a stricter level, so it can raise
   *  protection and never lower it. A pattern (`*`, `?`, `[…]`) counts for
   *  every assigned folder it could name; null is a path chosen when the
   *  command runs, which raises protection to at least Reviewed. Ignored
   *  unless the location is local. */
  paths?: readonly (string | null)[];
  /** The command can change what it names (not read-only), so a path that
   *  contains an assigned folder counts for that folder too: `chmod -R` or
   *  `rm -rf` on a parent reaches everything inside it. */
  reachesBelow?: boolean;
};

export type ProtectionReasonSource =
  | "assigned"            // an explicit assignment applied
  | "default-local"       // a local folder, nothing assigned
  | "default-infrastructure" // identified infrastructure nobody assigned
  | "unidentified"        // infrastructure in play that Glyph could not identify
  | "ambiguous"           // a trusted assignment that could not apply safely
  | "unverified-location"; // the terminal's location is not verified

export type ProtectionReason = {
  kind: ProtectionTargetKind | "terminal";
  scope?: string;
  value: string | null;
  level: ProtectionLevel;
  source: ProtectionReasonSource;
  text: string;
};

export type ProtectionResolution = {
  level: ProtectionLevel;
  /** Every target that contributed, strictest first. */
  reasons: ProtectionReason[];
  /** Hints only. They never change the level. */
  warnings: string[];
};

/** The host part of `user@host`, lowercased: OpenSSH matches host names
 *  without regard to case, and the user does not change which host it is. */
export function sshHostPart(value: string): string {
  const at = value.lastIndexOf("@");
  return (at >= 0 ? value.slice(at + 1) : value).trim().toLowerCase();
}

function folderContains(root: string, folder: string, ignoreCase: boolean): boolean {
  const a = ignoreCase ? root.toLowerCase() : root;
  const b = ignoreCase ? folder.toLowerCase() : folder;
  if (a === "/") return b.startsWith("/");
  return b === a || b.startsWith(`${a}/`) || b.startsWith(`${a}\\`);
}

/** The folder assignment that applies: the most specific one wins, so a
 *  subfolder can be assigned apart from its parent. Assignments that raise
 *  protection match without regard to case (APFS and NTFS usually ignore it);
 *  a trusted assignment must match exactly, so a differently written path
 *  can never pick up a trusted subfolder over a protected parent. */
export function folderAssignment(folder: string, assignments: readonly ProtectionAssignment[]): ProtectionAssignment | null {
  const normalized = normalizeFolder(folder);
  let best: ProtectionAssignment | null = null;
  for (const assignment of assignments) {
    if (assignment.kind !== "workspace") continue;
    if (!folderContains(assignment.value, normalized, assignment.level !== "trusted")) continue;
    if (!best || assignment.value.length > best.value.length
      || (assignment.value.length === best.value.length && RANK[assignment.level] > RANK[best.level])) best = assignment;
  }
  return best;
}

function componentMatches(assignment: ProtectionAssignment, component: TargetComponent): boolean {
  if (assignment.kind !== component.kind || component.value === null) return false;
  switch (component.kind) {
    case "ssh-host": return sshHostPart(assignment.value) === sshHostPart(component.value);
    case "cloud-profile": return assignment.scope === component.scope && assignment.value === component.value;
    case "other": return assignment.scope === (component.scope ?? "").toLowerCase() && assignment.value === component.value;
    default: return assignment.value === component.value;
  }
}

/** The assignment for one component; among several, the strictest. */
export function componentAssignment(component: TargetComponent, assignments: readonly ProtectionAssignment[]): ProtectionAssignment | null {
  let best: ProtectionAssignment | null = null;
  for (const assignment of assignments) {
    if (componentMatches(assignment, component) && (!best || RANK[assignment.level] > RANK[best.level])) best = assignment;
  }
  return best;
}

/** A label the table itself holds: a scope such as constructor is a name
 *  like any other, never a property of Object. */
function ownLabel(table: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
}

export function componentLabel(component: Pick<TargetComponent, "kind" | "scope">): string {
  if (component.kind === "cloud-profile" && component.scope) return ownLabel(CLOUD_PROVIDER_LABEL, component.scope) ?? "Cloud profile";
  if (component.kind === "other" && component.scope) return ownLabel(OTHER_TARGET_CATEGORIES, component.scope) ?? `${component.scope} target`;
  return PROTECTION_TARGET_LABEL[component.kind];
}

/** The same pattern the older warnings used. A hint, never a decision. */
const PRODUCTION_NAME = /prod|production|live/i;

export function looksLikeProductionName(value: string | null | undefined): boolean {
  return typeof value === "string" && PRODUCTION_NAME.test(value);
}

/** Resolve a target to its level. The strictest contributor wins: a trusted
 *  folder does not make an unassigned cluster trusted, and an assignment for
 *  one target never lowers another. */
export function resolveProtection(subject: ProtectionSubject, assignments: readonly ProtectionAssignment[]): ProtectionResolution {
  const reasons: ProtectionReason[] = [];
  const warnings: string[] = [];
  const named = (value: string, level: ProtectionLevel) => {
    if (level !== "protected" && looksLikeProductionName(value)) {
      warnings.push(`“${value}” looks like a production name. Names never set protection; assign it in Settings → Permissions if it is production.`);
    }
  };

  const { location } = subject;
  if (location.kind === "unknown") {
    reasons.push({ kind: "terminal", value: null, level: "reviewed", source: "unverified-location", text: `Where this terminal runs is not verified (${location.reason}). Treated as unknown infrastructure.` });
  } else if (location.kind === "ssh") {
    const component: TargetComponent = { kind: "ssh-host", value: location.host };
    const assignment = componentAssignment(component, assignments);
    const level = assignment?.level ?? "reviewed";
    reasons.push(assignment
      ? { kind: "ssh-host", value: location.host, level, source: "assigned", text: `SSH host ${location.host} is assigned ${PROTECTION_LEVEL_LABEL[level]}.` }
      : { kind: "ssh-host", value: location.host, level, source: "default-infrastructure", text: `SSH host ${location.host} has no protection assigned, so it is treated as unknown infrastructure.` });
    named(location.host, level);
  } else if (location.folder) {
    const assignment = folderAssignment(location.folder, assignments);
    const level = assignment?.level ?? "trusted";
    reasons.push(assignment
      ? { kind: "workspace", value: assignment.value, level, source: "assigned", text: `${assignment.value === normalizeFolder(location.folder) ? "This folder" : `This folder is inside ${assignment.value}, which`} is assigned ${PROTECTION_LEVEL_LABEL[level]}.` }
      : { kind: "workspace", value: location.folder, level, source: "default-local", text: "A local folder with nothing assigned: trusted development." });
  } else {
    reasons.push({ kind: "workspace", value: null, level: "trusted", source: "default-local", text: "This computer, folder not reported: trusted development unless infrastructure is in play." });
  }

  if (location.kind === "local") {
    const seenFolders = new Set<string>();
    for (const folder of subject.folders ?? []) {
      // A folder chosen when the command runs also leaves every relative
      // path after it unknown, so it is always reviewed.
      if (folder === null) {
        if (seenFolders.has("")) continue;
        seenFolders.add("");
        reasons.push({ kind: "workspace", value: null, level: "reviewed", source: "unidentified", text: "The command moves to a folder chosen when it runs, so Glyph cannot tell which assignment applies." });
        continue;
      }
      const normalized = normalizeFolder(folder);
      if (seenFolders.has(normalized) || (location.folder && normalizeFolder(location.folder) === normalized)) continue;
      seenFolders.add(normalized);
      const assignment = folderAssignment(normalized, assignments);
      const level = assignment?.level ?? "trusted";
      reasons.push(assignment
        ? { kind: "workspace", value: assignment.value, level, source: "assigned", text: `The command runs in ${normalized}${assignment.value === normalized ? "" : `, inside ${assignment.value}`}, which is assigned ${PROTECTION_LEVEL_LABEL[level]}.` }
        : { kind: "workspace", value: normalized, level, source: "default-local", text: `The command runs in ${normalized}, a local folder with nothing assigned.` });
    }
    const current = location.folder ? folderAssignment(location.folder, assignments) : null;
    const currentLevel = current?.level ?? "trusted";
    const seenPaths = new Set<string>();
    const raise = (assignment: ProtectionAssignment, text: string) => {
      if (RANK[assignment.level] <= RANK[currentLevel] || seenPaths.has(assignment.value)) return;
      seenPaths.add(assignment.value);
      reasons.push({ kind: "workspace", value: assignment.value, level: assignment.level, source: "assigned", text });
    };
    const label = (assignment: ProtectionAssignment) => PROTECTION_LEVEL_LABEL[assignment.level];
    // A path Glyph cannot know can only matter through an assignment
    // stricter than where the command already stands; with none, whatever
    // folder it turns out to be in is trusted development too. What the
    // program shows of such a file is the classifier's concern (sensitive).
    const stricter = assignments.some((assignment) => assignment.kind === "workspace" && RANK[assignment.level] > RANK[currentLevel]);
    for (const path of subject.paths ?? []) {
      if (path === null) {
        if (seenPaths.has("") || RANK.reviewed <= RANK[currentLevel] || !stricter) continue;
        seenPaths.add("");
        reasons.push({ kind: "workspace", value: null, level: "reviewed", source: "unidentified", text: "It names a path Glyph cannot resolve until the command runs, so Glyph cannot tell which folder it is in." });
        continue;
      }
      const normalized = normalizeFolder(path);
      if (hasGlob(normalized)) {
        for (const assignment of assignments) {
          if (assignment.kind !== "workspace" || assignment.level === "trusted") continue;
          if (patternReaches(normalized, assignment.value, { ignoreCase: true })) {
            raise(assignment, `It names ${normalized}, which can match files in ${assignment.value}, assigned ${label(assignment)}.`);
          } else if (subject.reachesBelow && patternReaches(normalized, assignment.value, { ignoreCase: true, above: true })) {
            raise(assignment, `It names ${normalized}, which can match a folder that contains ${assignment.value}, assigned ${label(assignment)}.`);
          }
        }
        continue;
      }
      const assignment = folderAssignment(normalized, assignments);
      if (assignment) raise(assignment, `It names ${normalized}, inside ${assignment.value}, which is assigned ${label(assignment)}.`);
      if (subject.reachesBelow) {
        for (const inner of assignments) {
          if (inner.kind !== "workspace" || inner.level === "trusted" || normalizeFolder(inner.value) === normalized) continue;
          if (folderContains(normalized, inner.value, true)) raise(inner, `It acts on ${normalized}, which contains ${inner.value}, assigned ${label(inner)}.`);
        }
      }
    }
  }

  const seen = new Set<string>();
  for (const component of subject.components) {
    const key = JSON.stringify([component.kind, component.scope ?? "", component.value, component.ambiguous === true]);
    if (seen.has(key)) continue;
    seen.add(key);
    const label = componentLabel(component);
    if (component.value === null) {
      reasons.push({ kind: component.kind, scope: component.scope, value: null, level: "reviewed", source: "unidentified", text: `${label} is in play but Glyph could not identify which one, so it is treated as unknown infrastructure.` });
      continue;
    }
    const assignment = componentAssignment(component, assignments);
    if (assignment && assignment.level === "trusted" && component.ambiguous) {
      reasons.push({ kind: component.kind, scope: component.scope, value: component.value, level: "reviewed", source: "ambiguous", text: `${label} ${component.value} is assigned Trusted development, but this command selects another configuration file, so the same name may be a different target.` });
    } else if (assignment) {
      reasons.push({ kind: component.kind, scope: component.scope, value: component.value, level: assignment.level, source: "assigned", text: `${label} ${component.value} is assigned ${PROTECTION_LEVEL_LABEL[assignment.level]}.` });
    } else {
      reasons.push({ kind: component.kind, scope: component.scope, value: component.value, level: "reviewed", source: "default-infrastructure", text: `${label} ${component.value} has no protection assigned, so it is treated as unknown infrastructure.` });
    }
    named(component.value, reasons[reasons.length - 1].level);
  }

  const level = reasons.reduce<ProtectionLevel>((current, reason) => stricterLevel(current, reason.level), "trusted");
  reasons.sort((a, b) => RANK[b.level] - RANK[a.level]);
  return { level, reasons, warnings: [...new Set(warnings)] };
}
