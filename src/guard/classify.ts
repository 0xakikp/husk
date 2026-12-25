/* Production Guard · command classification (Phase 10C; PRODUCTION_GUARD.md
 * §5, "command classification for the listed tools and shell forms").
 *
 * A supplementary safeguard. It reads which programs a command would run —
 * through pipes, chains, subshells, substitutions, redirections, here-docs
 * and wrappers such as sudo, env, xargs, watch, sh -c and ssh — and labels
 * each read-only, mutating, destructive or unknown. It only ever adds caution:
 * the policy decides which commands need a review, and nothing here can skip
 * one. Anything it cannot read, every program it does not know, every
 * program chosen at run time and every script is unknown, never safe.
 *
 * Aliases, shell functions and scripts are invisible to it: a known name is
 * classified by what that program does, and a script by nothing at all. */

import { parseShell, type ShellRedirect, type ShellWord } from "./shellParse";
import type { ProtectionTargetKind } from "./policy";
import { programDisplay, sensitiveReadPath, writeRisk } from "./classifyArgs";
import { assignmentHandler, toolHandler } from "./classifyTools";

export type CommandRisk = "read-only" | "mutating" | "unknown" | "destructive";

const RISK_RANK: Readonly<Record<CommandRisk, number>> = { "read-only": 0, mutating: 1, unknown: 2, destructive: 3 };

export const RISK_LABEL: Readonly<Record<CommandRisk, string>> = {
  "read-only": "Read-only",
  mutating: "Makes changes",
  unknown: "Unknown effect",
  destructive: "Destructive",
};

export function worseRisk(a: CommandRisk, b: CommandRisk): CommandRisk {
  return RISK_RANK[a] >= RISK_RANK[b] ? a : b;
}

export function riskAtLeast(risk: CommandRisk, floor: CommandRisk): boolean {
  return RISK_RANK[risk] >= RISK_RANK[floor];
}

export type ToolFamily =
  | "kubernetes" | "helm" | "openstack" | "aws" | "azure" | "gcloud" | "oci"
  | "terraform" | "pulumi" | "docker" | "linux" | "ssh" | "database" | "git"
  | "ansible" | "vault" | "network" | "package" | "shell" | "interpreter"
  | "infrastructure-cli" | "unknown";

export const FAMILY_LABEL: Readonly<Record<ToolFamily, string>> = {
  kubernetes: "Kubernetes", helm: "Helm", openstack: "OpenStack", aws: "AWS",
  azure: "Azure", gcloud: "Google Cloud", oci: "Oracle Cloud", terraform: "Terraform",
  pulumi: "Pulumi", docker: "Containers", linux: "System", ssh: "SSH", database: "Database",
  git: "Git", ansible: "Ansible", vault: "Vault", network: "Network", package: "Packages",
  shell: "Shell", interpreter: "Script", "infrastructure-cli": "Infrastructure CLI", unknown: "Unknown",
};

/** Output that must not reach an AI provider on its own: credentials, or
 *  customer data such as logs, query results and dumps. */
export type SensitiveKind = "secrets" | "data";

export type SelectorKind =
  | "kubernetes-context" | "kubernetes-namespace" | "kubeconfig" | "kubernetes-server"
  | "cloud-profile" | "cloud-region" | "terraform-workspace" | "terraform-folder"
  | "ssh-host" | "docker-context" | "docker-host" | "database-host" | "ansible-inventory"
  | "other";

/** What the command itself names: flags, assignments and arguments, never a
 *  verified or resolved target. A null value is named but chosen at run time. */
export type Selector = { kind: SelectorKind; value: string | null; scope?: string; label?: string };

/** Infrastructure a program acts on. "command": the command names it.
 *  "default": the tool's current default applies; the execution review fills
 *  it in from what Glyph observes, or leaves it unidentified. */
export type TargetDraft = {
  kind: Exclude<ProtectionTargetKind, "workspace">;
  scope?: string;
  value: string | null;
  source: "command" | "default";
  /** Another configuration file or server is named, so the name may mean a
   *  different target. Can raise protection, never lower it. */
  ambiguous?: boolean;
};

export type InfraTarget = TargetDraft & {
  /** The SSH host the program runs on, when a command runs it remotely. */
  host: string | null;
  /** The container or pod it runs in, when a command runs it there. */
  container: string | null;
};

export type ToolVerdict = {
  family: ToolFamily;
  risk: CommandRisk;
  /** Short, e.g. "kubectl delete". */
  operation: string;
  impact?: string;
  reasons?: string[];
  /** Acts on infrastructure or another system, not only this shell. */
  infrastructure?: boolean;
  sensitive?: SensitiveKind | null;
  resources?: string[];
  selectors?: Selector[];
  targets?: TargetDraft[];
  /** A folder the command moves the shell to (cd, pushd) or acts in (git -C,
   *  env -C, terraform -chdir): the literal path, or null when it is chosen
   *  at run time. */
  folder?: FolderUse;
  writes?: boolean;
  /** Runs with elevated privileges (ansible --become and similar). */
  elevated?: boolean;
};

export type FolderUse = { path: string | null; moves: boolean };

export type NestedContext = { host?: string | null; container?: string | null; elevated?: boolean };

export type ToolInput = {
  /** Lowercased name without its folder, e.g. "kubectl". */
  program: string;
  /** As written, e.g. "/usr/local/bin/kubectl". */
  written: string;
  args: readonly ShellWord[];
  /** Assignments in effect for this invocation (prefix and env wrapper). */
  env: ReadonlyMap<string, ShellWord>;
  stdin: { piped: boolean; script: string | null };
  /** Classify a command this one runs. */
  nestedWords(words: readonly ShellWord[], where?: NestedContext): void;
  nestedText(text: string, where?: NestedContext): void;
  /** True inside a remote host or container: local defaults never apply. */
  remote: boolean;
};

export type ToolHandler = (input: ToolInput) => ToolVerdict;

export type Invocation = {
  program: string;
  family: ToolFamily;
  argv: string[];
  risk: CommandRisk;
  operation: string;
  impact: string;
  reasons: string[];
  infrastructure: boolean;
  sensitive: SensitiveKind | null;
  elevated: boolean;
  host: string | null;
  container: string | null;
  resources: string[];
  selectors: Selector[];
  targets: InfraTarget[];
  writes: boolean;
};

/** A finding that belongs to the shell text rather than one program:
 *  unreadable syntax, redirections, history expansion. */
export type ShellFinding = {
  risk: CommandRisk;
  reason: string;
  sensitive?: SensitiveKind;
  writes?: boolean;
  host: string | null;
};

export type CommandClassification = {
  command: string;
  risk: CommandRisk;
  invocations: Invocation[];
  findings: ShellFinding[];
  infrastructure: boolean;
  sensitive: SensitiveKind | null;
  elevated: boolean;
  writesFiles: boolean;
  targets: InfraTarget[];
  /** Folders it moves to or acts in, in order, beyond the terminal's own. */
  folders: FolderUse[];
  /** Literal words that look like file paths, in order, from commands that
   *  run on this machine. Used only to add caution: a path inside a folder
   *  with a stricter assignment raises the protection level. */
  paths: string[];
  /** Why the risk is what it is, worst first. */
  reasons: string[];
  /** Set when some of the text could not be read. */
  problem: string | null;
};

const MAX_DEPTH = 5;
const MAX_INVOCATIONS = 200;
const MAX_PATHS = 64;

/** The path a word names, if it looks like one: absolute, home-relative or
 *  with a folder part. Option values (--file=x/y) count; URLs and remote
 *  copy targets (host:path) do not. */
export function pathLike(word: string): string | null {
  const value = /^--?[A-Za-z][\w-]*=/.test(word) ? word.slice(word.indexOf("=") + 1) : word;
  if (!value || value.startsWith("-")) return null;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value)) return null;
  if (/^[^/]*:/.test(value) && !value.startsWith("/")) return null;
  if (value === "." || value === ".." || value === "~" || value.includes("/")) return value;
  return null;
}
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)\+?=/;

/** Assignments that change which program runs or inject code. */
const CODE_ENVIRONMENT = /^(?:PATH|LD_[A-Z_]+|DYLD_[A-Z_]+|BASH_ENV|ENV|PROMPT_COMMAND|IFS|SHELLOPTS|BASHOPTS|GIT_SSH|GIT_SSH_COMMAND|GIT_EXTERNAL_DIFF|GIT_PAGER|GIT_EDITOR|GIT_EXEC_PATH|GIT_CONFIG[A-Z_]*|GIT_ASKPASS|SSH_ASKPASS|PAGER|EDITOR|VISUAL|NODE_OPTIONS|PYTHONSTARTUP|PYTHONPATH|PERL5OPT|PERL5LIB|RUBYOPT|RUBYLIB|LESSOPEN|LESSCLOSE|ZDOTDIR|HISTFILE)$/;

/** A variable whose value is probably a credential. */
const SECRET_VARIABLE = /\$\{?[A-Za-z0-9_]*(?:SECRET|TOKEN|PASSW(?:OR)?D|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL)[A-Za-z0-9_]*\}?/i;

const DEFAULT_IMPACT: Readonly<Record<CommandRisk, string>> = {
  "read-only": "Reads information. Nothing is changed.",
  mutating: "Changes files, settings or processes where it runs.",
  unknown: "Glyph cannot tell what this does, so it is treated as unknown.",
  destructive: "Deletes, overwrites or stops something, which may not be reversible.",
};

type WalkContext = {
  depth: number;
  host: string | null;
  container: string | null;
  elevated: boolean;
  env: ReadonlyMap<string, ShellWord>;
};

class Collector {
  readonly invocations: Invocation[] = [];
  readonly findings: ShellFinding[] = [];
  readonly folders: FolderUse[] = [];
  readonly paths: string[] = [];
  problem: string | null = null;
  overflow = false;

  path(ctx: WalkContext, word: ShellWord): void {
    if (ctx.host !== null || ctx.container !== null || (word.dynamic && word.home !== true)) return;
    const value = pathLike(word.value);
    if (value === null || this.paths.length >= MAX_PATHS || this.paths.includes(value)) return;
    this.paths.push(value);
  }

  finding(ctx: WalkContext, finding: Omit<ShellFinding, "host">): void {
    this.findings.push({ ...finding, host: ctx.host });
  }

  add(invocation: Invocation): void {
    if (this.invocations.length >= MAX_INVOCATIONS) { this.overflow = true; return; }
    this.invocations.push(invocation);
  }
}

function walkText(text: string, collector: Collector, ctx: WalkContext): void {
  if (ctx.depth > MAX_DEPTH) {
    collector.finding(ctx, { risk: "unknown", reason: "Commands are nested too deeply for Glyph to read." });
    return;
  }
  const parsed = parseShell(text);
  if (parsed.problem) {
    collector.problem ??= parsed.problem;
    collector.finding(ctx, { risk: "unknown", reason: `Glyph could not read all of it: ${parsed.problem}.` });
  }
  if (parsed.features.has("history-expansion")) {
    collector.finding(ctx, { risk: "unknown", reason: "“!” would recall an earlier command from the shell history, which Glyph cannot see." });
  }
  if (parsed.features.has("function-definition")) {
    collector.finding(ctx, { risk: "mutating", reason: "It defines a shell function." });
  }
  for (const substitution of parsed.substitutions) walkText(substitution, collector, { ...ctx, depth: ctx.depth + 1 });
  for (const command of parsed.commands) {
    for (const redirect of command.redirects) redirectFinding(redirect, command.words.length === 0, collector, ctx);
    const script = command.redirects.find((redirect) => redirect.op === "<<" || redirect.op === "<<-" || redirect.op === "<<<")?.body ?? null;
    if (command.words.length) walkWords(command.words, collector, ctx, { piped: command.pipedFrom, script });
  }
}

const WRITE_OPS = new Set([">", ">>", ">|", "&>", "&>>", "<>"]);
const QUIET_SINK = /^\/dev\/(?:null|stdout|stderr|tty|fd\/[0-2])$/;

function redirectFinding(redirect: ShellRedirect, alone: boolean, collector: Collector, ctx: WalkContext): void {
  const target = redirect.target;
  if (!target) return;
  const duplicate = (redirect.op === ">&" || redirect.op === "<&") && /^(?:\d+-?|-)$/.test(target.value) && !target.dynamic;
  if (duplicate) return;
  if (WRITE_OPS.has(redirect.op) || redirect.op === ">&") {
    if (!target.dynamic && QUIET_SINK.test(target.value)) return;
    collector.path(ctx, target);
    const risk = writeRisk(target.value);
    const path = target.dynamic ? "a file chosen when the command runs" : target.value;
    if (risk === "destructive") {
      collector.finding(ctx, { risk, writes: true, reason: `It writes to ${target.value}, a shell, SSH, credential or system file.` });
    } else if (alone && (redirect.op === ">" || redirect.op === ">|")) {
      collector.finding(ctx, { risk: "destructive", writes: true, reason: `It empties ${path}.` });
    } else {
      collector.finding(ctx, { risk: "mutating", writes: true, reason: `It writes to ${path}.` });
    }
    return;
  }
  if (redirect.op === "<" || redirect.op === "<>") collector.path(ctx, target);
  if ((redirect.op === "<" || redirect.op === "<&") && sensitiveReadPath(target.value)) {
    collector.finding(ctx, { risk: "read-only", sensitive: "secrets", reason: `It reads ${target.value}, which can contain credentials.` });
  }
}

/** The program a word names: a bare name, or a path in a system folder.
 *  Anything else (./deploy.sh, ../bin/tool, a project path) is a script. */
function programName(word: string): string | null {
  if (!word.includes("/")) return word.toLowerCase();
  const match = /^\/(?:usr\/(?:local\/)?|opt\/homebrew\/|opt\/local\/)?s?bin\/([^/]+)$/.exec(word);
  return match ? match[1].toLowerCase() : null;
}

type Stdin = { piped: boolean; script: string | null };

function walkWords(words: readonly ShellWord[], collector: Collector, ctx: WalkContext, stdin: Stdin): void {
  const env = new Map(ctx.env);
  let index = 0;
  const assignments: string[] = [];
  while (index < words.length && ASSIGNMENT.test(words[index].value)) {
    const name = ASSIGNMENT.exec(words[index].value)![1];
    const valueText = words[index].value.slice(words[index].value.indexOf("=") + 1);
    env.set(name, { ...words[index], value: valueText });
    collector.path(ctx, { ...words[index], value: valueText });
    assignments.push(name);
    index++;
  }
  for (const name of assignments) {
    if (CODE_ENVIRONMENT.test(name)) {
      collector.finding(ctx, { risk: "unknown", reason: `It sets ${name}, which changes which program runs or what it loads.` });
    }
  }
  if (index >= words.length) {
    if (assignments.length) {
      const verdict = assignmentHandler({
        program: "export", written: "", args: words, env, stdin,
        nestedWords: () => {}, nestedText: () => {}, remote: ctx.host !== null || ctx.container !== null,
      });
      record(collector, ctx, "export", words.map((word) => word.value), verdict);
    }
    return;
  }
  const programWord = words[index];
  const args = words.slice(index + 1);
  const argv = words.slice(index).map((word) => word.value);
  for (const word of args) collector.path(ctx, word);
  if (programWord.dynamic) {
    record(collector, ctx, programWord.value || "?", argv, {
      family: "unknown", risk: "unknown", operation: "a program chosen when the command runs",
      reasons: ["The program to run is expanded when the command runs, so Glyph cannot tell what it is."],
    });
    return;
  }
  const program = programName(programWord.value);
  if (!program) {
    collector.path(ctx, programWord);
    record(collector, ctx, programWord.value, argv, {
      family: "interpreter", risk: "unknown", operation: `runs ${programWord.value}`,
      reasons: [`${programWord.value} is a script or a program outside the system folders; Glyph cannot read what it does.`],
    });
    return;
  }

  const nestedCtx = (where: NestedContext = {}): WalkContext => ({
    depth: ctx.depth + 1,
    host: where.host !== undefined ? where.host : ctx.host,
    container: where.container !== undefined ? where.container : ctx.container,
    elevated: ctx.elevated || where.elevated === true,
    env: where.host || where.container ? new Map() : env,
  });
  const input: ToolInput = {
    program,
    written: programWord.value,
    args,
    env,
    stdin,
    remote: ctx.host !== null || ctx.container !== null,
    nestedWords: (nested, where) => {
      if (ctx.depth + 1 > MAX_DEPTH) {
        collector.finding(ctx, { risk: "unknown", reason: "Commands are nested too deeply for Glyph to read." });
        return;
      }
      if (nested.length) walkWords(nested, collector, nestedCtx(where), { piped: false, script: null });
    },
    nestedText: (text, where) => walkText(text, collector, nestedCtx(where)),
  };

  const wrapper = WRAPPERS[program];
  if (wrapper) {
    const result = wrapper(input);
    if (result.kind === "run") {
      if (result.folder && ctx.host === null && ctx.container === null) collector.folders.push(result.folder);
      const next: WalkContext = { ...ctx, depth: ctx.depth + 1, elevated: ctx.elevated || result.elevated === true, env: result.env ?? env };
      if (next.depth > MAX_DEPTH) {
        collector.finding(ctx, { risk: "unknown", reason: "Commands are nested too deeply for Glyph to read." });
        return;
      }
      walkWords(result.words, collector, next, stdin);
      return;
    }
    record(collector, { ...ctx, elevated: ctx.elevated || result.verdict.elevated === true }, program, argv, result.verdict);
    return;
  }

  const handler = toolHandler(program);
  const verdict: ToolVerdict = handler ? handler(input) : {
    family: "unknown",
    risk: "unknown",
    operation: `runs ${programDisplay(programWord.value)}`,
    reasons: [`${programDisplay(programWord.value)} is not a program Glyph knows. It may be an alias, a shell function, a custom CLI or a script.`],
  };
  if (verdict.folder && ctx.host === null && ctx.container === null) collector.folders.push(verdict.folder);
  record(collector, ctx, program, argv, verdict);
}

function record(collector: Collector, ctx: WalkContext, program: string, argv: string[], verdict: ToolVerdict): void {
  const elevated = ctx.elevated || verdict.elevated === true;
  collector.add({
    program,
    family: verdict.family,
    argv,
    risk: verdict.risk,
    operation: verdict.operation,
    impact: verdict.impact ?? (verdict.infrastructure && verdict.risk === "mutating"
      ? `Changes ${FAMILY_LABEL[verdict.family]} resources or another system.`
      : DEFAULT_IMPACT[verdict.risk]),
    reasons: verdict.reasons ?? [],
    infrastructure: verdict.infrastructure === true || ctx.host !== null || ctx.container !== null,
    sensitive: verdict.sensitive ?? null,
    elevated,
    host: ctx.host,
    container: ctx.container,
    resources: verdict.resources ?? [],
    selectors: verdict.selectors ?? [],
    targets: (verdict.targets ?? []).map((target) => ({ ...target, host: ctx.host, container: ctx.container })),
    writes: verdict.writes === true,
  });
}

/* ── Wrappers ───────────────────────────────────────────────────────────── */

type WrapperResult =
  | { kind: "run"; words: readonly ShellWord[]; elevated?: boolean; env?: ReadonlyMap<string, ShellWord>; folder?: FolderUse }
  | { kind: "verdict"; verdict: ToolVerdict };

type Wrapper = (input: ToolInput) => WrapperResult;

/** Read a wrapper's options; `withValue` options consume the next word. The
 *  first word that is not an option starts the wrapped command. Returns its
 *  index (null if an option is unknown or expanded at run time) and the
 *  options seen, values excluded. */
function scanOptions(args: readonly ShellWord[], withValue: ReadonlySet<string>, flags: ReadonlySet<string>): { index: number | null; seen: string[] } {
  const seen: string[] = [];
  let index = 0;
  while (index < args.length) {
    const word = args[index];
    if (word.dynamic) return { index: null, seen };
    const value = word.value;
    if (value === "--") return { index: index + 1, seen };
    if (!value.startsWith("-") || value === "-") return { index, seen };
    seen.push(value);
    if (withValue.has(value)) { index += 2; continue; }
    if (flags.has(value)) { index++; continue; }
    const eq = value.indexOf("=");
    if (value.startsWith("--") && eq > 0 && (withValue.has(value.slice(0, eq)) || flags.has(value.slice(0, eq)))) { index++; continue; }
    if (!value.startsWith("--") && value.length > 2) {
      if (withValue.has(value.slice(0, 2))) { index++; continue; }
      if ([...value.slice(1)].every((letter) => flags.has(`-${letter}`))) { index++; continue; }
      const last = `-${value[value.length - 1]}`;
      if ([...value.slice(1, -1)].every((letter) => flags.has(`-${letter}`)) && withValue.has(last)) { index += 2; continue; }
    }
    return { index: null, seen };
  }
  return { index: Math.min(index, args.length), seen };
}

function skipOptions(args: readonly ShellWord[], withValue: ReadonlySet<string>, flags: ReadonlySet<string>): number | null {
  return scanOptions(args, withValue, flags).index;
}

const set = (...values: string[]): ReadonlySet<string> => new Set(values);

function wrapperUnknown(program: string, reason: string, elevated = false): WrapperResult {
  return { kind: "verdict", verdict: { family: "shell", risk: "unknown", operation: `runs ${program}`, reasons: [reason], elevated } };
}

function plainWrapper(withValue: ReadonlySet<string>, flags: ReadonlySet<string>, options: { positional?: number; empty?: ToolVerdict } = {}): Wrapper {
  return (input) => {
    const start = skipOptions(input.args, withValue, flags);
    if (start === null) return wrapperUnknown(input.program, `${input.program} has options Glyph cannot read.`);
    const index = start + (options.positional ?? 0);
    if (index > input.args.length || (options.positional && input.args.slice(start, index).some((word) => word.dynamic))) {
      return wrapperUnknown(input.program, `${input.program} has arguments Glyph cannot read.`);
    }
    const words = input.args.slice(index);
    if (!words.length) {
      return options.empty
        ? { kind: "verdict", verdict: options.empty }
        : { kind: "verdict", verdict: { family: "shell", risk: "read-only", operation: input.program } };
    }
    return { kind: "run", words };
  };
}

const SUDO_VALUE = set("-u", "--user", "-g", "--group", "-p", "--prompt", "-C", "--close-from", "-h", "--host", "-T", "--command-timeout", "-D", "--chdir", "-R", "--chroot", "-U", "--other-user", "-r", "--role", "-t", "--type");
const SUDO_FLAGS = set("-E", "--preserve-env", "-H", "--set-home", "-n", "--non-interactive", "-S", "--stdin", "-k", "--reset-timestamp", "-b", "--background", "-P", "--preserve-groups", "-A", "--askpass", "-B", "--bell",
  "-i", "--login", "-s", "--shell", "-e", "--edit", "-l", "--list", "-v", "--validate", "-K", "--remove-timestamp", "-V", "--version");

const WRAPPERS: Readonly<Record<string, Wrapper>> = {
  sudo: (input) => {
    const { index, seen } = scanOptions(input.args, SUDO_VALUE, SUDO_FLAGS);
    if (index === null) return wrapperUnknown("sudo", "sudo has options Glyph cannot read.", true);
    const has = (long: string, letter: string) => seen.some((flag) => flag === long || (/^-[a-zA-Z]+$/.test(flag) && flag.includes(letter)));
    const words = input.args.slice(index);
    if (has("--edit", "e")) {
      return { kind: "verdict", verdict: { family: "linux", risk: "mutating", operation: "sudoedit", elevated: true, reasons: ["It edits files as root."], writes: true } };
    }
    if (has("--login", "i") || has("--shell", "s")) {
      if (!words.length) return wrapperUnknown("sudo", "It opens a shell as another user, usually root.", true);
      // sudo -s cmd / sudo -i cmd: the rest runs through a shell.
      input.nestedText(words.map((word) => word.value).join(" "), { elevated: true });
      return { kind: "verdict", verdict: { family: "shell", risk: "read-only", operation: "sudo", elevated: true, reasons: ["It runs the rest through a root shell."] } };
    }
    if (!words.length) {
      return seen.length
        ? { kind: "verdict", verdict: { family: "shell", risk: "read-only", operation: "sudo", elevated: true } }
        : wrapperUnknown("sudo", "sudo with nothing to run.", true);
    }
    return { kind: "run", words, elevated: true };
  },
  doas: (input) => {
    const start = skipOptions(input.args, set("-u", "-C"), set("-n", "-s", "-L"));
    if (start === null) return wrapperUnknown("doas", "doas has options Glyph cannot read.", true);
    const words = input.args.slice(start);
    if (!words.length || input.args.some((word) => word.value === "-s")) return wrapperUnknown("doas", "It opens a shell as another user, usually root.", true);
    return { kind: "run", words, elevated: true };
  },
  su: () => wrapperUnknown("su", "It switches to another user, usually root, and runs whatever follows.", true),
  env: (input) => {
    const env = new Map(input.env);
    const args = input.args;
    let index = 0;
    let cleared = false;
    let folder: FolderUse | undefined;
    while (index < args.length) {
      const word = args[index];
      if (word.dynamic && !ASSIGNMENT.test(word.value)) return wrapperUnknown("env", "env has arguments that are expanded when it runs.");
      const value = word.value;
      if (value === "--") { index++; break; }
      if (value === "-i" || value === "--ignore-environment" || value === "-") { cleared = true; index++; continue; }
      if (value === "-0" || value === "--null" || value === "-v" || value === "--debug") { index++; continue; }
      if (value === "-u" || value === "--unset" || value === "-C" || value === "--chdir") {
        if (value === "-C" || value === "--chdir") folder = { path: args[index + 1] && !args[index + 1].dynamic ? args[index + 1].value : null, moves: false };
        index += 2; continue;
      }
      if (/^--chdir=/.test(value) || /^-C./.test(value)) {
        folder = { path: word.dynamic ? null : value.replace(/^--chdir=|^-C/, ""), moves: false };
        index++; continue;
      }
      if (/^--unset=/.test(value) || /^-u./.test(value)) { index++; continue; }
      if (value === "-S" || value === "--split-string" || value.startsWith("--split-string=") || /^-S./.test(value)) {
        const text = value === "-S" || value === "--split-string" ? args[index + 1]?.value ?? "" : value.replace(/^--split-string=|^-S/, "");
        const rest = args.slice(value === "-S" || value === "--split-string" ? index + 2 : index + 1).map((w) => w.value);
        input.nestedText([text, ...rest].join(" "));
        return { kind: "verdict", verdict: { family: "shell", risk: "read-only", operation: "env -S" } };
      }
      if (value.startsWith("-")) return wrapperUnknown("env", "env has options Glyph cannot read.");
      const assignment = ASSIGNMENT.exec(value);
      if (assignment) {
        env.set(assignment[1], { ...word, value: value.slice(value.indexOf("=") + 1) });
        if (CODE_ENVIRONMENT.test(assignment[1])) {
          return wrapperUnknown("env", `It sets ${assignment[1]}, which changes which program runs or what it loads.`);
        }
        index++;
        continue;
      }
      break;
    }
    const words = args.slice(index);
    if (!words.length) {
      return { kind: "verdict", verdict: cleared
        ? { family: "shell", risk: "read-only", operation: "env" }
        : { family: "shell", risk: "read-only", operation: "env", sensitive: "secrets", reasons: ["It prints the environment, which can contain credentials."] } };
    }
    return { kind: "run", words, env, folder };
  },
  command: (input) => {
    const first = input.args[0];
    if (first && !first.dynamic && /^-[pvV]*[vV][pvV]*$/.test(first.value)) {
      return { kind: "verdict", verdict: { family: "shell", risk: "read-only", operation: "command -v" } };
    }
    return plainWrapper(set(), set("-p"))(input);
  },
  builtin: plainWrapper(set(), set()),
  exec: (input) => {
    const start = skipOptions(input.args, set("-a"), set("-c", "-l"));
    if (start === null || start >= input.args.length) {
      return wrapperUnknown("exec", "exec without a program changes where this shell’s input and output go.");
    }
    return { kind: "run", words: input.args.slice(start) };
  },
  nohup: plainWrapper(set(), set()),
  setsid: plainWrapper(set(), set("-c", "--ctty", "-f", "--fork", "-w", "--wait")),
  time: plainWrapper(set("-o", "--output", "-f", "--format"), set("-p", "-a", "--append", "-v", "--verbose", "-l")),
  nice: plainWrapper(set("-n", "--adjustment"), set()),
  ionice: plainWrapper(set("-c", "--class", "-n", "--classdata", "-p", "--pid", "-P", "--pgid", "-u", "--uid"), set("-t", "--ignore")),
  stdbuf: plainWrapper(set("-i", "--input", "-o", "--output", "-e", "--error"), set()),
  caffeinate: plainWrapper(set("-t", "-w"), set("-d", "-i", "-m", "-s", "-u")),
  chronic: plainWrapper(set(), set("-e", "-v")),
  timeout: plainWrapper(set("-s", "--signal", "-k", "--kill-after"), set("--preserve-status", "--foreground", "-v", "--verbose"), { positional: 1 }),
  gtimeout: plainWrapper(set("-s", "--signal", "-k", "--kill-after"), set("--preserve-status", "--foreground", "-v", "--verbose"), { positional: 1 }),
};

/* ── Public API ─────────────────────────────────────────────────────────── */

function summarize(command: string, collector: Collector): CommandClassification {
  const { invocations, findings } = collector;
  if (collector.overflow) findings.push({ risk: "unknown", reason: "It runs more programs than Glyph reads at once.", host: null });
  if (!invocations.length && !findings.length) {
    findings.push({ risk: "unknown", reason: "There is no command Glyph can read.", host: null });
  }
  let risk: CommandRisk = "read-only";
  for (const item of [...invocations, ...findings]) risk = worseRisk(risk, item.risk);
  const kinds = [...invocations.map((item) => item.sensitive), ...findings.map((item) => item.sensitive ?? null)];
  const sensitive: SensitiveKind | null = kinds.includes("secrets") ? "secrets" : kinds.includes("data") ? "data" : null;
  const reasons: { risk: CommandRisk; text: string }[] = [];
  for (const finding of findings) reasons.push({ risk: finding.risk, text: finding.reason });
  for (const invocation of invocations) for (const text of invocation.reasons) reasons.push({ risk: invocation.risk, text });
  reasons.sort((a, b) => RISK_RANK[b.risk] - RISK_RANK[a.risk]);
  const seenTargets = new Set<string>();
  const targets: InfraTarget[] = [];
  for (const invocation of invocations) {
    for (const target of invocation.targets) {
      const key = JSON.stringify([target.kind, target.scope ?? "", target.value, target.source, target.ambiguous === true, target.host, target.container]);
      if (seenTargets.has(key)) continue;
      seenTargets.add(key);
      targets.push(target);
    }
  }
  return {
    command,
    risk,
    invocations,
    findings,
    infrastructure: invocations.some((item) => item.infrastructure),
    sensitive,
    elevated: invocations.some((item) => item.elevated),
    writesFiles: findings.some((finding) => finding.writes) || invocations.some((item) => item.writes),
    targets,
    folders: collector.folders,
    paths: collector.paths,
    reasons: [...new Set(reasons.map((reason) => reason.text))],
    problem: collector.problem,
  };
}

/** Classify one command line (or a multi-line script). Pure; never runs or
 *  expands anything. */
export function classifyCommand(command: string): CommandClassification {
  const collector = new Collector();
  const root: WalkContext = { depth: 0, host: null, container: null, elevated: false, env: new Map() };
  if (command.trim()) walkText(command, collector, root);
  if (SECRET_VARIABLE.test(command)) {
    collector.finding(root, { risk: "read-only", sensitive: "secrets", reason: "It expands a variable whose name suggests a credential." });
  }
  return summarize(command, collector);
}

/** Classify several commands that run one after another (workflow steps) as
 *  one result, each step read on its own. */
export function classifySteps(steps: readonly string[], command = steps.join("\n")): CommandClassification {
  const collector = new Collector();
  const root: WalkContext = { depth: 0, host: null, container: null, elevated: false, env: new Map() };
  for (const step of steps) {
    if (step.trim()) walkText(step, collector, root);
    if (SECRET_VARIABLE.test(step)) {
      collector.finding(root, { risk: "read-only", sensitive: "secrets", reason: "It expands a variable whose name suggests a credential." });
    }
  }
  return summarize(command, collector);
}
