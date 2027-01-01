/* Production Guard · shell, system, SSH, Git, network, database and package
 * tool tables (Phase 10C), and the registry the classifier dispatches on.
 * Infrastructure CLIs live in classifyInfra.ts. A name missing here is an
 * unknown program; a script is unknown. */

import type { ShellWord } from "./shellParse";
import type { CommandRisk, Selector, SensitiveKind, TargetDraft, ToolHandler, ToolInput, ToolVerdict } from "./classify";
import {
  codeEnvironmentVariable, dataReadPath, dataReadPattern, flags, hasLetter, hasOption, lit, longOptionName, option, optionValues, optionWords, parseArgs,
  plantsSubstitution, runtimeWord, SENSITIVE_WRITE_SAMPLES, sensitiveReadPath, sensitiveReadPattern, shown, writeRisk, writeRiskPattern,
} from "./classifyArgs";
import { INFRA_HANDLERS, classifySql, genericVerbs } from "./classifyInfra";
import { optionPattern, patternOperand } from "./classifyWords";

const RANK: Readonly<Record<CommandRisk, number>> = { "read-only": 0, mutating: 1, unknown: 2, destructive: 3 };
const worse = (a: CommandRisk, b: CommandRisk): CommandRisk => RANK[a] >= RANK[b] ? a : b;

const read = (operation: string, extra: Partial<ToolVerdict> = {}): ToolVerdict => ({ family: "linux", risk: "read-only", operation, ...extra });
const change = (operation: string, extra: Partial<ToolVerdict> = {}): ToolVerdict => ({ family: "linux", risk: "mutating", operation, ...extra });
const unknown = (operation: string, reason: string, extra: Partial<ToolVerdict> = {}): ToolVerdict => ({ family: "linux", risk: "unknown", operation, reasons: [reason], ...extra });
const destroy = (operation: string, reason: string, extra: Partial<ToolVerdict> = {}): ToolVerdict => ({ family: "linux", risk: "destructive", operation, reasons: [reason], ...extra });

const values = (args: readonly ShellWord[]) => args.map((word) => word.value);
const nonOptions = (args: readonly ShellWord[]) => args.filter((word) => word.dynamic || !word.value.startsWith("-") || word.value === "-");
const onlyVersion = (args: readonly ShellWord[]) => args.length === 1 && !args[0].dynamic && ["--version", "-V", "-v", "version", "--help", "-h", "help"].includes(args[0].value);

/** Programs that print what is in the files they read, not only names. */
const CONTENT_READERS = new Set([
  "cat", "bat", "batcat", "less", "more", "most", "head", "tail", "grep", "egrep", "fgrep", "rg", "ag", "ack", "strings", "xxd", "od",
  "hexdump", "base64", "base32", "zcat", "zgrep", "zless", "zmore", "bzcat", "xzcat", "zstdcat", "tac", "nl", "fold", "fmt", "rev",
  "cut", "paste", "column", "uniq", "diff", "colordiff", "delta", "difft", "highlight", "pygmentize", "iconv", "look", "shuf",
  "sed", "gsed", "awk", "gawk", "mawk", "nawk", "jq", "yq", "gojq", "sort", "comm", "join", "tr",
  // cmp -l and -b print the bytes that differ, so comparing with /dev/zero
  // prints a file.
  "cmp",
]);

/** Paths a reader would print; credentials make the output secret, logs,
 *  exports and dumps make it customer data. */
function readerVerdict(name: string, args: readonly ShellWord[], extra: Partial<ToolVerdict> = {}): ToolVerdict {
  const paths = nonOptions(args);
  const content = CONTENT_READERS.has(name);
  let secret = false;
  let data = false;
  let chosenLater = false;
  // A search pattern built at run time is text, not a file it prints.
  const pattern = patternOperand(name, args);
  for (const word of paths) {
    if (runtimeWord(word)) {
      if (content && args.indexOf(word) !== pattern) chosenLater = true;
      continue;
    }
    if (word.pattern ? content && sensitiveReadPattern(word.value) : sensitiveReadPath(word.value)) secret = true;
    else if (content && (word.pattern ? dataReadPattern(word.value) : dataReadPath(word.value))) data = true;
  }
  // A file chosen when the command runs could be any of them.
  return read(name, { resources: shown(paths), sensitive: secret || chosenLater ? "secrets" : data ? "data" : null,
    reasons: secret ? ["It reads a file that can contain credentials."] : chosenLater ? ["It prints a file chosen when the command runs, which could hold credentials or customer data."]
      : data ? ["It reads logs, exports or dumps, which can contain customer data."] : [], ...extra });
}

/** A copy keeps what was in the file under its new name, where a later read
 *  shows it: copying, moving, linking or archiving a file that can hold
 *  credentials, or logs, exports and dumps, is as sensitive as reading it
 *  (second review M4). `verb` is what the program does: "copies". */
function carried(verb: string, sources: readonly ShellWord[]): Partial<ToolVerdict> {
  let secret = false;
  let data = false;
  for (const word of sources) {
    if (runtimeWord(word)) continue;
    const value = word.value;
    if (word.pattern ? sensitiveReadPattern(value) : sensitiveReadPath(value)) secret = true;
    else if (word.pattern ? dataReadPattern(value) : dataReadPath(value)) data = true;
  }
  if (secret) return { sensitive: "secrets", reasons: [`It ${verb} a file that can contain credentials; reading the copy would show them.`] };
  if (data) return { sensitive: "data", reasons: [`It ${verb} logs, exports or dumps, which can contain customer data; reading the copy would show them.`] };
  return {};
}

/** A verdict with what a copy carries added. */
function withCarried(verdict: ToolVerdict, carry: Partial<ToolVerdict>): ToolVerdict {
  if (!carry.sensitive) return verdict;
  return { ...verdict, sensitive: verdict.sensitive === "secrets" ? "secrets" : carry.sensitive, reasons: [...(verdict.reasons ?? []), ...(carry.reasons ?? [])] };
}

/** Commands that write their path arguments. Shell, SSH, credential and
 *  system files make the write destructive; a path built when the command
 *  runs could be any of them. */
function writerVerdict(name: string, paths: readonly ShellWord[], base: CommandRisk = "mutating", extra: Partial<ToolVerdict> = {}): ToolVerdict {
  let risk = base;
  const reasons: string[] = [];
  for (const path of paths) {
    if (runtimeWord(path)) {
      risk = worse(risk, "unknown");
      reasons.push("It writes to a path chosen when the command runs, which could be a shell, SSH, credential or system file.");
    } else if ((path.pattern ? writeRiskPattern(path.value) : writeRisk(path.value)) === "destructive") {
      risk = worse(risk, "destructive");
      reasons.push(`It changes ${path.value}, a shell, SSH, credential or system file.`);
    }
  }
  return { family: "linux", risk, operation: name, resources: shown(paths), writes: true, reasons: [...new Set(reasons)], ...extra };
}

/** Whether a folder holds shell, SSH, credential or system files: the home
 *  folder, or a folder one of them is inside (~/.config, ~/Library, /etc,
 *  /). Files whose names Glyph cannot see, written there, could replace any
 *  of them. A relative folder could be anywhere and is not counted. */
function holdsSensitiveFiles(folder: string): boolean {
  const value = folder.length > 1 ? folder.replace(/\/+$/, "") : folder;
  if (writeRisk(value) === "destructive") return true;
  const home = /^(?:~|\$HOME|\$\{HOME\})(?:\/(.*))?$/.exec(value);
  const inner = home ? home[1] ?? "" : value.startsWith("/") ? value.slice(1) : null;
  if (inner === null) return false;
  if (inner === "") return true;
  const prefix = `${inner.toLowerCase()}/`;
  return SENSITIVE_WRITE_SAMPLES.some((entry) => (home ? entry.absolute !== true : entry.absolute === true) && entry.parts.join("/").toLowerCase().startsWith(prefix));
}

/** What a copy, move, link or extraction into `folder` writes there (Phase
 *  12 audit): each source's own name inside it, so payload/.zshrc into ~ is
 *  ~/.zshrc. Where the names are not known (an archive, dotfiles/. or
 *  rsync's dots/, or a file name pattern), it counts only in a folder that
 *  holds shell or SSH files: anything could land there. Null when none of it
 *  is a shell, SSH, credential or system file. */
function landing(folder: ShellWord, sources: readonly ShellWord[] | null, contents: (word: ShellWord) => boolean = () => false): { reasons: string[] } | null {
  if (runtimeWord(folder)) return null;
  const into = folder.value.length > 1 ? folder.value.replace(/\/+$/, "") : folder.value;
  const holds = holdsSensitiveFiles(folder.value);
  const reasons: string[] = [];
  const unseen = sources === null || sources.some((word) => !runtimeWord(word) && contents(word));
  if (unseen && holds) reasons.push(`It puts files whose names Glyph cannot see into ${folder.value}, where shell, SSH and credential files live.`);
  for (const source of sources ?? []) {
    if (runtimeWord(source) || contents(source)) continue;
    const name = source.value.replace(/\/+$/, "").split("/").pop() ?? "";
    if (!name || name === "." || name === "..") continue;
    const path = `${into === "/" ? "" : into}/${name}`;
    if (source.pattern) {
      if (holds && writeRiskPattern(path) === "destructive") reasons.push(`It writes files matching ${path}, which could be shell, SSH, credential or system files.`);
    } else if (writeRisk(path) === "destructive") reasons.push(`It writes ${path}, a shell, SSH, credential or system file.`);
  }
  return reasons.length ? { reasons } : null;
}

/** A source copied as its contents: dotfiles/. (and dotfiles/.. ). */
const folderContents = (word: ShellWord) => /(?:^|\/)\.{1,2}\/?$/.test(word.value);

/* ── Shell ──────────────────────────────────────────────────────────────── */

const folderMove: ToolHandler = (input) => {
  const args = input.args.filter((word) => !(!word.dynamic && /^-[LPe@]+$/.test(word.value)));
  const name = input.program;
  if (name === "popd") return { family: "shell", risk: "read-only", operation: "popd", folder: { path: null, moves: true } };
  const target = args[0];
  // cd alone goes home; pushd alone swaps with the previous folder.
  if (!target) return { family: "shell", risk: "read-only", operation: name, folder: { path: name === "cd" || name === "chdir" ? "~" : null, moves: true } };
  const word = target.value === "--" && args[1] ? args[1] : target;
  const known = word.home === true || !word.dynamic;
  const path = !known || word.value === "-" || /^[+-]\d+$/.test(word.value) ? null : word.value;
  return { family: "shell", risk: "read-only", operation: name, folder: { path, moves: true }, resources: path ? [path] : [] };
};

type EnvTarget = (value: string | null) => { targets: TargetDraft[]; selectors: Selector[]; what: string };

const ENV_TARGETS: Readonly<Record<string, EnvTarget>> = {
  KUBECONFIG: (value) => ({ targets: [{ kind: "kubernetes-context", value: null, source: "command", ambiguous: true }], selectors: [{ kind: "kubeconfig", value }], what: "kubeconfig" }),
  HELM_KUBECONTEXT: (value) => ({ targets: [{ kind: "kubernetes-context", value, source: "command" }], selectors: [{ kind: "kubernetes-context", value }], what: "Kubernetes context" }),
  AWS_PROFILE: (value) => ({ targets: [{ kind: "cloud-profile", scope: "aws", value, source: "command" }], selectors: [{ kind: "cloud-profile", scope: "aws", value }], what: "AWS profile" }),
  AWS_DEFAULT_PROFILE: (value) => ENV_TARGETS.AWS_PROFILE(value),
  AWS_REGION: (value) => ({ targets: [], selectors: [{ kind: "cloud-region", scope: "aws", value }], what: "AWS region" }),
  AWS_DEFAULT_REGION: (value) => ENV_TARGETS.AWS_REGION(value),
  AWS_ACCESS_KEY_ID: () => ({ targets: [{ kind: "cloud-profile", scope: "aws", value: null, source: "command" }], selectors: [], what: "AWS credentials" }),
  AWS_SECRET_ACCESS_KEY: () => ENV_TARGETS.AWS_ACCESS_KEY_ID(null),
  AWS_SESSION_TOKEN: () => ENV_TARGETS.AWS_ACCESS_KEY_ID(null),
  CLOUDSDK_CORE_PROJECT: (value) => ({ targets: [{ kind: "cloud-profile", scope: "gcloud", value, source: "command" }], selectors: [{ kind: "cloud-profile", scope: "gcloud", value }], what: "Google Cloud project" }),
  CLOUDSDK_ACTIVE_CONFIG_NAME: (value) => ENV_TARGETS.CLOUDSDK_CORE_PROJECT(value),
  GOOGLE_APPLICATION_CREDENTIALS: () => ({ targets: [{ kind: "cloud-profile", scope: "gcloud", value: null, source: "command" }], selectors: [], what: "Google Cloud credentials" }),
  AZURE_SUBSCRIPTION_ID: (value) => ({ targets: [{ kind: "cloud-profile", scope: "azure", value, source: "command" }], selectors: [{ kind: "cloud-profile", scope: "azure", value }], what: "Azure subscription" }),
  ARM_SUBSCRIPTION_ID: (value) => ENV_TARGETS.AZURE_SUBSCRIPTION_ID(value),
  OCI_CLI_PROFILE: (value) => ({ targets: [{ kind: "cloud-profile", scope: "oci", value, source: "command" }], selectors: [{ kind: "cloud-profile", scope: "oci", value }], what: "Oracle Cloud profile" }),
  OS_CLOUD: (value) => ({ targets: [{ kind: "cloud-profile", scope: "openstack", value, source: "command" }], selectors: [{ kind: "cloud-profile", scope: "openstack", value }], what: "OpenStack cloud" }),
  OS_AUTH_URL: () => ({ targets: [{ kind: "cloud-profile", scope: "openstack", value: null, source: "command" }], selectors: [], what: "OpenStack credentials" }),
  OS_PROJECT_NAME: () => ENV_TARGETS.OS_AUTH_URL(null),
  OS_PROJECT_ID: () => ENV_TARGETS.OS_AUTH_URL(null),
  TF_WORKSPACE: (value) => ({ targets: [{ kind: "terraform-workspace", value, source: "command" }], selectors: [{ kind: "terraform-workspace", value }], what: "Terraform workspace" }),
  DOCKER_CONTEXT: (value) => ({ targets: [value === "default" ? { kind: "other", scope: "docker-context", value, source: "default" } : { kind: "other", scope: "docker-context", value, source: "command" }], selectors: [{ kind: "docker-context", value }], what: "Docker context" }),
  DOCKER_HOST: (value) => ({ targets: [{ kind: "other", scope: "docker-context", value: null, source: "command" }], selectors: [{ kind: "docker-host", value }], what: "Docker host" }),
  CONTAINER_HOST: (value) => ({ targets: [{ kind: "other", scope: "podman-connection", value: null, source: "command" }], selectors: [{ kind: "docker-host", value }], what: "Podman host" }),
  PGHOST: (value) => ({ targets: [{ kind: "other", scope: "database", value, source: "command" }], selectors: [{ kind: "database-host", value }], what: "database host" }),
  MYSQL_HOST: (value) => ENV_TARGETS.PGHOST(value),
  ANSIBLE_INVENTORY: (value) => ({ targets: [{ kind: "other", scope: "ansible-inventory", value, source: "command" }], selectors: [{ kind: "ansible-inventory", value }], what: "Ansible inventory" }),
  VAULT_ADDR: (value) => ({ targets: [{ kind: "other", scope: "vault", value, source: "command" }], selectors: [{ kind: "other", label: "Vault server", value }], what: "Vault server" }),
  PULUMI_STACK: (value) => ({ targets: [{ kind: "other", scope: "pulumi-stack", value, source: "command" }], selectors: [], what: "Pulumi stack" }),
};

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)\+?=/;

/** export, declare and bare NAME=value: the shell changes, and with an
 *  infrastructure variable, so does what later commands act on. A variable
 *  that decides which program runs, or text that arithmetic would run, is
 *  unknown. */
const exportVars: ToolHandler = (input) => {
  const name = input.written ? input.program : "variable assignment";
  const declaring = input.program === "declare" || input.program === "typeset" || input.program === "local" || input.program === "readonly";
  if (declaring && input.args.some((word) => !word.dynamic && /^-[a-zA-Z]*n/.test(word.value))) {
    return unknown(name, "It makes a variable refer to another one by name, so a later assignment can change any variable.", { family: "shell" });
  }
  const words = input.args.filter((word) => !(!word.dynamic && /^[-+][a-zA-Z]+$/.test(word.value)));
  if (!words.length) {
    return input.args.some((word) => /^-[a-zA-Z]*f/.test(word.value))
      ? read(name, { family: "shell" })
      : read(name, { family: "shell", sensitive: "secrets", reasons: ["It prints shell variables, which can contain credentials."] });
  }
  const targets: TargetDraft[] = [];
  const selectors: Selector[] = [];
  const switched: string[] = [];
  let secret = false;
  const code: string[] = [];
  const planted: string[] = [];
  const subscripts: string[] = [];
  for (const word of words) {
    const match = ASSIGNMENT.exec(word.value);
    const variable = match ? match[1] : word.value;
    const value = match ? (word.dynamic ? null : word.value.slice(word.value.indexOf("=") + 1)) : null;
    if (/(?:SECRET|TOKEN|PASSW(?:OR)?D|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL)/i.test(variable)) secret = true;
    if (match && input.program !== "unset" && codeEnvironmentVariable(variable, value)) code.push(variable);
    // A subscript is arithmetic: declare 'a[$(cmd)]=1' and unset 'a[$(cmd)]'
    // run cmd at once; a stored value runs when arithmetic reads it later.
    if (!word.dynamic && /^[A-Za-z_][A-Za-z0-9_]*\[[^\]]*(?:\$\(|`)/.test(word.value)) subscripts.push(variable.replace(/\[[\s\S]*$/, ""));
    else if (!word.dynamic && plantsSubstitution(word.value)) planted.push(variable);
    const mapping = Object.prototype.hasOwnProperty.call(ENV_TARGETS, variable) ? ENV_TARGETS[variable] : undefined;
    if (!mapping) continue;
    const resolved = mapping(input.program === "unset" ? null : value || null);
    targets.push(...resolved.targets);
    selectors.push(...resolved.selectors);
    switched.push(resolved.what);
  }
  if (code.length) return unknown(name, `It sets ${[...new Set(code)].join(", ")}, which changes which program runs, what it loads or where it connects.`, { family: "shell" });
  if (subscripts.length) return unknown(name, `bash evaluates the subscript of ${[...new Set(subscripts)].join(", ")} as arithmetic, which runs the command substitution in it.`, { family: "shell" });
  if (planted.length) return unknown(name, `It stores a command substitution as text in ${[...new Set(planted)].join(", ")}; arithmetic (let, (( )), [[ … -eq … ]]) would run it later.`, { family: "shell" });
  const infrastructure = switched.length > 0;
  return {
    family: "shell", risk: "mutating", operation: name, infrastructure, targets, selectors,
    resources: shown(words.map((word) => ({ ...word, value: ASSIGNMENT.exec(word.value)?.[1] ?? word.value }))),
    impact: infrastructure ? `Changes which ${[...new Set(switched)].join(" and ")} later commands in this shell use.` : "Changes variables in this shell.",
    sensitive: secret ? "secrets" : null,
    reasons: secret ? ["It puts a credential into the shell environment."] : [],
  };
};

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh", "ash", "mksh", "yash", "busybox"]);

const shell: ToolHandler = (input) => {
  const name = input.program;
  let args = input.args;
  if (name === "busybox") {
    if (lit(args[0]) !== "sh" && lit(args[0]) !== "ash") {
      const nested = args.slice(0);
      if (!nested.length) return read("busybox", { family: "shell" });
      input.nestedWords(nested);
      return read("busybox", { family: "shell" });
    }
    args = args.slice(1);
  }
  let script: ShellWord | null = null;
  let readsCommand = false;
  let index = 0;
  let noExec = false;
  for (; index < args.length; index++) {
    const word = args[index];
    const value = word.value;
    if (word.dynamic) return unknown(name, `${name} is given an argument expanded when it runs.`, { family: "shell" });
    if (value === "--" || value === "-") { index++; break; }
    if (/^[-+]o$/.test(value) || /^[-+]O$/.test(value)) { index++; continue; }
    if (/^--(?:login|norc|noprofile|posix|noediting|restricted|verbose|rcfile|init-file|debugger|dump-strings|dump-po-strings|pretty-print|protected|no-rcs|no-globalrcs)$/.test(value)) {
      if (value === "--rcfile" || value === "--init-file") index++;
      continue;
    }
    if (/^[-+][a-zA-Z]+$/.test(value)) {
      if (value.startsWith("-") && value.includes("c")) readsCommand = true;
      if (value.startsWith("-") && value.includes("n")) noExec = true;
      // -o and -O take an option name (bash -euo pipefail).
      if (/[oO]$/.test(value)) index++;
      continue;
    }
    break;
  }
  if (readsCommand) {
    script = args[index] ?? null;
    if (!script) return unknown(name, `${name} -c without a command.`, { family: "shell" });
    if (script.dynamic) return unknown(name, `The command ${name} runs is built when it runs.`, { family: "shell" });
    if (noExec) return read(`${name} -n`, { family: "shell" });
    input.nestedText(script.value);
    return read(`${name} -c`, { family: "shell" });
  }
  const file = args[index];
  if (file) return unknown(`${name} ${file.value}`, `It runs the script ${file.value}, which Glyph cannot read.`, { family: "interpreter" });
  if (input.stdin.script !== null) {
    input.nestedText(input.stdin.script);
    return read(name, { family: "shell", reasons: [] });
  }
  if (input.stdin.piped) return unknown(name, `${name} runs commands from its input, which Glyph cannot see.`, { family: "shell" });
  return unknown(name, `It opens a new shell; Glyph cannot see what runs in it.`, { family: "shell" });
};

const evalCommand: ToolHandler = (input) => {
  if (!input.args.length) return read("eval", { family: "shell" });
  if (input.args.some((word) => word.dynamic)) return unknown("eval", "eval runs text built when the command runs.", { family: "shell" });
  input.nestedText(values(input.args).join(" "));
  return read("eval", { family: "shell" });
};

const XARGS = flags({
  values: ["-n", "-L", "-l", "-P", "-I", "-d", "-E", "-e", "-s", "-a", "--max-args", "--max-lines", "--max-procs", "--replace", "--delimiter", "--eof", "--max-chars", "--arg-file", "--process-slot-var"],
  booleans: ["-0", "--null", "-r", "--no-run-if-empty", "-t", "--verbose", "-p", "--interactive", "-x", "--exit", "-o", "--open-tty"],
});

/** A word Glyph cannot know, which xargs or find gives the command it runs:
 *  any text, an option too. Unquoted, it may also be several words. */
const someWords: ShellWord = { value: "", dynamic: true, splittable: true, quoted: false };
const someWord: ShellWord = { value: "", dynamic: true, splittable: false, quoted: true };

/** The files a find finds under start, as a pattern word: compared with
 *  what it could name, and never an option, since every path find prints
 *  starts with its start folder. `text` is the word {} stands in. */
function foundWord(start: string, text = "{}"): ShellWord {
  const folder = start === "/" ? "" : start.replace(/\/+$/, "");
  return { value: text.split("{}").join(`${folder}/**`), dynamic: true, splittable: false, quoted: false, pattern: true };
}

/** find's start folders, when each is known and none could be an option;
 *  null when one is built when the command runs. GNU find starts at "."
 *  when none is given. */
function findStarts(args: readonly ShellWord[]): string[] | null {
  const starts: string[] = [];
  let index = 0;
  for (; index < args.length; index++) {
    const word = args[index];
    if (word.dynamic) break;
    if (/^-(?:[HLPEXdsx]+|O\d)$/.test(word.value)) continue;
    if (word.value === "-D") { index++; continue; }
    // BSD find -f names a start that may begin with "-".
    if (word.value === "-f") {
      const start = args[++index];
      if (!start || runtimeWord(start) || start.pattern) return null;
      starts.push(start.value.startsWith("-") ? `./${start.value}` : start.value);
      continue;
    }
    break;
  }
  for (; index < args.length; index++) {
    const word = args[index];
    if (!word.dynamic && (word.value.startsWith("-") || ["(", "!", ")", ","].includes(word.value))) break;
    if (runtimeWord(word) || optionPattern(word)) return null;
    starts.push(word.value);
  }
  return starts.length ? starts : ["."];
}

/** The start folders of a find that prints only the paths it finds, one to
 *  a line (or NUL-separated, read with -0); null for one that prints
 *  anything else (-exec, -printf, -ls), or that Glyph cannot read. */
function plainFind(producer: readonly ShellWord[] | undefined, nul: boolean): string[] | null {
  if (!producer?.length || producer[0].dynamic || producer[0].value !== "find") return null;
  const args = producer.slice(1);
  if (args.some((word) => runtimeWord(word) || (!word.dynamic && /^-(?:exec|execdir|ok|okdir|printf|fprintf|fprint|fprint0|ls|fls)$/.test(word.value)))) return null;
  if (!nul && args.some((word) => !word.dynamic && word.value === "-print0")) return null;
  return findStarts(args);
}

/** The words of a command in which `placeholder` stands for a name: the name
 *  word itself, or a word Glyph cannot know around it. */
function placed(words: readonly ShellWord[], placeholder: string, name: (text: string) => ShellWord): ShellWord[] {
  return words.map((word) => word.dynamic || !word.value.includes(placeholder) ? word : name(word.value));
}

const xargs: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, XARGS, { commandAfter: 0 });
  if (parsed.unknown.length) return unknown("xargs", `xargs option ${parsed.unknown[0].name} is not one Glyph knows.`, { family: "shell" });
  if (parsed.dynamic.length) return unknown("xargs", "xargs is given arguments expanded when it runs.", { family: "shell" });
  if (!parsed.rest.length) return read("xargs", { family: "shell" });
  // The words it adds come from its input: paths a plain find prints, or
  // text Glyph cannot see, which could be options or credential files.
  const replace = option(parsed, "-I", "--replace");
  if (replace === null || replace === "") return unknown("xargs", "xargs replaces text Glyph cannot read.", { family: "shell" });
  const fromFile = hasOption(parsed, "-a", "--arg-file");
  const starts = fromFile ? null : plainFind(input.stdin.producer, hasOption(parsed, "-0", "--null"));
  const alternatives = starts
    ? starts.map((start) => (text: string) => foundWord(start, replace === undefined ? "{}" : text.split(replace).join("{}")))
    : [(text: string) => replace === undefined ? someWords : { ...someWord, value: text }];
  for (const name of alternatives) {
    input.nestedWords(replace === undefined ? [...parsed.rest, name("{}")] : placed(parsed.rest, replace, name));
  }
  return read("xargs", { family: "shell", reasons: [], resources: ["arguments read from its input"] });
};

const WATCH = flags({ values: ["-n", "--interval", "-q", "--equexit"], booleans: ["-d", "--differences", "-t", "--no-title", "-g", "--chgexit", "-e", "--errexit", "-b", "--beep", "-c", "--color", "-x", "--exec", "-p", "--precise", "-w", "--no-wrap", "-r", "--no-rerun"] });

const watch: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, WATCH, { commandAfter: 0 });
  if (parsed.unknown.length || !parsed.rest.length) return unknown("watch", "watch has options or a command Glyph cannot read.", { family: "shell" });
  if (hasOption(parsed, "-x", "--exec")) input.nestedWords(parsed.rest);
  else if (parsed.rest.some((word) => word.dynamic)) return unknown("watch", "watch runs text built when the command runs.", { family: "shell" });
  else input.nestedText(values(parsed.rest).join(" "));
  return read("watch", { family: "shell" });
};

const FIND_ACTIONS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);

const find: ToolHandler = (input) => {
  const args = input.args;
  let risk: CommandRisk = "read-only";
  const reasons: string[] = [];
  const outputs: ShellWord[] = [];
  for (let index = 0; index < args.length; index++) {
    const value = args[index].value;
    if (value === "-delete") { risk = worse(risk, "destructive"); reasons.push("find -delete removes every file it matches."); continue; }
    if (FIND_ACTIONS.has(value)) {
      const end = args.findIndex((word, at) => at > index && (word.value === ";" || word.value === "+"));
      const nested = args.slice(index + 1, end < 0 ? args.length : end);
      if (end < 0 || !nested.length) { risk = worse(risk, "unknown"); reasons.push(`find ${value} has a command Glyph cannot read.`); break; }
      // {} becomes each path found, under one of the start folders.
      const starts = findStarts(args);
      const names = starts ? starts.map((start) => (text: string) => foundWord(start, text)) : [(text: string) => ({ ...someWord, value: text })];
      for (const name of names) input.nestedWords(placed(nested, "{}", name));
      index = end;
      continue;
    }
    // -fprint FILE, -fls FILE and -fprintf FILE FORMAT write FILE.
    if (/^-f(?:print0?|printf|ls)$/.test(value)) {
      if (args[index + 1]) outputs.push(args[index + 1]);
      index += value === "-fprintf" ? 2 : 1;
    }
  }
  const base = { family: "linux" as const, operation: "find", resources: shown(args.filter((word) => !word.value.startsWith("-")).slice(0, 1)) };
  if (!outputs.length) return { ...base, risk, reasons, writes: false };
  const written = writerVerdict("find", outputs);
  return { ...base, risk: worse(risk, written.risk), reasons: [...reasons, ...(written.reasons ?? [])], writes: true };
};

const fd: ToolHandler = (input) => {
  const index = input.args.findIndex((word) => ["-x", "--exec", "-X", "--exec-batch"].includes(word.value) || /^-[a-zA-Z]+[xX]$/.test(word.value));
  if (index < 0) return read(input.program);
  const nested = input.args.slice(index + 1);
  const end = nested.findIndex((word) => word.value === ";");
  const command = end < 0 ? nested : nested.slice(0, end);
  if (!command.length) return unknown(input.program, "fd --exec has no command Glyph can read.");
  // fd gives each path it finds, as {} or a form of it, or after the
  // command; a path such as -rf can look like an option.
  const marks = /\{(?:\/?\.?|\/\/)?\}/;
  const name = (text: string): ShellWord => ({ ...someWord, value: text });
  input.nestedWords(command.some((word) => !word.dynamic && marks.test(word.value))
    ? command.map((word) => word.dynamic || !marks.test(word.value) ? word : name(word.value))
    : [...command, someWord]);
  return read(input.program);
};

/* ── Text tools ─────────────────────────────────────────────────────────── */

/** What a sed script does besides printing: the files its w and W
 *  commands and s///w flags write, and whether it runs commands (GNU e, or
 *  the e flag of s). Null when Glyph cannot read the script. */
function sedProgram(script: string): { writes: string[]; runs: boolean } | null {
  const writes: string[] = [];
  let runs = false;
  let i = 0;
  const n = script.length;
  const restOfLine = (): string => {
    const end = script.indexOf("\n", i);
    const text = script.slice(i, end < 0 ? n : end);
    i = end < 0 ? n : end + 1;
    return text;
  };
  const until = (stops: string) => { while (i < n && !stops.includes(script[i])) i++; };
  // A regular expression or replacement ending at an unescaped delimiter.
  const delimited = (delimiter: string, brackets: boolean): boolean => {
    while (i < n) {
      const c = script[i];
      if (c === "\\") { i += 2; continue; }
      if (c === "\n") return false;
      if (c === delimiter) { i++; return true; }
      if (brackets && c === "[") {
        let j = i + 1;
        if (script[j] === "^") j++;
        if (script[j] === "]") j++;
        while (j < n && script[j] !== "]" && script[j] !== "\n") j++;
        if (script[j] !== "]") return false;
        i = j + 1;
        continue;
      }
      i++;
    }
    return false;
  };
  const address = (): boolean => {
    const c = script[i];
    if (c !== undefined && c >= "0" && c <= "9") {
      while (/\d/.test(script[i] ?? "")) i++;
      if (script[i] === "~") { i++; while (/\d/.test(script[i] ?? "")) i++; }
      return true;
    }
    if (c === "$") { i++; return true; }
    if (c === "/" || c === "\\") {
      const delimiter = c === "/" ? "/" : script[i + 1];
      if (delimiter === undefined || delimiter === "\n") return false;
      i += c === "/" ? 1 : 2;
      if (!delimited(delimiter, true)) return false;
      while (/[IM]/.test(script[i] ?? "")) i++;
    }
    return true;
  };
  while (i < n) {
    const c = script[i];
    if (/[\s;{}!]/.test(c)) { i++; continue; }
    if (c === "#") { restOfLine(); continue; }
    const start = i;
    if (!address()) return null;
    if (i !== start) {
      while (script[i] === " " || script[i] === "\t") i++;
      if (script[i] === ",") {
        i++;
        while (script[i] === " " || script[i] === "\t") i++;
        if (script[i] === "+" || script[i] === "~") { i++; while (/\d/.test(script[i] ?? "")) i++; } else if (!address()) return null;
      }
      continue;
    }
    i++;
    switch (c) {
      case "s": {
        const delimiter = script[i];
        if (delimiter === undefined || delimiter === "\n" || delimiter === "\\") return null;
        i++;
        if (!delimited(delimiter, true) || !delimited(delimiter, false)) return null;
        while (/[gpiImMe0-9]/.test(script[i] ?? "")) { if (script[i] === "e") runs = true; i++; }
        if (script[i] === "w") { i++; const file = restOfLine().trim(); if (!file) return null; writes.push(file); }
        break;
      }
      case "y": {
        const delimiter = script[i];
        if (delimiter === undefined || delimiter === "\n" || delimiter === "\\") return null;
        i++;
        if (!delimited(delimiter, false) || !delimited(delimiter, false)) return null;
        break;
      }
      case "w": case "W": { const file = restOfLine().trim(); if (!file) return null; writes.push(file); break; }
      case "r": case "R": restOfLine(); break;
      case "e": runs = true; restOfLine(); break;
      case "a": case "i": case "c": { let line: string; do line = restOfLine(); while (line.endsWith("\\") && i < n); break; }
      case "b": case "t": case "T": case ":": case "v": until(";\n"); break;
      case "q": case "Q": case "l": case "L": while (/[ \t\d]/.test(script[i] ?? "")) i++; break;
      default:
        if (!"pPdDnNgGhHx=zF".includes(c)) return null;
    }
  }
  return { writes, runs };
}

const sed: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-e", "--expression", "-f", "--file", "-l", "--line-length"], booleans: ["-n", "--quiet", "--silent", "-E", "-r", "--regexp-extended", "-s", "--separate", "-u", "--unbuffered", "-z", "--null-data", "--posix", "--debug", "--sandbox", "--in-place", "--follow-symlinks"] }));
  const inPlace = [...parsed.options.keys()].some((name) => name === "--in-place" || /^-[a-zA-Z]*i/.test(name)) || optionValues(parsed, "-i").length > 0;
  // BSD sed: -i '' takes an empty backup suffix as its own word.
  if (inPlace && parsed.positionals[0]?.value === "" && parsed.positionals[0].quoted) parsed.positionals.shift();
  const scripts = [...optionValues(parsed, "-e", "--expression"), ...(parsed.options.has("-e") || parsed.options.has("--expression") ? [] : [lit(parsed.positionals[0])])];
  if (hasOption(parsed, "-f", "--file")) return unknown("sed -f", "It runs a sed script from a file Glyph cannot read.");
  if (scripts.some((script) => script === null)) return unknown("sed", "The sed script is built when the command runs.");
  const files = parsed.positionals.slice(parsed.options.has("-e") || parsed.options.has("--expression") ? 0 : 1);
  // --sandbox (GNU) refuses e, w and r.
  const programs = hasOption(parsed, "--sandbox") ? [] : (scripts as string[]).map(sedProgram);
  if (programs.some((program) => program === null)) return unknown("sed", "Glyph could not read the sed script, so it cannot tell whether it writes files or runs commands.");
  if (programs.some((program) => program!.runs)) return unknown("sed", "The sed script runs shell commands (the e command or flag).");
  const written: ShellWord[] = programs.flatMap((program) => program!.writes)
    .filter((file) => !/^\/dev\/(?:stdout|stderr)$/.test(file))
    .map((file) => ({ value: file, dynamic: false, splittable: false, quoted: true }));
  if (inPlace || written.length) {
    const verdict = writerVerdict(inPlace ? "sed -i" : "sed", [...(inPlace ? files : []), ...written], "mutating", { impact: inPlace ? "Edits files in place." : "Writes the lines it selects to a file." });
    return written.length ? { ...verdict, paths: written.map((word) => word.value) } : verdict;
  }
  return readerVerdict("sed", files);
};

/** An awk program with its string literals taken out, and those strings:
 *  a `|` or `>` inside "…" is text, not a pipe or a file. */
function awkText(text: string): { code: string; strings: string[] } {
  const strings: string[] = [];
  const code = text.replace(/"((?:[^"\\\n]|\\.)*)"/g, (_, body: string) => {
    strings.push(body.replace(/\\(.)/g, "$1"));
    return `\u0000${strings.length - 1}\u0000`;
  });
  return { code, strings };
}

const awk: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-F", "-v", "-f", "--file", "-i", "--include", "-E", "--exec", "-e", "--source", "-l", "--load", "--field-separator", "--assign"], booleans: ["-b", "-c", "-O", "-P", "--posix", "-S", "--sandbox"] }));
  if (hasOption(parsed, "-f", "--file", "-E", "--exec")) return unknown(input.program, `It runs an ${input.program} program from a file Glyph cannot read.`);
  if (hasOption(parsed, "-l", "--load") || optionValues(parsed, "-i", "--include").some((value) => value !== "inplace")) {
    return unknown(input.program, `It loads ${input.program} code or an extension from a file Glyph cannot read.`);
  }
  const sources = optionValues(parsed, "-e", "--source");
  const programs = sources.length ? sources : [lit(parsed.positionals[0])];
  if (!programs.length || programs.some((value) => value === null)) return unknown(input.program, `The ${input.program} program is built when the command runs.`);
  const files = parsed.positionals.slice(sources.length ? 0 : 1);
  const inPlace = optionValues(parsed, "-i", "--include").some((value) => value === "inplace");
  // Only gawk has a sandbox; the BSD awk on macOS warns about an option it
  // does not know and runs the program anyway.
  const sandbox = input.program === "gawk" && hasOption(parsed, "--sandbox", "-S");
  const targets: ShellWord[] = [];
  for (const text of programs as string[]) {
    const { code, strings } = awkText(text);
    // system(), a pipe to or from a command (print | "sh", "cmd" | getline,
    // |&) and @load run other programs; || is only a logical or.
    if (!sandbox && (/\bsystem\s*\(/.test(code) || /(?:^|[^|])\|(?!\|)/.test(code) || /@load\b/.test(code))) {
      return unknown(input.program, `The ${input.program} program runs shell commands.`);
    }
    // print > "file" and printf >> file write the file.
    for (const match of code.matchAll(/\bprintf?\b[^;{}]*?>{1,2}\s*(?:\u0000(\d+)\u0000|([A-Za-z_][\w]*|\$\w+|\())/g)) {
      targets.push(match[1] !== undefined ? { value: strings[Number(match[1])], dynamic: false, splittable: false, quoted: true } : { value: "", dynamic: true, splittable: false, quoted: false });
    }
  }
  if (inPlace) return writerVerdict(`${input.program} -i inplace`, files);
  const written = targets.filter((word) => word.dynamic || !/^\/dev\/(?:null|stdout|stderr|fd\/[0-2])$/.test(word.value));
  if (written.length && !sandbox) {
    const verdict = writerVerdict(input.program, written);
    return { ...verdict, paths: written.map((word) => word.dynamic ? null : word.value), reasons: [`The ${input.program} program writes to a file.`, ...(verdict.reasons ?? [])] };
  }
  return readerVerdict(input.program, files);
};

const jq: ToolHandler = (input) => {
  const inPlace = input.args.some((word) => word.value === "-i" || word.value === "--inplace" || /^-[a-zA-Z]*i[a-zA-Z]*$/.test(word.value) && input.program === "yq");
  if (inPlace) return writerVerdict(`${input.program} -i`, nonOptions(input.args).slice(1));
  const program = nonOptions(input.args)[0];
  if (program && !program.dynamic && /\$ENV|\benv\b/.test(program.value)) {
    return read(input.program, { sensitive: "secrets", reasons: ["It reads environment variables, which can contain credentials."] });
  }
  return readerVerdict(input.program, nonOptions(input.args).slice(1));
};

const sort: ToolHandler = (input) => {
  // GNU sort runs PROG to compress its temporary files, which -S 1b forces.
  if (input.args.some((word) => !word.dynamic && longOptionName(word.value, ["--compress-program"]) !== undefined)) {
    return unknown("sort", "sort --compress-program runs another program.");
  }
  const parsed = parseArgs(input.args, flags({ values: ["-o", "--output", "-k", "--key", "-t", "--field-separator", "-S", "--buffer-size", "-T", "--temporary-directory", "--parallel", "--batch-size", "--files0-from"], booleans: [] }));
  const outputs = optionWords(input.args, ["-o"], ["--output"]);
  // --files0-from=F sorts, and so prints, the files named in F.
  const list = optionWords(input.args, [], ["--files0-from"])[0];
  const listed: Partial<ToolVerdict> = list === undefined ? {} : {
    sensitive: "secrets",
    reasons: [`sort prints the files named in ${runtimeWord(list) ? "a file chosen when the command runs" : list.value === "-" ? "its input" : list.value}, which Glyph cannot see; they could hold credentials.`],
  };
  if (outputs.length) return withCarried(withCarried(writerVerdict("sort -o", outputs), carried("sorts", parsed.positionals)), listed);
  return withCarried(readerVerdict("sort", parsed.positionals), listed);
};

/** GNU date -f FILE reads a date from each line of FILE and prints a line it
 *  cannot read in its error, so the text of FILE shows. */
function dateFiles(input: ToolInput, verdict: ToolVerdict): ToolVerdict {
  const files = optionWords(input.args, ["-f"], ["--file"]).filter((word) => word.dynamic || word.value !== "-");
  const content = readerVerdict("cat", files);
  if (!content.sensitive) return verdict;
  const named = files.find((word) => !runtimeWord(word) && (word.pattern ? sensitiveReadPattern(word.value) || dataReadPattern(word.value) : sensitiveReadPath(word.value) || dataReadPath(word.value)));
  return { ...verdict, sensitive: content.sensitive, reasons: [
    ...(named ? [`date -f prints each line of the file it cannot read as a date, so it shows what is in ${named.value}.`] : []), ...(content.reasons ?? []), ...(verdict.reasons ?? []),
  ] };
}

const tee: ToolHandler = (input) => writerVerdict("tee", nonOptions(input.args), "mutating", { impact: "Writes its input to files." });

const READ_ONLY = new Set([
  "ls", "dir", "vdir", "cat", "head", "tail", "grep", "egrep", "fgrep",
  "stat", "file", "wc", "du", "df", "pwd", "true", "false", ":", "date", "cal", "whoami",
  "id", "groups", "uname", "uptime", "which", "whereis", "type", "whence", "where", "ps", "pgrep", "top", "htop", "btop",
  "free", "vm_stat", "lsof", "netstat", "ss", "ping", "ping6", "traceroute", "traceroute6", "tracepath", "mtr", "dig", "nslookup",
  "host", "whois", "uniq", "cut", "tr", "column", "paste", "join", "comm", "diff", "cmp", "od", "hexdump", "strings",
  "base32", "md5", "md5sum", "shasum", "sha1sum", "sha224sum", "sha256sum", "sha384sum", "sha512sum", "b2sum", "cksum",
  "basename", "dirname", "realpath", "readlink", "nproc", "lscpu", "lsblk", "lsusb", "lspci", "sw_vers", "system_profiler",
  "getconf", "locale", "tty", "help", "tldr", "apropos", "whatis", "sleep", "seq", "yes",
  "expr", "bc", "fold", "fmt", "nl", "rev", "tac", "zcat", "zgrep", "bzcat", "xzcat", "zstdcat",
  "lsattr", "getfacl", "otool", "nm", "objdump", "readelf", "last", "lastlog", "w", "who", "users", "iostat", "vmstat",
  "sar", "mpstat", "nvidia-smi", "jobs", "shift", "return", "break", "continue", "wait", "times",
  "dirs", "clear", "tput", "mdfind", "mdls", "afplay", "pstree", "locate", "numfmt", "factor", "look",
  "units", "hostid", "machine", "logname", "pinky", "fuser", "pidof", "pmap", "tload", "slabtop", "glances", "duf",
  "dust", "ncdu", "exa", "eza", "lsd", "difft", "colordiff",
]);

/** Readers with options that run another program, or that write a file. */
type ReaderRule = {
  /** Options that make it run another program or a command. */
  runs?: readonly string[];
  /** Options whose value is a file it writes. */
  output?: { short?: readonly string[]; long?: readonly string[] };
  /** The operand at this position (from 0) is a file it writes. */
  outputOperand?: number;
  /** Options that take a value, so the value is not an operand. */
  values?: readonly string[];
  /** `+cmd` arguments are pager commands, which can start a shell. */
  plusCommands?: boolean;
};

const PAGER_RULE: ReaderRule = { runs: ["-k", "--lesskey-file", "--lesskey-src", "--lesskey-content"], plusCommands: true, output: { short: ["-o", "-O"], long: ["--log-file", "--LOG-FILE"] } };

const READER_RULES: Readonly<Record<string, ReaderRule>> = {
  rg: { runs: ["--pre"] },
  fzf: { runs: ["--preview", "--bind", "--listen", "--listen-unsafe", "--with-shell"], output: { long: ["--history"] } },
  bat: { runs: ["--pager"] }, batcat: { runs: ["--pager"] },
  ack: { runs: ["--pager", "--output", "--ackrc"] },
  ag: { runs: ["--pager"] },
  delta: { runs: ["--pager"] },
  man: { runs: ["-P", "--pager", "-H", "--html", "-C", "--config-file"] },
  less: PAGER_RULE, more: PAGER_RULE, most: PAGER_RULE, zless: PAGER_RULE, zmore: PAGER_RULE,
  xxd: { outputOperand: 1, values: ["-c", "-cols", "-g", "-groupsize", "-l", "-len", "-s", "-seek", "-o", "-offset", "-n", "-name"] },
  tree: { output: { short: ["-o"] } },
  base64: { output: { short: ["-o"], long: ["--output"] } },
  shuf: { output: { short: ["-o"], long: ["--output"] } },
  info: { output: { short: ["-o"], long: ["--output"] } },
  iconv: { output: { short: ["-o"], long: ["--output"] } },
  say: { output: { short: ["-o"], long: ["--output-file"] } },
  highlight: { output: { short: ["-o"], long: ["--output"] } },
  pygmentize: { runs: ["-x"], output: { short: ["-o"] } },
  // Exports, logs and saved samples.
  ncdu: { output: { short: ["-o", "-O"] } },
  sar: { output: { short: ["-o"] } },
  "nvidia-smi": { output: { short: ["-f"], long: ["--filename"] } },
  units: { output: { short: ["-L"], long: ["--log"] } },
};

/** `+F`, `+G`, a line number or a search: pager commands that run nothing. */
const SAFE_PAGER_COMMAND = /^\+(?:[FGg]|\d+[gGpP%]?|[/?][^!|]*)$/;

const ruledReader: ToolHandler = (input) => {
  const name = input.program;
  const rule = READER_RULES[name];
  for (const word of input.args) {
    if (word.dynamic) continue;
    const value = word.value;
    const runs = rule.runs?.find((option) => value === option || value.startsWith(`${option}=`) || (option.startsWith("--") && longOptionName(value, [option]) !== undefined) || (/^-[A-Za-z]$/.test(option) && value.startsWith(option) && !value.startsWith("--")));
    if (runs) return unknown(name, `${name} ${runs} runs another program or command.`);
    if (rule.plusCommands && value.startsWith("+") && !SAFE_PAGER_COMMAND.test(value)) return unknown(name, `${name} runs the pager command ${value}, which can start a shell.`);
  }
  const outputs = rule.output ? optionWords(input.args, rule.output.short ?? [], rule.output.long ?? []) : [];
  if (rule.outputOperand !== undefined) {
    const operands: ShellWord[] = [];
    for (let index = 0; index < input.args.length; index++) {
      const word = input.args[index];
      if (!word.dynamic && word.value.startsWith("-") && word.value !== "-") { if (rule.values?.includes(word.value)) index++; continue; }
      operands.push(word);
    }
    if (operands.length > rule.outputOperand) outputs.push(operands[rule.outputOperand]);
  }
  if (outputs.length) return writerVerdict(name, outputs, "mutating", { impact: "Writes its output to a file." });
  return readerVerdict(name, input.args);
};

/** let, test, [ and [[ evaluate their arguments; read and getopts set
 *  variables. Arithmetic runs `$(…)` found in the text it evaluates. */
const evaluator: ToolHandler = (input) => {
  const name = input.program;
  if (input.args.some((word) => plantsSubstitution(word.value))) {
    return unknown(name, `${name} is given text containing a command substitution, which arithmetic evaluation runs.`, { family: "shell" });
  }
  // read x <<< 'a[$(cmd)]' stores text that later arithmetic runs.
  if (name === "read" && input.stdin.script !== null && plantsSubstitution(input.stdin.script)) {
    return unknown(name, "read stores text containing a command substitution; arithmetic (let, (( )), [[ … -eq … ]]) would run it later.", { family: "shell" });
  }
  if ((name === "read" || name === "getopts") && input.args.some((word) => !word.dynamic && codeEnvironmentVariable(word.value))) {
    return unknown(name, `${name} sets a variable that changes which program runs, what it loads or where it connects.`, { family: "shell" });
  }
  // bash 4.2 and later evaluate the subscript in `-v name[…]` as arithmetic.
  const named = input.args.findIndex((word, index) => !word.dynamic && (word.value === "-v" || word.value === "-R") && input.args[index + 1] !== undefined && runtimeWord(input.args[index + 1]));
  if (named >= 0) return unknown(name, `${name} ${input.args[named].value} is given a name built when the command runs; bash evaluates a subscript in it as arithmetic, which can run commands.`, { family: "shell" });
  return read(name, { family: "shell" });
};

const ls: ToolHandler = (input) => readerVerdict(input.program, input.args);

/** GNU wc and du read the names to count from --files0-from=FILE, and print
 *  a name they cannot open in an error, so the text of FILE shows. A word
 *  built when the command runs could be that option, unless a "--" before it
 *  ends the options. */
const namesFrom: ToolHandler = (input) => {
  const name = input.program;
  for (let index = 0; index < input.args.length; index++) {
    const word = input.args[index];
    if (!word.dynamic && word.value === "--") break;
    if (runtimeWord(word)) {
      return read(name, { resources: shown(nonOptions(input.args)), sensitive: "secrets",
        reasons: [`${name} is given an argument built when the command runs, which could be --files0-from=FILE; GNU ${name} then prints the text of FILE in its errors. Putting -- before it avoids that.`] });
    }
    if (word.dynamic || longOptionName(word.value, ["--files0-from"]) === undefined) continue;
    const equals = word.value.indexOf("=");
    const source: ShellWord | undefined = equals >= 0
      ? { ...word, value: word.value.slice(equals + 1) }
      : input.args[index + 1];
    if (!source || (!source.dynamic && source.value === "-")) continue;
    const verdict = readerVerdict("cat", [source]);
    if (verdict.sensitive) return { ...verdict, operation: name, reasons: [`${name} --files0-from prints the text of the file it reads names from in its errors.`, ...(verdict.reasons ?? [])] };
  }
  return readerVerdict(name, input.args);
};

/* ── System ─────────────────────────────────────────────────────────────── */

const rmLike: ToolHandler = (input) => {
  const paths = nonOptions(input.args);
  const recursive = input.args.some((word) => /^-[a-zA-Z]*[rR]/.test(word.value) || word.value === "--recursive");
  return { family: "linux", risk: "destructive", operation: input.program, resources: shown(paths), writes: true,
    impact: recursive ? "Deletes files and folders, including everything inside them. Deleted files are not kept anywhere." : "Deletes files. Deleted files are not kept anywhere.",
    reasons: [`${input.program} deletes files permanently.`] };
};

const DESTRUCTIVE_PROGRAMS: Readonly<Record<string, string>> = {
  rmdir: "rmdir removes folders.", unlink: "unlink deletes a file.", shred: "shred overwrites and deletes files.",
  srm: "srm overwrites and deletes files.", wipe: "wipe overwrites and deletes files.", truncate: "truncate cuts files short.",
  wipefs: "wipefs erases file system signatures.", fdisk: "fdisk changes disk partitions.", sfdisk: "sfdisk changes disk partitions.",
  cfdisk: "cfdisk changes disk partitions.", gdisk: "gdisk changes disk partitions.", sgdisk: "sgdisk changes disk partitions.",
  parted: "parted changes disk partitions.", mkswap: "mkswap formats a device.", userdel: "userdel deletes a user account.",
  deluser: "deluser deletes a user account.", groupdel: "groupdel deletes a group.", delgroup: "delgroup deletes a group.",
  reboot: "It restarts the machine.", poweroff: "It powers off the machine.", halt: "It stops the machine.", shutdown: "It shuts down or restarts the machine.",
};

const destructiveProgram: ToolHandler = (input) => {
  if (input.program === "shutdown" && input.args.some((word) => word.value === "-c")) return change("shutdown -c");
  return destroy(input.program, DESTRUCTIVE_PROGRAMS[input.program] ?? `${input.program} is destructive.`, { resources: shown(nonOptions(input.args)) });
};

const dd: ToolHandler = (input) => {
  const output = input.args.find((word) => word.value.startsWith("of="));
  if (!output) return read("dd", { reasons: [] });
  return destroy("dd", `dd overwrites ${output.dynamic ? "a target chosen when the command runs" : output.value.slice(3)} block by block.`, { writes: true });
};

const copyMove: ToolHandler = (input) => {
  const paths = nonOptions(input.args).filter((word) => !/^-/.test(word.value));
  // -t DIR, -tDIR, --target-directory DIR, --target-directory=DIR and any
  // start of the long name GNU accepts (--target=DIR).
  const targetDirectory = optionWords(input.args, ["-t"], ["--target-directory"])[0];
  const destination = targetDirectory ?? paths[paths.length - 1];
  // A file chosen when the command runs could be a credential file, which a
  // later read of the copy or link would show, or one that something needs.
  const sources = paths.filter((word) => word !== destination);
  if (sources.some(runtimeWord)) {
    const what = input.program === "mv" ? "moves a file chosen when the command runs, which could be a shell, SSH, credential or system file"
      : input.program === "ln" ? "links to a file chosen when the command runs, which could hold credentials; reading the link would show them"
      : "copies a file chosen when the command runs, which could hold credentials; reading the copy would show them";
    return unknown(input.program, `It ${what}.`, { resources: shown(paths), writes: true });
  }
  const carry = carried(input.program === "mv" ? "moves" : input.program === "ln" ? "links to" : "copies", sources);
  const verdict = writerVerdict(input.program, destination ? [destination] : [], "mutating");
  // The destination may be a folder: then each source lands inside it.
  const lands = destination ? landing(destination, sources, folderContents) : null;
  const judged = lands ? { ...verdict, risk: "destructive" as const, reasons: [...new Set([...verdict.reasons ?? [], ...lands.reasons])] } : verdict;
  return withCarried({ ...judged, resources: shown(paths), impact: input.program === "mv" ? "Moves or renames files, replacing any file already at the destination." : "Copies files, replacing any file already at the destination." }, carry);
};

const permission: ToolHandler = (input) => {
  const paths = nonOptions(input.args).slice(input.program === "chmod" || input.program === "chown" || input.program === "chgrp" ? 1 : 0);
  return writerVerdict(input.program, paths, "mutating", { impact: "Changes who can read, write or run files." });
};

const maker: ToolHandler = (input) => writerVerdict(input.program, nonOptions(input.args));

/** GNU tar and bsdtar options that run another program, and those that
 *  delete files. GNU tar takes any unambiguous start of a long option. */
const TAR_RUNS = ["--use-compress-program", "--to-command", "--checkpoint-action", "--rsh-command", "--rmt-command", "--info-script", "--new-volume-script"];
const TAR_DELETES = ["--delete", "--remove-files", "--recursive-unlink"];
/** Options whose names start the same way but run nothing. */
const TAR_EXACT = new Set(["--checkpoint", "--to-stdout", "--totals", "--recursion"]);

function longOption(value: string, names: readonly string[], exact: ReadonlySet<string> = new Set()): string | null {
  const name = value.split("=", 1)[0];
  if (!name.startsWith("--") || name.length < 5 || exact.has(name)) return null;
  return names.find((option) => option.startsWith(name)) ?? null;
}

const tar: ToolHandler = (input) => {
  const first = input.args[0]?.value ?? "";
  const mode = first.startsWith("-") ? first : `-${first}`;
  const long = values(input.args);
  // Every option is read before the mode decides anything: a listing that
  // pipes the archive through another program runs that program.
  for (const value of long) {
    const runs = longOption(value, TAR_RUNS, TAR_EXACT);
    if (runs) return unknown(`tar ${runs}`, `tar ${runs} runs another program.`);
  }
  const bundles = [mode, ...input.args.slice(1).filter((word) => !word.dynamic && /^-[a-zA-Z]+$/.test(word.value)).map((word) => word.value)];
  if (bundles.some((bundle) => /^-[a-zA-Z]*[IF]/.test(bundle))) return unknown("tar -I", "tar -I and -F run another program to compress the archive or change volumes.");
  const deletes = long.map((value) => value === "--delete" ? value : longOption(value, TAR_DELETES, TAR_EXACT)).find((value) => value !== null && value !== undefined);
  if (deletes === "--delete") return destroy("tar --delete", "It deletes files from an archive.");
  if (deletes === "--remove-files") return destroy("tar --remove-files", "tar --remove-files deletes the files it puts in the archive.");
  if (deletes === "--recursive-unlink") return destroy("tar --recursive-unlink", "tar --recursive-unlink removes folders before it extracts over them.");
  if (/^-[a-zA-Z]*x/.test(mode) && (/^-[a-zA-Z]*P/.test(mode) || long.some((value) => value === "-P" || longOption(value, ["--absolute-names"]) !== null))) {
    return unknown("tar -xP", "With absolute names, tar extracts files to any path the archive names, such as shell or SSH files.", { writes: true });
  }
  if (/^-[a-zA-Z]*t/.test(mode) || long.includes("--list")) return read("tar (list)");
  const extracts = /^-[a-zA-Z]*x/.test(mode) || long.includes("--extract") || long.includes("--get");
  if (extracts || /^-[a-zA-Z]*[cru]/.test(mode) || long.some((value) => ["--create", "--append", "--update"].includes(value))) {
    // An archive of credential files, written to a file or to the output
    // (tar -cf - ~/.ssh | base64), shows them to whoever reads it.
    const members = extracts ? [] : nonOptions(input.args.slice(first.startsWith("-") ? 0 : 1));
    const into = extracts ? optionWords(input.args, ["-C"], ["--directory", "--cd"]) : [];
    const lands = into.map((folder) => landing(folder, null)).find((value) => value !== null);
    if (lands) return destroy("tar (extract)", lands.reasons[0], { writes: true, impact: "Extracts files, replacing any with the same names." });
    return withCarried(change("tar", { writes: true, impact: extracts ? "Extracts files, replacing any with the same names." : "Writes an archive." }), carried("archives", members));
  }
  return unknown("tar", "Glyph cannot tell which tar mode this is.");
};

/** Where zstd writes when told: -o FILE, which may be attached (-oFILE) or
 *  end a bundle (-do FILE), and the output folder options. They win over
 *  -c, and zstdcat takes them too. Any short word with an o in it counts:
 *  reading too much only makes Glyph ask. */
function zstdOutputs(args: readonly ShellWord[]): ShellWord[] {
  const out = optionWords(args, [], ["--output-dir-flat", "--output-dir-mirror"]);
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word.dynamic) continue;
    if (word.value === "--") break;
    if (word.value.startsWith("--") || !word.value.startsWith("-")) continue;
    const at = word.value.indexOf("o");
    if (at < 1) continue;
    const rest = word.value.slice(at + 1);
    if (rest) out.push({ ...word, value: rest });
    else if (args[index + 1]) { out.push(args[index + 1]); index++; }
  }
  return out;
}

const zstdcat: ToolHandler = (input) => {
  const outputs = zstdOutputs(input.args);
  return outputs.length ? writerVerdict("zstdcat", outputs, "mutating", { impact: "Writes the decompressed data to a file." }) : readerVerdict("zstdcat", input.args);
};

/** fuser -k and ss -K stop what they find. */
const stops = (letter: string, long: string, impact: string): ToolHandler => (input) => {
  const kills = input.args.some((word) => !word.dynamic && (new RegExp(`^-[A-Za-z]*${letter}`).test(word.value) && !word.value.startsWith("--") || longOptionName(word.value, [long]) !== undefined));
  return kills ? change(`${input.program} ${long}`, { impact, resources: shown(nonOptions(input.args)) }) : readerVerdict(input.program, input.args);
};

const archive: ToolHandler = (input) => {
  if (input.program === "zip" && input.args.some((word) => !word.dynamic && (/^-TT/.test(word.value) || longOptionName(word.value, ["--unzip-command"]) !== undefined))) {
    return unknown("zip -TT", "zip -TT runs another program to test the archive.");
  }
  if (input.program === "zstd" || input.program === "unzstd") {
    const outputs = zstdOutputs(input.args);
    if (outputs.length) return withCarried(writerVerdict(input.program, outputs, "mutating", { impact: "Writes or replaces files." }), carried("compresses", nonOptions(input.args)));
  }
  if (input.program === "unzip") {
    const lands = optionWords(input.args, ["-d"]).map((folder) => landing(folder, null)).find((value) => value !== null);
    if (lands) return destroy("unzip -d", lands.reasons[0], { writes: true, impact: "Extracts files, replacing any with the same names." });
  }
  // gzip -c and zip - print the compressed file, which can be read back.
  const carry = carried("compresses", nonOptions(input.args));
  const listing = input.args.some((word) => ["-l", "-v", "-t", "-Z", "--list", "--test", "-c", "--stdout", "-k", "--keep"].includes(word.value) && !(input.program === "zip"));
  if (listing && input.args.some((word) => ["-l", "-t", "-Z", "--list", "--test", "-c", "--stdout"].includes(word.value))) return withCarried(read(`${input.program}`), carry);
  return withCarried(change(input.program, { writes: true, impact: "Writes or replaces files." }), carry);
};

const EDITORS = new Set(["vi", "vim", "nvim", "nano", "emacs", "emacsclient", "micro", "ed", "ex", "view", "gvim", "mvim", "rvim", "vimdiff",
  "pico", "joe", "mcedit", "code", "codium", "code-insiders", "subl", "hx", "helix", "kak", "gedit", "kate", "zed", "cursor", "windsurf"]);
const VIM_LIKE = new Set(["vi", "vim", "nvim", "ex", "view", "gvim", "mvim", "rvim", "vimdiff"]);
const CODE_LIKE = new Set(["code", "codium", "code-insiders", "cursor", "windsurf"]);

/** The shell command an editor command runs: `!cmd`, `r !cmd`, `w !cmd`,
 *  `%!cmd`, `silent !cmd`. */
function editorShell(command: string): string | null {
  return /^\s*:*\s*(?:sil(?:ent)?!?\s+)?[%.$\d,+-]*\s*(?:(?:r|read|w|write)\s*)?!\s*([\s\S]+)$/.exec(command)?.[1] ?? null;
}

/** Why the editor runs its own commands (and so shell commands), or null. */
function editorRuns(input: ToolInput): string | null {
  const name = input.program;
  const words = input.args;
  const nested = (text: string) => {
    const shell = editorShell(text);
    if (shell) input.nestedText(shell);
  };
  let found: string | null = null;
  if (VIM_LIKE.has(name)) {
    // -s is silent mode once Ex mode is on (started as ex, or after -e or
    // -E); before that it reads typed commands from the file that follows.
    let exSoFar = name === "ex";
    for (let index = 0; index < words.length; index++) {
      const word = words[index];
      if (word.dynamic) continue;
      const value = word.value;
      if (value === "--") break;
      if (/^-[a-zA-Z]*[eE]/.test(value) && !value.startsWith("--") && !value.startsWith("-V")) exSoFar = true;
      if (value === "-c" || value === "--cmd" || value === "--remote-send" || value === "--remote-expr") {
        const next = words[index + 1];
        if (next && !next.dynamic) nested(next.value);
        found ??= value;
        index++;
        continue;
      }
      // +N and +/text move the cursor; any other +… is a command.
      if (value.startsWith("+") && !/^\+(?:\d*|\/[^!|]*)$/.test(value)) { nested(value.slice(1)); found ??= value; continue; }
      if (value === "-s" && exSoFar) continue;
      if (/^-[SsWw]$/.test(value)) { found ??= value; if (value !== "-S") index++; continue; }
      if (/^--(?:remote|listen|startuptime|log|servername)/.test(value) || /^-V\d*[^\d\s]/.test(value)) { found ??= value; continue; }
      if (value === "-u" || value === "-U" || value === "-i") {
        if (!/^(?:NONE|NORC|DEFAULTS)$/.test(words[index + 1]?.value ?? "")) found ??= value;
        index++;
      }
    }
    const exMode = name === "ex" || words.some((word) => !word.dynamic && /^-[a-zA-Z]*[eE]/.test(word.value) && !word.value.startsWith("--"));
    if (exMode && (input.stdin.piped || input.stdin.script !== null)) {
      for (const line of (input.stdin.script ?? "").split("\n")) nested(line);
      found ??= "with commands from its input";
    }
    return found;
  }
  const option = (pattern: RegExp) => words.find((word) => !word.dynamic && pattern.test(word.value))?.value ?? null;
  if (name === "emacs") return option(/^--?(?:eval|execute|l|load|f|funcall|script|x|u|user|init-directory)(?:=|$)/);
  if (name === "emacsclient") return option(/^(?:-e|--eval)(?:=|$)/);
  if (name === "kak") return option(/^-[eE]$/);
  if (name === "micro") return option(/^-plugin$/);
  if (CODE_LIKE.has(name)) {
    return option(/^--(?:install-extension|extensions-dir|user-data-dir|inspect-extensions|inspect-brk-extensions|remote|folder-uri|file-uri)(?:=|$)/)
      ?? (["tunnel", "serve-web"].includes(lit(words[0]) ?? "") ? words[0].value : null);
  }
  if (name === "ed") {
    // ed reads a file named !cmd from that command's output.
    const shellFile = words.find((word) => !word.dynamic && word.value.startsWith("!"));
    if (shellFile) { input.nestedText(shellFile.value.slice(1)); return shellFile.value; }
    if (input.stdin.piped || input.stdin.script !== null) {
      for (const line of (input.stdin.script ?? "").split("\n")) nested(line);
      return "with commands from its input";
    }
  }
  return null;
}

const editor: ToolHandler = (input) => {
  const runs = editorRuns(input);
  if (runs) return unknown(input.program, `${input.program} ${runs} runs editor commands, which can run shell commands.`, { writes: true, resources: shown(nonOptions(input.args)) });
  return change(input.program, { writes: true, impact: "Opens files in an editor where they can be changed.", resources: shown(nonOptions(input.args)) });
};

/** A pattern that matches every process name. */
const MATCHES_ALL = /^(?:|\.|\.\*|\.\+|\^|\$|\^\.\*\$?|\.\*\$)$/;

/** Whether a kill, pkill or killall reaches every process the user has (or a
 *  whole process group): kill -1, kill 0 or a negative id, and pkill or
 *  killall with only an owner filter or a pattern that matches everything.
 *  Glyph itself is among them (Phase 12 audit). */
function signalsEverything(program: string, args: readonly ShellWord[]): boolean {
  const words = args.map((word) => word.value);
  if (program === "kill") {
    const targets: string[] = [];
    let operands = false;
    for (let index = 0; index < words.length; index++) {
      const word = words[index];
      if (!operands && word === "--") { operands = true; continue; }
      if (!operands && ["-s", "-n", "--signal"].includes(word)) { index++; continue; }
      // The first word names the signal when more follow: kill -9 -1.
      if (!operands && index === 0 && words.length > 1 && /^-(?:\d+|[A-Za-z][A-Za-z0-9+]*)$/.test(word)) continue;
      targets.push(word);
    }
    return targets.some((target) => target === "0" || /^-\d+$/.test(target));
  }
  const valued = program === "killall"
    ? new Set(["-u", "-s", "-t", "-c", "-m", "-r", "--user", "--signal", "--regexp", "-n", "-o", "-y", "--older-than", "--younger-than"])
    : new Set(["-u", "-U", "-G", "-g", "-s", "-P", "-t", "-F", "--euid", "--uid", "--group", "--pgroup", "--session", "--parent", "--terminal", "--pidfile", "--signal", "--ns", "--nslist"]);
  const owner = program === "killall" ? new Set(["-u", "--user"]) : new Set(["-u", "-U", "-G", "-g", "-s", "-P", "-t", "--euid", "--uid", "--group", "--pgroup", "--session", "--parent", "--terminal"]);
  const patterns = program === "killall" ? new Set(["-m", "-r", "--regexp"]) : new Set<string>();
  const names: string[] = [];
  let filtered = false;
  let operands = false;
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (!operands && word === "--") { operands = true; continue; }
    if (!operands && word.startsWith("-") && word.length > 1) {
      const flag = word.includes("=") ? word.slice(0, word.indexOf("=")) : word;
      if (owner.has(flag)) filtered = true;
      if (patterns.has(flag)) { const value = word.includes("=") ? word.slice(word.indexOf("=") + 1) : words[index + 1] ?? ""; names.push(value); }
      if (valued.has(flag) && !word.includes("=")) index++;
      continue;
    }
    names.push(word);
  }
  if (!names.length) return filtered;
  return names.some((name) => MATCHES_ALL.test(name.replace(/^['"]|['"]$/g, "")));
}

const processes: ToolHandler = (input) => {
  // kill -l, killall -l and skill -l list signals; pkill -l and -L still
  // signal (-l only changes what it prints).
  if (input.program !== "pkill" && input.args.some((word) => word.value === "-l" || word.value === "-L" || word.value === "--list")) return read(input.program);
  if (signalsEverything(input.program, input.args)) return destroy(input.program, "It signals every process you run, or a whole process group, Glyph included.", { resources: shown(nonOptions(input.args)) });
  return change(input.program, { impact: "Stops or signals running processes.", resources: shown(nonOptions(input.args)) });
};

const systemctl: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-t", "--type", "-p", "--property", "-H", "--host", "-M", "--machine", "--state", "-n", "--lines", "-o", "--output", "--signal", "-s"], booleans: ["--user", "--system", "--global", "-a", "--all", "-l", "--full", "--no-pager", "-q", "--quiet", "--now", "--no-block", "-f", "--force", "--failed", "-r", "--recursive", "--version", "-h", "--help"] }));
  const verb = lit(parsed.positionals[0]) ?? "";
  const remote = hasOption(parsed, "-H", "--host", "-M", "--machine");
  const base = { infrastructure: remote, targets: remote ? [{ kind: "ssh-host" as const, value: option(parsed, "-H", "--host") || null, source: "command" as const }] : [] };
  if (!verb || /^(?:status|show|cat|help|is-active|is-enabled|is-failed|is-system-running|list-[a-z-]+|get-default|show-environment)$/.test(verb)) return read(`systemctl${verb ? ` ${verb}` : ""}`, base);
  if (/^(?:reboot|poweroff|halt|kexec|emergency|rescue|soft-reboot)$/.test(verb)) return destroy(`systemctl ${verb}`, "It stops or restarts the machine.", base);
  if (/^(?:start|stop|restart|reload|try-restart|reload-or-restart|try-reload-or-restart|enable|disable|reenable|mask|unmask|daemon-reload|daemon-reexec|kill|isolate|edit|set-property|reset-failed|link|revert|preset|preset-all|set-default|set-environment|unset-environment|clean|freeze|thaw)$/.test(verb)) {
    return change(`systemctl ${verb}`, { ...base, resources: shown(parsed.positionals.slice(1)), impact: "Starts, stops or changes system services." });
  }
  return unknown(`systemctl ${verb}`, `systemctl ${verb} is not an action Glyph knows.`, base);
};

const service: ToolHandler = (input) => {
  const args = values(input.args);
  if (args.includes("--status-all") || args[1] === "status" || args.length === 0) return read("service");
  return change(`service ${args.slice(0, 2).join(" ")}`, { impact: "Starts, stops or changes a system service." });
};

const journalctl: ToolHandler = (input) => {
  const args = values(input.args);
  if (args.some((value) => /^--vacuum-/.test(value))) return destroy("journalctl --vacuum", "It deletes stored logs.");
  if (args.some((value) => ["--rotate", "--flush", "--sync", "--relinquish-var", "--smart-relinquish-var", "--setup-keys", "--update-catalog"].includes(value))) return change("journalctl");
  return read("journalctl", { sensitive: "data", reasons: ["System logs can contain customer data."] });
};

const dmesg: ToolHandler = (input) => input.args.some((word) => ["-c", "-C", "--clear", "--read-clear", "-D", "-E", "--console-off", "--console-on", "-n", "--console-level"].includes(word.value))
  ? change("dmesg") : read("dmesg");

const crontab: ToolHandler = (input) => {
  const args = values(input.args);
  if (args.some((value) => /^-[a-zA-Z]*r/.test(value))) return destroy("crontab -r", "It deletes every scheduled job.");
  if (args.some((value) => /^-[a-zA-Z]*l/.test(value))) return read("crontab -l");
  return unknown("crontab", "It installs or edits scheduled jobs, which run commands later; Glyph cannot read them.", { impact: "Changes scheduled jobs, which run commands later." });
};

const mount: ToolHandler = (input) => input.args.length === 0 || (input.program === "mount" && input.args.every((word) => /^-[lv]$/.test(word.value)))
  ? read(input.program) : change(input.program, { impact: "Attaches or detaches file systems." });

const ip: ToolHandler = (input) => {
  const words = input.args.filter((word) => !/^-/.test(word.value)).map((word) => word.value);
  const action = words[1];
  if (!action || /^(?:show|list|ls|lst|get|help|monitor)$/.test(action)) return read(`ip ${words.slice(0, 2).join(" ")}`.trim());
  if (/^(?:add|del|delete|change|replace|set|flush|append|prepend|up|down|save|restore|exec|attach|detach)$/.test(action)) {
    return change(`ip ${words.slice(0, 2).join(" ")}`, { infrastructure: false, impact: "Changes network configuration on this machine." });
  }
  return unknown(`ip ${words.slice(0, 2).join(" ")}`, "This ip action is not one Glyph knows.");
};

const ifconfig: ToolHandler = (input) => input.args.length <= 1 || input.args.every((word) => /^-[a-zA-Z]+$/.test(word.value))
  ? read(input.program) : change(input.program, { impact: "Changes network configuration on this machine." });

const firewall: ToolHandler = (input) => {
  const args = values(input.args);
  if (args.some((value) => /^(?:-[a-zA-Z]*[LS]|--list[\w-]*|-nL|--check|-C|status|list|show|--state|-s|--query[\w-]*|--get[\w-]*)$/.test(value)) && !args.some((value) => /^(?:-[AIDRFXZNP]|--append|--insert|--delete|--replace|--flush|--zero|--new-chain|--policy|--add[\w-]*|--remove[\w-]*)$/.test(value))) {
    return read(input.program);
  }
  if (args.some((value) => /^(?:-F|--flush|-X|--delete-chain|reset|disable|flush)$/.test(value))) return destroy(input.program, "It removes firewall rules.");
  return change(input.program, { impact: "Changes firewall rules on this machine." });
};

const sysctl: ToolHandler = (input) => input.args.some((word) => word.value === "-w" || /=/.test(word.value) || word.value === "-p" || word.value === "--load")
  ? change("sysctl", { impact: "Changes kernel settings." }) : read("sysctl");

const hostname: ToolHandler = (input) => nonOptions(input.args).length ? change(input.program, { impact: "Changes the machine’s host name." }) : read(input.program);

const dateCommand: ToolHandler = (input) => dateFiles(input, input.args.some((word) => word.value === "-s" || word.value.startsWith("--set") || /^\d{8,}/.test(word.value))
  ? change("date", { impact: "Changes the system clock." }) : read("date"));

const accounts: ToolHandler = (input) => change(input.program, { impact: "Changes user accounts, groups or passwords." });

const multiplexer: ToolHandler = (input) => {
  const first = lit(input.args[0]) ?? "";
  if (/^(?:ls|list-[a-z-]+|has-session|has|display-message|display|show-options|show|info|-ls|-list|server-info|lsk|lscm|lsb)$/.test(first)) return read(`${input.program} ${first}`);
  return unknown(input.program, `${input.program} can start sessions and type commands into them; Glyph cannot see what runs there.`);
};

const sshKeygen: ToolHandler = (input) => {
  const args = values(input.args);
  if (args.some((value) => /^-[a-zA-Z]*[lFBy]$/.test(value) || value === "-Q")) {
    const secret = args.some((value) => /^-[a-zA-Z]*y$/.test(value));
    return read("ssh-keygen", { sensitive: secret ? "secrets" : null });
  }
  return change("ssh-keygen", { writes: true, impact: "Creates or changes SSH keys and known hosts." });
};

const sshAdd: ToolHandler = (input) => input.args.some((word) => word.value === "-l" || word.value === "-L" || word.value === "-T")
  ? read("ssh-add") : change("ssh-add", { impact: "Changes the keys the SSH agent offers." });

const gpg: ToolHandler = (input) => {
  const args = values(input.args);
  if (args.some((value) => /^--export-secret|^--decrypt$|^-d$|^--export-ownertrust$/.test(value))) return read(input.program, { sensitive: "secrets", reasons: ["It prints secret key material or decrypted data."] });
  if (args.some((value) => /^--delete-/.test(value))) return destroy(input.program, "It deletes keys from the keyring.");
  if (args.some((value) => /^(?:--list-[\w-]+|-k|-K|--fingerprint|--verify|--version|--help|--card-status|--list-config)$/.test(value))) return read(input.program);
  return change(input.program);
};

const openssl: ToolHandler = (input) => {
  const args = values(input.args);
  const sub = args[0] ?? "";
  if (args.some((value) => value === "-out" || value === "-keyout" || value.startsWith("-out="))) return change(`openssl ${sub}`, { writes: true });
  if (/^(?:genrsa|genpkey|gendsa|ecparam|ca|srp|passwd)$/.test(sub) || (sub === "req" && args.includes("-new"))) return change(`openssl ${sub}`, { sensitive: "secrets", reasons: ["It creates or prints key material."] });
  if (/^(?:rsa|pkey|ec|pkcs12|pkcs8|enc)$/.test(sub)) return read(`openssl ${sub}`, { sensitive: "secrets", reasons: ["It can print private keys or decrypted data."] });
  return read(`openssl${sub ? ` ${sub}` : ""}`);
};

const security: ToolHandler = (input) => {
  const sub = lit(input.args[0]) ?? "";
  if (/^find-[\w-]+-password$/.test(sub) && input.args.some((word) => /^-[a-zA-Z]*[wg]/.test(word.value))) return read(`security ${sub}`, { sensitive: "secrets", reasons: ["It prints a password from the keychain."] });
  if (sub === "dump-keychain" || sub === "export") return read(`security ${sub}`, { sensitive: "secrets", reasons: ["It prints keychain contents."] });
  if (/^(?:list-keychains|show-keychain-info|default-keychain|login-keychain|find-certificate|find-identity|find-[\w-]+-password|verify-cert|cms|authorizationdb-read)$/.test(sub)) return read(`security ${sub}`);
  if (/^delete-/.test(sub)) return destroy(`security ${sub}`, "It deletes keychain items.");
  return unknown(`security${sub ? ` ${sub}` : ""}`, "This keychain action is not one Glyph knows.");
};

const macosSettings: ToolHandler = (input) => {
  const name = input.program;
  const args = values(input.args);
  const first = args[0] ?? "";
  const readOnly = name === "defaults" ? /^(?:read|read-type|domains|find|help|export)$/.test(first)
    : name === "scutil" ? args.every((value) => /^--(?:get|dns|proxy|nwi|help)$/.test(value) || !value.startsWith("--")) && !args.includes("--set")
      : name === "networksetup" ? /^-(?:get|list|show|print|version|help)/i.test(first)
        : name === "pmset" ? first === "-g"
          : name === "launchctl" ? /^(?:list|print|print-disabled|print-cache|blame|dumpstate|version|help|getenv|managerpid|manageruid|managername|hostinfo|resolveport|examine)$/.test(first)
            : name === "tmutil" ? /^(?:listbackups|status|latestbackup|machinedirectory|destinationinfo|isexcluded|compare|uniquesize|verifychecksums|version|help)$/.test(first)
              : name === "softwareupdate" ? args.some((value) => value === "-l" || value === "--list" || value === "--history")
                : name === "plutil" ? args.some((value) => value === "-p" || value === "-lint" || value === "-help" || value === "-type")
                  : name === "csrutil" ? first === "status"
                    : name === "spctl" ? args.some((value) => value === "-a" || value === "--assess" || value === "--status")
                      : name === "codesign" ? args.some((value) => /^-(?:d|v|-display|-verify|dv|dvvv|vvv)$/.test(value))
                        : false;
  if (readOnly) return read(`${name} ${first}`.trim());
  if (name === "launchctl" && /^(?:load|bootstrap|submit|asuser|bsexec|setenv|config)$/.test(first)) {
    return unknown(`launchctl ${first}`, `launchctl ${first} starts a program, or changes what launched programs run with; Glyph cannot read it.`);
  }
  if (name === "defaults" && first === "delete") return change("defaults delete", { impact: "Deletes app or system preferences." });
  return change(`${name} ${first}`.trim(), { impact: "Changes system or app settings." });
};

const diskutil: ToolHandler = (input) => {
  const first = lit(input.args[0]) ?? "";
  if (/^(?:list|info|activity|listFilesystems|apfs)$/.test(first) && (first !== "apfs" || /^(?:list|listCryptoUsers|listSnapshots|listVolumeGroups)$/.test(lit(input.args[1]) ?? ""))) return read(`diskutil ${first}`);
  if (/erase|partition|zero|secure|random|reformat|delete|splitPartition|mergePartitions|resizeVolume/i.test(`${first} ${lit(input.args[1]) ?? ""}`)) return destroy(`diskutil ${first}`, "It erases, repartitions or deletes disks or volumes.");
  return change(`diskutil ${first}`, { impact: "Mounts, unmounts or changes disks." });
};

const opener: ToolHandler = (input) => unknown(input.program, `${input.program} hands files or links to another app, which may run them.`);

/* ── SSH and file transfer ──────────────────────────────────────────────── */

const SSH_FLAGS = flags({
  values: ["-b", "-c", "-D", "-E", "-e", "-F", "-I", "-i", "-J", "-L", "-l", "-m", "-O", "-o", "-p", "-Q", "-R", "-S", "-W", "-w", "-B", "-P"],
  booleans: ["-4", "-6", "-A", "-a", "-C", "-f", "-G", "-g", "-K", "-k", "-M", "-N", "-n", "-q", "-s", "-T", "-t", "-V", "-v", "-X", "-x", "-Y", "-y"],
});

/** host from `user@host`, `ssh://user@host:port`, as written. */
function sshHost(value: string): string {
  const url = /^ssh:\/\/(?:[^@/]+@)?([^/:]+)/.exec(value);
  return url ? url[1] : value;
}

/** The keyword of one ssh_config line as ssh reads it: ssh skips leading
 *  blanks and an `=`, takes double quotes out of the keyword and ignores
 *  case. Single quotes go too, and any run of blanks and `=`: reading more
 *  into a line than ssh does only makes Glyph ask. */
function sshKeyword(line: string): string {
  return (/^[A-Za-z0-9]*/.exec(line.replace(/["']/g, "").replace(/^[\s=]+/, "")) ?? [""])[0];
}

/** What follows the keyword: the words of its value. */
function sshValueWords(line: string): string[] {
  return line.replace(/["']/g, "").replace(/^[\s=]*[A-Za-z0-9]*[\s=]*/, "").split(/\s+/).filter(Boolean);
}

/** Settings that run a program or load a library on this machine, or read
 *  settings from a file that can. A Map, so that a keyword such as
 *  constructor is never found on Object's prototype. */
const SSH_LOCAL = new Map<string, string>([
  ["proxycommand", "runs a command on this machine to make the connection"],
  ["localcommand", "runs a command on this machine once connected"],
  ["permitlocalcommand", "lets a LocalCommand from the SSH settings run on this machine"],
  ["knownhostscommand", "runs a command on this machine to list host keys"],
  ["match", "can run a command on this machine (Match exec)"],
  ["include", "reads more settings from a file, which can run commands on this machine"],
  ["pkcs11provider", "loads a library into ssh on this machine"],
  ["smartcarddevice", "loads a library into ssh on this machine"],
  ["securitykeyprovider", "loads a library into ssh on this machine"],
  ["xauthlocation", "names a program ssh runs on this machine for X11 forwarding"],
]);

const settingWord = (value: string): ShellWord => ({ value, dynamic: false, splittable: false, quoted: true });

type SshSettings = {
  /** Why ssh would run a program or load a library on this machine. */
  local: string | null;
  /** The connection may go somewhere other than the host word says: another
   *  HostName, a jump host, a shared control socket, canonical names or a
   *  tag that picks other blocks of the settings. */
  reroutes: boolean;
  /** -o LocalForward and the like open a tunnel, as -L does. */
  forwards: boolean;
  /** Files ssh writes: the -E log and UserKnownHostsFile. */
  writes: ShellWord[];
};

/** Read the -o settings and the options with the same effect, for ssh and
 *  for programs that pass them to it (scp, rsync -e). `logs`: the words
 *  given to ssh -E. */
function sshSettings(parsed: ReturnType<typeof parseArgs>, program: string, logs: readonly ShellWord[] = []): SshSettings {
  const settings: SshSettings = { local: null, reroutes: hasOption(parsed, "-J", "-S"), forwards: false, writes: [] };
  if (program === "ssh" && hasOption(parsed, "-I")) settings.local = "ssh -I loads a library into ssh on this machine.";
  for (const line of optionValues(parsed, "-o")) {
    if (line === null) {
      settings.local ??= `An ${program} -o setting is chosen when the command runs; it could run a command on this machine.`;
      settings.reroutes = true;
      continue;
    }
    const written = sshKeyword(line);
    const keyword = written.toLowerCase();
    const effect = SSH_LOCAL.get(keyword);
    if (effect) settings.local ??= `${program} option ${written} ${effect}.`;
    if (/^(?:hostname|proxyjump|controlpath|tag|canonical[a-z]*)$/.test(keyword)) settings.reroutes = true;
    if (/^(?:(?:local|remote|dynamic)forward|tunnel|tunneldevice)$/.test(keyword)) settings.forwards = true;
    if (keyword === "userknownhostsfile") settings.writes.push(...sshValueWords(line).map(settingWord));
  }
  settings.writes.push(...logs);
  return settings;
}

/** A write ssh makes only matters when it is a start-up, SSH or system file,
 *  or chosen when the command runs; null otherwise. */
function sshWrites(name: string, settings: SshSettings): ToolVerdict | null {
  if (!settings.writes.length) return null;
  const verdict = writerVerdict(name, settings.writes, "read-only");
  return { ...verdict, paths: settings.writes.map((word) => word.dynamic ? null : word.value) };
}

function withSshWrites(verdict: ToolVerdict, written: ToolVerdict | null): ToolVerdict {
  if (!written) return verdict;
  const first = RANK[written.risk] > RANK[verdict.risk];
  return {
    ...verdict, risk: worse(verdict.risk, written.risk), writes: true, paths: [...(verdict.paths ?? []), ...(written.paths ?? [])],
    reasons: first ? [...(written.reasons ?? []), ...(verdict.reasons ?? [])] : [...(verdict.reasons ?? []), ...(written.reasons ?? [])],
  };
}

/** rsync -e's command, when it is ssh with options Glyph knows: rsync splits
 *  it at spaces and takes quotes out itself, so a quote or any other blank
 *  leaves it unread. */
function rsyncShell(value: string | null): { problem: string | null; reroutes: boolean } {
  const fallback = "rsync -e runs a command on this machine to make the connection; Glyph cannot read it.";
  if (value === null || /["'\\\t\n\r\f\v;&|`$<>()]/.test(value)) return { problem: fallback, reroutes: true };
  const [program, ...rest] = value.split(" ").filter(Boolean);
  if (program !== "ssh") return { problem: fallback, reroutes: true };
  const parsed = parseArgs(rest.map(settingWord), SSH_FLAGS);
  const settings = sshSettings(parsed, "ssh", optionValues(parsed, "-E").map((log) => settingWord(log ?? "")));
  if (settings.local) return { problem: settings.local, reroutes: true };
  // A host or command of its own: rsync adds its own after these words.
  if (parsed.unknown.length || parsed.positionals.length || parsed.rest.length) return { problem: fallback, reroutes: true };
  const written = sshWrites("rsync -e", settings);
  if (written && written.risk !== "read-only") return { problem: written.reasons?.[0] ?? fallback, reroutes: true };
  return { problem: null, reroutes: settings.reroutes || hasOption(parsed, "-F", "-P") };
}

const ssh: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, SSH_FLAGS, { commandAfter: 1 });
  const hostWord = parsed.positionals[0];
  const configFile = option(parsed, "-F");
  if (hasOption(parsed, "-V")) return read("ssh -V", { family: "ssh" });
  if (!hostWord) return unknown("ssh", "There is no host Glyph can read.", { family: "ssh" });
  if (hostWord.dynamic || parsed.unknown.length) {
    return unknown("ssh", hostWord.dynamic ? "The host is chosen when the command runs." : `ssh option ${parsed.unknown[0].name} is not one Glyph knows.`,
      { family: "ssh", infrastructure: true, targets: [{ kind: "ssh-host", value: null, source: "command" }] });
  }
  const host = sshHost(hostWord.value);
  const user = option(parsed, "-l");
  // The -E log, in the words before the host: the ones after it are the
  // remote command's.
  const settings = sshSettings(parsed, "ssh", optionWords(input.args.slice(0, input.args.indexOf(hostWord)), ["-E"]));
  // ssh -P TAG picks blocks of the SSH settings, which can name another host.
  const ambiguous = configFile !== undefined || settings.reroutes || hasOption(parsed, "-P");
  const target: TargetDraft = { kind: "ssh-host", value: host, source: "command", ...(ambiguous ? { ambiguous: true } : {}) };
  const base = { family: "ssh" as const, infrastructure: true, targets: [target], selectors: [{ kind: "ssh-host" as const, value: user ? `${user}@${host}` : host }], resources: [host] };
  if (settings.local) return unknown(`ssh ${host}`, settings.local, base);
  return withSshWrites(sshConnection(input, parsed, host, base, settings.forwards), sshWrites("ssh", settings));
};

function sshConnection(input: ToolInput, parsed: ReturnType<typeof parseArgs>, host: string, base: Partial<ToolVerdict> & { family: "ssh" }, tunnel: boolean): ToolVerdict {
  if (hasOption(parsed, "-G")) return read(`ssh -G ${host}`, { ...base, infrastructure: false });
  if (hasOption(parsed, "-O")) return change(`ssh -O ${option(parsed, "-O") ?? ""} ${host}`.trim(), base);
  const forwards = tunnel || hasOption(parsed, "-L", "-R", "-D", "-W", "-w");
  if (!parsed.rest.length) {
    if (hasOption(parsed, "-N") || forwards) return change(`ssh ${host}`, { ...base, impact: forwards ? "Opens a network tunnel through the host." : "Connects without running anything." });
    return unknown(`ssh ${host}`, `It opens a shell on ${host}; Glyph cannot see what runs there.`, base);
  }
  if (parsed.rest.some((word) => word.dynamic)) {
    return unknown(`ssh ${host}`, "The remote command is built on this machine when it runs.", base);
  }
  input.nestedText(values(parsed.rest).join(" "), { host });
  return { ...base, risk: forwards ? "mutating" : "read-only", operation: `ssh ${host}`, impact: `Runs the command on ${host}.` };
}

const mosh: ToolHandler = (input) => {
  const words = input.args.filter((word) => !word.value.startsWith("-"));
  const host = words[0];
  const separator = input.args.findIndex((word) => word.value === "--");
  const targets: TargetDraft[] = [{ kind: "ssh-host", value: host && !host.dynamic ? sshHost(host.value) : null, source: "command" }];
  if (separator >= 0 && input.args.length > separator + 1 && host && !host.dynamic) {
    const rest = input.args.slice(separator + 1);
    if (rest.some((word) => word.dynamic)) return unknown("mosh", "The remote command is built when it runs.", { family: "ssh", infrastructure: true, targets });
    input.nestedWords(rest, { host: sshHost(host.value) });
    return read(`mosh ${host.value}`, { family: "ssh", infrastructure: true, targets });
  }
  return unknown(`mosh${host ? ` ${host.value}` : ""}`, "It opens a shell on a remote host; Glyph cannot see what runs there.", { family: "ssh", infrastructure: true, targets });
};

const sshpass: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-p", "-f", "-d", "-P"], booleans: ["-e", "-v", "-h", "-V"] }), { commandAfter: 0 });
  if (parsed.rest.length) input.nestedWords(parsed.rest);
  return read("sshpass", { family: "ssh", sensitive: hasOption(parsed, "-p") ? "secrets" : null, reasons: hasOption(parsed, "-p") ? ["The password is written in the command."] : [] });
};

const REMOTE_PATH = /^(?:(?:[^@/:\s]+@)?(\[[^\]]+\]|[^/:\s]+):(?!\/\/)|rsync:\/\/(?:[^@/]+@)?([^/:]+))/;

function remoteHosts(paths: readonly ShellWord[]): { hosts: string[]; dynamic: boolean } {
  const hosts: string[] = [];
  let dynamic = false;
  for (const path of paths) {
    if (path.dynamic) { dynamic = true; continue; }
    if (/^[A-Za-z]:[\\/]/.test(path.value) || path.value.startsWith("/") || path.value.startsWith("./")) continue;
    const match = REMOTE_PATH.exec(path.value);
    if (match) hosts.push(match[1] ?? match[2]);
  }
  return { hosts: [...new Set(hosts)], dynamic };
}

const SCP_FLAGS = flags({ values: ["-c", "-F", "-i", "-J", "-l", "-o", "-P", "-S", "-X", "-D"], booleans: ["-3", "-4", "-6", "-A", "-B", "-C", "-O", "-p", "-q", "-R", "-r", "-s", "-T", "-v"] });

const scp: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, SCP_FLAGS);
  const { hosts, dynamic } = remoteHosts(parsed.positionals);
  const settings = sshSettings(parsed, "scp");
  const ambiguous = hasOption(parsed, "-F") || settings.reroutes;
  const targets: TargetDraft[] = hosts.map((host) => ({ kind: "ssh-host", value: host, source: "command", ...(ambiguous ? { ambiguous: true } : {}) }));
  if (dynamic) targets.push({ kind: "ssh-host", value: null, source: "command" });
  if (settings.local) return unknown("scp", settings.local, { family: "ssh", infrastructure: true, targets });
  if (hasOption(parsed, "-S")) return unknown("scp -S", "scp -S runs another program in place of ssh.", { family: "ssh", infrastructure: true, targets });
  const destination = parsed.positionals[parsed.positionals.length - 1];
  const toRemote = destination !== undefined && remoteHosts([destination]).hosts.length > 0;
  return { family: "ssh", risk: toRemote ? writeRisk(destination.value.replace(/^[^:]*:/, "")) === "destructive" ? "destructive" : "mutating" : writerVerdict("scp", destination ? [destination] : []).risk,
    operation: "scp", infrastructure: hosts.length > 0 || dynamic, targets, writes: !toRemote, resources: shown(parsed.positionals),
    impact: toRemote ? `Copies files to ${hosts.join(", ")}, replacing files with the same names.` : "Copies files to this machine, replacing files with the same names." };
};

const RSYNC_FLAGS = flags({
  values: ["-e", "--rsh", "--rsync-path", "--exclude", "--include", "--exclude-from", "--include-from", "--files-from", "-f", "--filter", "--port", "--password-file", "--log-file", "--backup-dir", "--suffix", "--chmod", "--chown", "-T", "--temp-dir", "--compare-dest", "--copy-dest", "--link-dest", "--max-size", "--min-size", "--bwlimit", "--timeout", "--contimeout", "-M", "--remote-option", "--info", "--debug", "--out-format", "--partial-dir"],
  booleans: ["-a", "--archive", "-r", "--recursive", "-v", "--verbose", "-z", "--compress", "-n", "--dry-run", "-u", "--update", "-h", "--human-readable", "-P", "--progress", "--partial", "-c", "--checksum", "-l", "-L", "-p", "-t", "-g", "-o", "-D", "-H", "-A", "-X", "-S", "-W", "-x", "-q", "--quiet", "-i", "--itemize-changes", "--stats", "--delete", "--delete-before", "--delete-during", "--delete-delay", "--delete-after", "--delete-excluded", "--delete-missing-args", "--del", "--remove-source-files", "--remove-sent-files", "--existing", "--ignore-existing", "-b", "--backup", "--inplace", "--append", "-R", "--relative", "--no-implied-dirs", "--mkpath", "--numeric-ids", "-0", "--from0", "-s", "--protect-args", "-4", "-6", "--force", "--ignore-errors", "-k", "-K", "--safe-links", "--copy-links", "--times", "--perms", "--owner", "--group", "--devices", "--specials", "--links"],
});

const rsync: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, RSYNC_FLAGS);
  const { hosts, dynamic } = remoteHosts(parsed.positionals);
  // -e names the program that carries the connection; it runs on this machine.
  const shells = optionValues(parsed, "-e", "--rsh").map(rsyncShell);
  const ambiguous = shells.some((shell) => shell.reroutes);
  const targets: TargetDraft[] = hosts.map((host) => ({ kind: "ssh-host", value: host, source: "command", ...(ambiguous ? { ambiguous: true } : {}) }));
  if (dynamic) targets.push({ kind: "ssh-host", value: null, source: "command" });
  const base = { family: "ssh" as const, infrastructure: hosts.length > 0 || dynamic, targets, resources: shown(parsed.positionals) };
  if (option(parsed, "--rsync-path") !== undefined || optionValues(parsed, "-M", "--remote-option").length) return unknown("rsync", "--rsync-path runs a command on the remote host.", base);
  const problem = shells.find((shell) => shell.problem !== null)?.problem;
  if (problem) return unknown("rsync -e", problem, base);
  if ((hasLetter(parsed, "n", "--dry-run")) && parsed.dynamic.length === 0) return read("rsync (dry run)", base);
  // --del is rsync's own alias for --delete-during; any start of these
  // names reads as them (see parseArgs).
  if ([...parsed.options.keys()].some((name) => /^--del(?:ete|$)|^--remove-(?:source|sent)-files$/.test(name))) {
    return destroy("rsync --delete", "--delete removes files at the destination that the source does not have.", base);
  }
  const destination = parsed.positionals[parsed.positionals.length - 1];
  const destinationPath = destination ? destination.value.replace(/^[^/]*?::?/, "") : "";
  const sources = parsed.positionals.slice(0, -1).map((word) => word.dynamic ? word : { ...word, value: word.value.replace(/^[^/]*?::?/, "") });
  // A source ending in / is copied as its contents.
  const lands = destination ? landing({ ...destination, value: destinationPath }, sources, (word) => word.value.endsWith("/") || folderContents(word)) : null;
  return withCarried({ ...base, risk: (destination && writeRisk(destinationPath) === "destructive") || lands ? "destructive" : "mutating", operation: "rsync", writes: true,
    ...(lands ? { reasons: lands.reasons } : {}),
    impact: "Copies files, replacing files with the same names at the destination." }, carried("copies", sources));
};

const sftp: ToolHandler = (input) => {
  const words = input.args.filter((word) => !word.value.startsWith("-"));
  const host = words[words.length - 1];
  return unknown("sftp", "sftp is interactive; Glyph cannot see what it transfers.", { family: "ssh", infrastructure: true,
    targets: [{ kind: "ssh-host", value: host && !host.dynamic ? sshHost(host.value.replace(/:.*$/, "")) : null, source: "command" }] });
};

const sshCopyId: ToolHandler = (input) => {
  const words = input.args.filter((word) => !word.value.startsWith("-"));
  const host = words[words.length - 1];
  return change("ssh-copy-id", { family: "ssh", infrastructure: true, targets: [{ kind: "ssh-host", value: host && !host.dynamic ? sshHost(host.value) : null, source: "command" }],
    impact: "Adds your key to the host’s authorized keys." });
};

const sshfs: ToolHandler = (input) => {
  const { hosts, dynamic } = remoteHosts(nonOptions(input.args));
  return change("sshfs", { family: "ssh", infrastructure: true, targets: [...hosts.map((host) => ({ kind: "ssh-host" as const, value: host, source: "command" as const })), ...(dynamic ? [{ kind: "ssh-host" as const, value: null, source: "command" as const }] : [])],
    impact: "Mounts a remote folder on this machine." });
};

/* ── Git and GitHub ─────────────────────────────────────────────────────── */

const GIT_GLOBAL = flags({
  values: ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env", "--exec-path", "--list-cmds"],
  booleans: ["--no-pager", "-P", "--paginate", "-p", "--bare", "--no-replace-objects", "--literal-pathspecs", "--glob-pathspecs", "--noglob-pathspecs", "--icase-pathspecs", "--no-optional-locks", "--version", "--help", "-h", "--html-path", "--man-path", "--info-path", "--no-advice", "--no-lazy-fetch"],
});

const GIT_READ = new Set([
  "status", "log", "diff", "show", "blame", "annotate", "shortlog", "describe", "rev-parse", "rev-list", "ls-files", "ls-tree",
  "cat-file", "grep", "whatchanged", "show-ref", "show-branch", "for-each-ref", "name-rev", "merge-base", "cherry",
  "count-objects", "fsck", "verify-commit", "verify-tag", "verify-pack", "check-ignore", "check-attr", "check-ref-format",
  "check-mailmap", "var", "help", "version", "range-diff", "request-pull", "diff-tree", "diff-files", "diff-index", "get-tar-commit-id",
]);
const GIT_MUTATING = new Set([
  "add", "commit", "mv", "merge", "rebase", "cherry-pick", "revert", "am", "apply", "pull", "fetch", "init", "clone",
  "gc", "repack", "notes", "bisect", "update-index", "symbolic-ref", "replace", "maintenance", "format-patch", "bundle",
  "sparse-checkout", "commit-tree", "mktree", "hash-object", "read-tree", "write-tree", "fast-import", "pack-refs",
  "rerere", "mergetool-dry", "citool-dry", "restore-staged", "unpack-objects", "prune-packed", "checkout-index", "merge-file",
]);

/** git config keys that only hold data: setting one runs nothing later. */
const GIT_CONFIG_DATA = new Set([
  "user.name", "user.email", "init.defaultbranch", "pull.rebase", "pull.ff", "push.default", "push.autosetupremote",
  "fetch.prune", "rebase.autostash", "color.ui", "merge.conflictstyle", "core.autocrlf",
]);

/** Options that choose the program git runs for the other side of a
 *  connection, or configuration and templates that can run programs. */
const GIT_REMOTE_PROGRAM = ["--upload-pack", "--receive-pack", "--exec", "--config", "--template"];
const GIT_REMOTE_VERBS = new Set(["fetch", "pull", "clone", "ls-remote", "push", "archive"]);
const GIT_OUTPUT_VERBS = new Set(["diff", "log", "show", "whatchanged", "range-diff", "diff-tree", "diff-files", "diff-index", "format-patch"]);

const gitHandler: ToolHandler = (input) => {
  const head = parseArgs(input.args, GIT_GLOBAL, { commandAfter: 0 });
  const folderOption = option(head, "-C", "--work-tree", "--git-dir");
  const folder = folderOption !== undefined ? { path: folderOption, moves: false } : undefined;
  if (hasOption(head, "-c", "--config-env", "--exec-path")) return unknown("git -c", "git -c and --exec-path can make git run other programs.", { family: "git", folder });
  if (hasOption(head, "--git-dir")) return unknown("git --git-dir", "--git-dir points git at another repository, whose configuration can run programs.", { family: "git", folder });
  if (head.unknown.length) return unknown("git", `git option ${head.unknown[0].name} is not one Glyph knows.`, { family: "git", folder });
  const verbWord = head.rest[0];
  if (!verbWord) return read("git", { family: "git", folder });
  if (verbWord.dynamic) return unknown("git", "The git subcommand is chosen when the command runs.", { family: "git", folder });
  const verb = verbWord.value;
  const args = head.rest.slice(1);
  const argv = values(args);
  const positional = nonOptions(args).filter((word) => word.value !== "-");
  const sub = positional[0]?.value;
  const operation = `git ${verb}`;
  const base = { family: "git" as const, folder, resources: shown(positional) };
  const has = (...names: string[]) => argv.some((value) => names.includes(value) || names.some((name) => name.startsWith("--") && value.startsWith(`${name}=`)));
  // git takes any unambiguous start of a long option (--har for --hard):
  // options that make a command worse are read that way too, options that
  // make it safer (--dry-run, --list) only in full.
  const hasLong = (...names: string[]) => argv.some((value) => longOptionName(value, names) !== undefined);
  const letter = (letters: string) => argv.some((value) => /^-[a-zA-Z]+$/.test(value) && [...letters].some((l) => value.includes(l)));
  const literal = args.every((word) => !word.dynamic);
  if (GIT_REMOTE_VERBS.has(verb) && (hasLong(...GIT_REMOTE_PROGRAM) || (verb === "clone" && argv.some((value) => /^-[cu]/.test(value) && !value.startsWith("--"))))) {
    return unknown(operation, `git ${verb} is told which program to run for the remote side, or given configuration that can run programs.`, base);
  }
  // A template folder's hooks run on the next commit, checkout or merge.
  if (verb === "init" && hasLong("--template")) return unknown(operation, "git init --template copies hooks from that folder, and they run on the next commit, checkout or merge.", base);
  if (verb === "grep" && (hasLong("--open-files-in-pager") || argv.some((value) => /^-[a-zA-Z]*O/.test(value)))) {
    return unknown(operation, "git grep -O opens the matches with another program.", base);
  }
  if (GIT_OUTPUT_VERBS.has(verb)) {
    const outputs = optionWords(args, verb === "format-patch" ? ["-o"] : [], verb === "format-patch" ? ["--output", "--output-directory"] : ["--output"]);
    if (outputs.length) return writerVerdict(operation, outputs, "mutating", { ...base, family: "git" });
  }
  if (verb === "rebase") {
    const commands = optionWords(args, ["-x"], ["--exec"]);
    if (commands.some((word) => word.dynamic)) return unknown(operation, "git rebase --exec runs a command built when it runs.", base);
    for (const command of commands) input.nestedText(command.value);
  }
  if (verb === "bisect" && sub === "run") {
    const rest = args.slice(args.findIndex((word) => word.value === "run") + 1);
    if (!rest.length) return unknown(`${operation} run`, "git bisect run has no command Glyph can read.", base);
    input.nestedWords(rest);
    return change(`${operation} run`, base);
  }
  if (verb === "send-email" && hasLong("--to-cmd", "--cc-cmd", "--header-cmd", "--sendmail-cmd", "--smtp-server")) {
    return unknown(operation, "git send-email is told to run another program.", { ...base, infrastructure: true });
  }
  switch (verb) {
    case "push": {
      if ((has("--dry-run") || letter("n")) && literal) return read(`${operation} --dry-run`, { ...base, infrastructure: true });
      const forced = hasLong("--force", "--force-with-lease", "--force-if-includes", "--delete", "--mirror", "--prune") || letter("fd") || positional.slice(1).some((word) => /^[+:]/.test(word.value));
      return forced
        ? destroy(operation, "A forced or deleting push can overwrite or remove commits and branches on the remote.", { ...base, family: "git", infrastructure: true, impact: "Rewrites or deletes history on the remote repository." })
        : change(operation, { ...base, family: "git", infrastructure: true, impact: "Publishes commits to the remote repository, which can start CI or deployments." });
    }
    case "reset":
      return hasLong("--hard", "--merge", "--keep")
        ? destroy(`${operation} --hard`, "git reset --hard discards uncommitted changes.", base)
        : change(operation, base);
    case "clean":
      if ((has("--dry-run") || letter("n")) && literal) return read(`${operation} --dry-run`, base);
      return letter("f") || hasLong("--force") ? destroy(operation, "git clean -f deletes untracked files.", base) : change(operation, base);
    case "checkout": {
      if (hasLong("--force") || letter("f") || argv.includes("--") || positional.some((word) => word.value === "." || word.value.includes("/") || /\.[a-z0-9]+$/i.test(word.value))) {
        return destroy(operation, "Checking out paths or forcing a checkout discards uncommitted changes.", base);
      }
      return change(operation, base);
    }
    case "switch":
      return hasLong("--discard-changes", "--force") || letter("fC")
        ? destroy(operation, "It discards uncommitted changes or resets a branch.", base) : change(operation, base);
    case "restore":
      return has("--staged") && !hasLong("--worktree") && !letter("W")
        ? change(`${operation} --staged`, base)
        : destroy(operation, "git restore discards uncommitted changes in the working tree.", base);
    case "rm":
      return hasLong("--force") || letter("f") ? destroy(operation, "git rm -f deletes files with uncommitted changes.", base) : change(operation, { ...base, writes: true });
    case "branch":
      if (letter("D") || (hasLong("--delete") && (hasLong("--force") || letter("f")))) return destroy(`${operation} -D`, "It deletes branches that may not be merged.", base);
      if (letter("dmMcC") || hasLong("--delete", "--move", "--copy", "--set-upstream-to", "--unset-upstream", "--edit-description") || letter("u")) return change(operation, base);
      return positional.length && !has("--list", "--contains", "--merged", "--no-merged", "--points-at") && !letter("l") ? change(operation, base) : read(operation, base);
    case "tag":
      if (letter("d") || hasLong("--delete")) return change(`${operation} -d`, base);
      return positional.length && !has("--list", "--contains", "--points-at", "--merged", "--no-merged", "--verify") && !letter("lnv") ? change(operation, base) : read(operation, base);
    case "remote":
      return !sub || sub === "show" || sub === "get-url" || (argv.length === 1 && letter("v")) ? read(operation, base) : change(`${operation} ${sub}`, base);
    case "config": {
      const listing = has("--list", "--get", "--get-all", "--get-regexp", "--get-urlmatch", "--show-origin", "--show-scope") || letter("l") || sub === "list" || sub === "get";
      const credential = positional.some((word) => /credential|token|password|url/i.test(word.value));
      if (listing || (positional.length === 1 && !has("--unset", "--unset-all", "--add", "--replace-all", "--remove-section", "--rename-section", "--edit") && !letter("e"))) {
        return read(operation, { ...base, sensitive: listing && !positional.length || credential ? "secrets" : null,
          reasons: listing && !positional.length || credential ? ["Git configuration can contain credentials in remote URLs or helpers."] : [] });
      }
      if (hasLong("--edit") || letter("e") || sub === "edit") return unknown(operation, "It opens Git’s configuration in an editor, where any setting can change.", base);
      if (has("--unset", "--unset-all", "--remove-section") || sub === "unset" || sub === "remove-section") return change(operation, { ...base, impact: "Removes Git settings." });
      // Many keys name a program Git runs later: core.pager, core.fsmonitor,
      // core.sshCommand, core.hooksPath, diff.external, alias.*.
      const keyWord = sub === "set" || sub === "rename-section" ? positional[1] : positional[0];
      const key = lit(keyWord)?.toLowerCase();
      if (key && literal && GIT_CONFIG_DATA.has(key)) return change(operation, { ...base, impact: "Changes a Git setting." });
      return unknown(operation, `Setting ${key ?? "a key chosen when the command runs"} can make Git run a program later.`, { ...base, impact: "Changes Git settings, including programs Git may run later." });
    }
    case "stash":
      if (!sub || sub === "push" || sub === "save" || sub === "pop" || sub === "apply" || sub === "branch" || sub === "create" || sub === "store") return change(`${operation}${sub ? ` ${sub}` : ""}`, base);
      if (sub === "list" || sub === "show") return read(`${operation} ${sub}`, base);
      if (sub === "drop" || sub === "clear") return destroy(`${operation} ${sub}`, "It deletes stashed changes.", base);
      return unknown(`${operation} ${sub}`, `git stash ${sub} is not an action Glyph knows.`, base);
    case "worktree":
      if (sub === "list") return read(`${operation} list`, base);
      if (sub === "remove") return destroy(`${operation} remove`, "It deletes a working tree folder.", base);
      return change(`${operation}${sub ? ` ${sub}` : ""}`, base);
    case "submodule":
      if (!sub || sub === "status" || sub === "summary") return read(operation, base);
      if (sub === "foreach") return unknown(`${operation} foreach`, "git submodule foreach runs a command in every submodule.", base);
      return change(`${operation} ${sub}`, base);
    case "reflog":
      if (sub === "expire" || sub === "delete") return destroy(`${operation} ${sub}`, "It deletes reflog entries that protect lost commits.", base);
      return read(operation, base);
    case "prune":
      return has("--dry-run") || letter("n") ? read(`${operation} --dry-run`, base) : destroy(operation, "git prune deletes unreachable commits.", base);
    case "update-ref":
      return letter("d") ? destroy(`${operation} -d`, "It deletes a reference.", base) : change(operation, base);
    case "filter-branch": case "filter-repo":
      return destroy(operation, "It rewrites the repository’s history.", base);
    case "archive": {
      const outputs = optionWords(args, ["-o"], ["--output"]);
      return outputs.length ? writerVerdict(operation, outputs, "mutating", { ...base, family: "git" }) : read(operation, base);
    }
    case "ls-remote":
      return read(operation, { ...base, infrastructure: true });
    case "lfs":
      return !sub || /^(?:ls-files|status|env|version|track|locks|logs|fsck)$/.test(sub) && sub !== "track" ? read(`${operation}${sub ? ` ${sub}` : ""}`, base) : change(`${operation} ${sub}`, base);
    case "send-email":
      return change(operation, { ...base, infrastructure: true, impact: "Sends email." });
    case "credential": case "credential-store": case "credential-cache": case "credential-osxkeychain": case "credential-manager":
      return unknown(operation, "git credential reads or stores credentials.", { ...base, sensitive: "secrets" });
    case "difftool": case "mergetool": case "daemon": case "instaweb": case "http-backend": case "shell": case "upload-pack": case "receive-pack": case "web--browse":
      return unknown(operation, `git ${verb} runs other programs or serves the repository.`, base);
    default:
      if (GIT_READ.has(verb)) return read(operation, base);
      if (GIT_MUTATING.has(verb)) return change(operation, { ...base, family: "git" });
      return unknown(operation, `git ${verb} is an alias, an extension or a subcommand Glyph does not know.`, base);
  }
};

const GH_FLAGS = flags({ values: ["-R", "--repo", "--hostname", "-X", "--method", "-f", "--field", "-F", "--raw-field", "--input", "-H", "--header", "-q", "--jq", "-t", "--template", "--cache", "-p", "--preview"], booleans: ["--paginate", "--slurp", "-i", "--include", "--silent", "--verbose", "--show-token", "-t"] });

const gh: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, GH_FLAGS);
  const positionals = parsed.positionals;
  const group = lit(positionals[0]);
  const verb = lit(positionals[1]);
  const base = { family: "git" as const, infrastructure: true, resources: shown(positionals.slice(2), 3) };
  if (!group) return positionals.length ? unknown("gh", "The gh command is chosen when it runs.", base) : read("gh", { ...base, infrastructure: false });
  const operation = `gh ${group}${verb ? ` ${verb}` : ""}`;
  if (group === "api") {
    const method = (option(parsed, "-X", "--method") ?? (hasOption(parsed, "-f", "--field", "-F", "--raw-field", "--input") ? "POST" : "GET"))?.toUpperCase() ?? null;
    if (method === "GET" || method === "HEAD") return read("gh api", base);
    if (method === "DELETE") return destroy("gh api", "It sends a DELETE request to GitHub.", { ...base, family: "git" });
    return method ? change("gh api", { ...base, family: "git", impact: `Sends a ${method} request to the GitHub API.` }) : unknown("gh api", "The request method is chosen when it runs.", base);
  }
  if (group === "auth") {
    if (verb === "token" || (verb === "status" && hasOption(parsed, "--show-token", "-t"))) return read(operation, { ...base, infrastructure: false, sensitive: "secrets", reasons: ["It prints a GitHub token."] });
    if (verb === "status") return read(operation, { ...base, infrastructure: false });
    return change(operation, { ...base, family: "git", infrastructure: false, impact: "Changes stored GitHub credentials." });
  }
  if (group === "status" || group === "search" || group === "browse" || group === "help" || group === "version" || group === "completion") return read(`gh ${group}`, { ...base, infrastructure: group !== "help" && group !== "version" && group !== "completion" });
  if (group === "extension" || group === "ext") return verb === "list" || verb === "ls" ? read(operation, base) : unknown(operation, "gh extensions are programs Glyph cannot read.", base);
  if (group === "codespace" || group === "cs") {
    if (verb && /^(?:ssh|code|cp|jupyter|ports)$/.test(verb)) return unknown(operation, "It connects to a codespace; Glyph cannot see what runs there.", base);
  }
  if (group === "repo" && (verb === "clone")) return change(operation, { ...base, family: "git", infrastructure: false, writes: true });
  if (group === "pr" && verb === "checkout") return change(operation, { ...base, family: "git", infrastructure: false });
  if (group === "release" && verb === "download" || group === "run" && verb === "download") return change(operation, { ...base, family: "git", infrastructure: false, writes: true });
  if (!verb) return unknown(operation, `gh ${group} is an alias or a command Glyph does not know.`, base);
  // Programs gh runs later, as GH_EDITOR, GH_PAGER and GH_BROWSER do, and gh
  // aliases, which --shell makes shell commands (Phase 12 audit).
  if (group === "config" && verb === "set" && (positionals[2]?.dynamic || /^(?:editor|pager|browser)$/.test(positionals[2]?.value ?? ""))) {
    return unknown(operation, "It sets the program gh runs later to edit, page or open links.", { ...base, infrastructure: false });
  }
  if (group === "alias" && (verb === "set" || verb === "import")) return unknown(operation, "It defines a gh alias, which can run a shell command whenever it is used.", { ...base, infrastructure: false });
  const known = new Set(["pr", "issue", "repo", "release", "run", "workflow", "cache", "gist", "label", "codespace", "cs", "secret", "variable", "config", "ssh-key", "gpg-key", "project", "ruleset", "org", "attestation", "alias"]);
  if (!known.has(group)) return unknown(operation, `gh ${group} is an alias or an extension Glyph cannot read.`, base);
  if (/^(?:list|ls|view|status|diff|checks|watch|get|field-list|item-list|check)$/.test(verb)) return read(operation, { ...base, infrastructure: group !== "config" && group !== "alias" });
  if (/^(?:delete|rm|delete-asset|remove)$/.test(verb)) return destroy(operation, `${operation} deletes it on GitHub.`, { ...base, family: "git" });
  return change(operation, { ...base, family: "git", infrastructure: group !== "config" && group !== "alias" });
};

/* ── Network clients ────────────────────────────────────────────────────── */

/** Options whose value is a file curl writes on this machine. */
const CURL_OUTPUT_SHORT = ["-o", "-D", "-c"];
const CURL_OUTPUT_LONG = ["--output", "--dump-header", "--cookie-jar", "--trace", "--trace-ascii", "--stderr", "--libcurl", "--etag-save", "--hsts", "--alt-svc", "--output-dir"];

/** The file -O saves: the last part of the URL's path. */
function remoteName(url: ShellWord): ShellWord {
  if (url.dynamic) return url;
  const path = url.value.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "").replace(/[?#].*$/, "");
  return { ...url, value: path.slice(path.lastIndexOf("/") + 1) || "index.html" };
}

const CURL = flags({
  values: ["-D", "--dump-header", "--trace", "--trace-ascii", "--stderr", "--libcurl", "--etag-save", "--etag-compare", "--hsts", "--alt-svc", "-X", "--request", "-d", "--data", "--data-raw", "--data-binary", "--data-urlencode", "--data-ascii", "--json", "-F", "--form", "--form-string", "-T", "--upload-file", "-o", "--output", "-H", "--header", "-u", "--user", "-A", "--user-agent", "-e", "--referer", "-b", "--cookie", "-c", "--cookie-jar", "-K", "--config", "--url", "-x", "--proxy", "-m", "--max-time", "--connect-timeout", "-w", "--write-out", "-r", "--range", "--retry", "-E", "--cert", "--key", "--cacert", "--resolve", "--connect-to", "-Y", "-y", "-z", "--limit-rate", "--max-redirs", "--oauth2-bearer", "--aws-sigv4", "--interface", "--dns-servers", "--output-dir", "--variable", "--expand-url", "--expand-data", "--expand-header", "--url-query", "--proxy-header", "--netrc-file", "--unix-socket", "--abstract-unix-socket"],
  booleans: ["-s", "--silent", "-S", "--show-error", "-L", "--location", "-k", "--insecure", "-i", "--include", "-I", "--head", "-v", "--verbose", "-f", "--fail", "--fail-with-body", "-g", "--globoff", "-G", "--get", "-O", "--remote-name", "-J", "--remote-header-name", "-N", "--no-buffer", "--compressed", "--http1.1", "--http2", "--http3", "-#", "--progress-bar", "-4", "-6", "--create-dirs", "--remote-name-all", "-Z", "--parallel", "--no-progress-meter", "-q", "--disable"],
});

const curl: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, CURL);
  const urls = [...parsed.positionals, ...optionValues(parsed, "--url").map((value) => ({ value: value ?? "", dynamic: value === null, splittable: false, quoted: false }))];
  const base = { family: "network" as const, resources: shown(urls, 3) };
  if (hasOption(parsed, "-K", "--config")) return unknown("curl -K", "curl reads more options from a file Glyph cannot see.", base);
  const sendsData = hasOption(parsed, "-d", "--data", "--data-raw", "--data-binary", "--data-urlencode", "--data-ascii", "--json", "-F", "--form", "--form-string");
  const upload = hasOption(parsed, "-T", "--upload-file");
  const explicit = option(parsed, "-X", "--request");
  const method = explicit === null ? null : (explicit ?? (upload ? "PUT" : sendsData && !hasOption(parsed, "-G", "--get") ? "POST" : hasOption(parsed, "-I", "--head") ? "HEAD" : "GET")).toUpperCase();
  const outputs = optionWords(input.args, CURL_OUTPUT_SHORT, CURL_OUTPUT_LONG);
  if (hasOption(parsed, "-O", "--remote-name", "--remote-name-all")) {
    const folder = optionWords(input.args, [], ["--output-dir"])[0];
    for (const url of urls) {
      const name = remoteName(url);
      outputs.push(folder ? { ...name, value: `${folder.value}/${name.value}`, dynamic: name.dynamic || folder.dynamic, home: folder.home } : name);
    }
  }
  const writesLocal = outputs.length > 0;
  // A file sent with the request: -T file, -d @file, --data-urlencode and
  // --url-query name@file, -H @file, --variable name@file, -F name=@file.
  // null: a value built when the command runs, which could name one.
  const fileIn = (pattern: RegExp) => (value: string | null): string | null | undefined => value === null ? null : pattern.exec(value)?.[1];
  const sent = [...optionValues(parsed, "-T", "--upload-file"),
    ...optionValues(parsed, "-d", "--data", "--data-binary", "--data-ascii", "--json").map(fileIn(/^@(.+)$/)),
    ...optionValues(parsed, "--data-urlencode", "--url-query").map(fileIn(/^\+?[^=@]*@(.+)$/)),
    ...optionValues(parsed, "-H", "--header", "--proxy-header").map(fileIn(/^@(.+)$/)),
    ...optionValues(parsed, "--variable").map(fileIn(/^%?[^=@]*@(.+)$/)),
    ...optionValues(parsed, "-F", "--form").map(fileIn(/^[^=]*=[@<]([^;]+)/))].filter((value) => value !== undefined) as (string | null)[];
  const sendsSecret = sent.some((value) => value !== null && sensitiveReadPath(value));
  // --variable %NAME imports an environment variable that --expand-… can send.
  const credentials = hasOption(parsed, "-u", "--user", "--oauth2-bearer", "--netrc-file")
    || optionValues(parsed, "-H", "--header").some((value) => value === null || /^\s*(?:authorization|x-api-key|cookie|x-auth-token)\s*:/i.test(value))
    || optionValues(parsed, "-b", "--cookie").some((value) => value === null || !value.includes("="))
    || optionValues(parsed, "--variable").some((value) => value === null || value.startsWith("%"));
  const extra = { writes: writesLocal, sensitive: credentials || sendsSecret ? "secrets" as SensitiveKind : null,
    reasons: [...(credentials ? ["The command carries credentials."] : []), ...(sendsSecret ? ["It sends a file that can contain credentials."] : [])] };
  if (method === null) return unknown("curl", "The request method is chosen when the command runs.", { ...base, ...extra, infrastructure: true });
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    // A GET that carries a file sends it as surely as a POST does.
    if (sent.length) return change(`curl ${method}`, { ...base, ...extra, infrastructure: true, impact: "Sends a file from this machine to the server." });
    if (!writesLocal) return read(`curl ${method}`, { ...base, ...extra });
    const written = writerVerdict(`curl ${method}`, outputs, "mutating", { ...base, family: "network", impact: "Downloads to a file on this machine." });
    return { ...written, sensitive: extra.sensitive, reasons: [...extra.reasons, ...(written.reasons ?? [])] };
  }
  if (method === "DELETE") return destroy("curl DELETE", "It sends a DELETE request.", { ...base, ...extra, infrastructure: true });
  if (/^(?:POST|PUT|PATCH)$/.test(method)) return change(`curl ${method}`, { ...base, ...extra, infrastructure: true, impact: `Sends a ${method} request that can change data on the server.` });
  return unknown(`curl ${method}`, `curl ${method} is not a request method Glyph can classify.`, { ...base, ...extra, infrastructure: true });
};

const wget: ToolHandler = (input) => {
  if (input.args.some((word) => !word.dynamic && longOptionName(word.value, ["--use-askpass"]) !== undefined)) {
    return unknown("wget", "wget --use-askpass runs another program to ask for the password.", { family: "network", resources: shown(nonOptions(input.args), 3) });
  }
  // -i FILE fetches each line of FILE as a link: the log and the servers
  // named see the lines.
  const lists = optionWords(input.args, ["-i"], ["--input-file"]).filter((word) => word.dynamic || word.value !== "-");
  return withCarried(wgetRequest(input), lists.length ? readerVerdict("cat", lists) : {});
};

function wgetRequest(input: ToolInput): ToolVerdict {
  const argv = values(input.args);
  const base = { family: "network" as const, resources: shown(nonOptions(input.args), 3) };
  if (argv.some((value) => value === "-e" || /^-[a-zA-Z]*e$/.test(value) || value.startsWith("--execute") || value.startsWith("--config") || /^-e./.test(value))) {
    return unknown("wget", "wget -e and --config run settings Glyph cannot read, including where files go.", base);
  }
  if (argv.some((value) => /^--(?:post-data|post-file|body-data|body-file)/.test(value))) return change("wget POST", { ...base, infrastructure: true, impact: "Sends data to the server." });
  const method = argv.find((value) => value.startsWith("--method="))?.slice(9).toUpperCase();
  if (method === "DELETE") return destroy("wget DELETE", "It sends a DELETE request.", { ...base, infrastructure: true });
  if (method && method !== "GET" && method !== "HEAD") return change(`wget ${method}`, { ...base, infrastructure: true });
  const toStdout = argv.some((value, index) => /^-[a-zA-Z]*O-$/.test(value) || (/^-[a-zA-Z]*O$/.test(value) && argv[index + 1] === "-") || value === "--output-document=-");
  if (argv.includes("--spider") || toStdout) return read("wget", base);
  const outputs = optionWords(input.args, ["-O", "-o", "-a"], ["--output-document", "--output-file", "--append-output", "--save-cookies"]);
  const folder = optionWords(input.args, ["-P"], ["--directory-prefix"])[0];
  if (!optionWords(input.args, ["-O"], ["--output-document"]).length) {
    const urls = input.args.filter((word, index) => (word.dynamic || /^[a-z][a-z0-9+.-]*:\/\//i.test(word.value)) && !/^-/.test(input.args[index - 1]?.value ?? ""));
    for (const url of urls) {
      const name = remoteName(url);
      outputs.push(folder ? { ...name, value: `${folder.value}/${name.value}`, dynamic: name.dynamic || folder.dynamic, home: folder.home } : name);
    }
  }
  if (folder) outputs.push(folder);
  return writerVerdict("wget", outputs, "mutating", { ...base, impact: "Downloads files to this machine." });
}

const httpie: ToolHandler = (input) => {
  const words = nonOptions(input.args).map((word) => word.value);
  const method = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/i.test(words[0] ?? "") ? words[0].toUpperCase() : words.slice(1).some((item) => /^[^=:]+(?::?=|@|=@|:=@)/.test(item)) ? "POST" : "GET";
  const base = { family: "network" as const, resources: shown(nonOptions(input.args), 2) };
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return read(`${input.program} ${method}`, base);
  if (method === "DELETE") return destroy(`${input.program} DELETE`, "It sends a DELETE request.", { ...base, infrastructure: true });
  return change(`${input.program} ${method}`, { ...base, infrastructure: true });
};

const rawNetwork: ToolHandler = (input) => unknown(input.program, `${input.program} opens raw network connections; Glyph cannot see what is sent.`, { family: "network", infrastructure: true });

/* ── Databases ──────────────────────────────────────────────────────────── */

function databaseTarget(host: string | null | undefined): TargetDraft {
  return { kind: "other", scope: "database", value: host || null, source: "command" };
}

function hostFromUri(value: string): string | null {
  const uri = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^/:?,]+)/i.exec(value);
  if (uri) return uri[1];
  const conninfo = /(?:^|\s)host\s*=\s*'?([^\s']+)/.exec(value);
  return conninfo ? conninfo[1] : null;
}

function sqlVerdict(program: string, sql: string[] | null, host: TargetDraft, extra: Partial<ToolVerdict> = {}): ToolVerdict {
  const base = { family: "database" as const, infrastructure: true, targets: [host], selectors: [{ kind: "database-host" as const, value: host.value }], ...extra };
  if (!sql) return unknown(program, "The SQL is built when the command runs.", base);
  let risk: CommandRisk = "read-only";
  const reasons: string[] = [];
  for (const statement of sql) {
    const verdict = classifySql(statement);
    risk = worse(risk, verdict.risk);
    reasons.push(verdict.reason);
  }
  const secrets = extra.sensitive === "secrets";
  return { ...base, risk, operation: `${program} query`, sensitive: secrets ? "secrets" : "data",
    reasons: [...new Set(reasons), ...(secrets ? ["The command carries a password."] : []), "Query results can contain customer data."] };
}

const PSQL = flags({
  values: ["-c", "--command", "-d", "--dbname", "-f", "--file", "-h", "--host", "-p", "--port", "-U", "--username", "-v", "--set", "--variable", "-o", "--output", "-L", "--log-file", "-P", "--pset", "-F", "--field-separator", "-R", "--record-separator", "-T", "--table-attr"],
  booleans: ["-A", "--no-align", "-a", "--echo-all", "-b", "--echo-errors", "-e", "--echo-queries", "-E", "--echo-hidden", "-n", "--no-readline", "-q", "--quiet", "-s", "--single-step", "-S", "--single-line", "-t", "--tuples-only", "-x", "--expanded", "-X", "--no-psqlrc", "-w", "--no-password", "-W", "--password", "-1", "--single-transaction", "--csv", "-H", "--html", "-l", "--list", "-V", "--version", "-?", "--help", "-z", "-0"],
});

const psql: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, PSQL);
  const positionalDb = lit(parsed.positionals[0]) ?? "";
  const host = option(parsed, "-h", "--host") ?? hostFromUri(option(parsed, "-d", "--dbname") ?? "") ?? hostFromUri(positionalDb) ?? (input.env.has("PGHOST") ? lit(input.env.get("PGHOST")) : undefined);
  const target = databaseTarget(host);
  if (hasOption(parsed, "-V", "--version", "-?", "--help")) return read("psql --version", { family: "database" });
  if (hasOption(parsed, "-l", "--list") && !hasOption(parsed, "-c", "--command", "-f", "--file")) return read("psql --list", { family: "database", infrastructure: true, targets: [target] });
  if (hasOption(parsed, "-f", "--file")) return unknown("psql -f", "It runs SQL from a file Glyph cannot read.", { family: "database", infrastructure: true, targets: [target] });
  const commands = optionValues(parsed, "-c", "--command");
  const extra = option(parsed, "-o", "--output") !== undefined ? { writes: true } : {};
  if (commands.length) return sqlVerdict("psql", commands.some((value) => value === null) ? null : commands as string[], target, extra);
  if (input.stdin.script !== null) return sqlVerdict("psql", [input.stdin.script], target, extra);
  return unknown("psql", input.stdin.piped ? "It runs SQL from its input, which Glyph cannot see." : "It opens an interactive database session.", { family: "database", infrastructure: true, targets: [target] });
};

const MYSQL = flags({
  values: ["-e", "--execute", "-h", "--host", "-D", "--database", "-u", "--user", "-P", "--port", "-S", "--socket", "--defaults-file", "--defaults-extra-file", "--login-path", "--protocol", "--ssl-ca", "--ssl-cert", "--ssl-key", "--init-command", "--default-character-set"],
  booleans: ["-B", "--batch", "-N", "--skip-column-names", "-s", "--silent", "-t", "--table", "-v", "--verbose", "-E", "--vertical", "-X", "--xml", "-H", "--html", "-r", "--raw", "-A", "--no-auto-rehash", "-f", "--force", "-q", "--quick", "-n", "--unbuffered", "-V", "--version", "-?", "--help", "-p", "--password", "--ssl", "-C", "--compress"],
});

const mysql: ToolHandler = (input) => {
  // -pSECRET attaches the password; read it as -p and remember the secret.
  const inlinePassword = input.args.some((word) => /^-p./.test(word.value) || /^--password=./.test(word.value));
  const parsed = parseArgs(input.args.map((word) => /^-p./.test(word.value) ? { ...word, value: "-p" } : word), MYSQL);
  const host = option(parsed, "-h", "--host") ?? (input.env.has("MYSQL_HOST") ? lit(input.env.get("MYSQL_HOST")) : undefined);
  const target = databaseTarget(host);
  if (hasOption(parsed, "-V", "--version", "-?", "--help")) return read(`${input.program} --version`, { family: "database" });
  if (hasOption(parsed, "--init-command")) return unknown(input.program, "--init-command runs SQL Glyph does not classify.", { family: "database", infrastructure: true, targets: [target] });
  const commands = optionValues(parsed, "-e", "--execute");
  const extra = inlinePassword ? { sensitive: "secrets" as SensitiveKind } : {};
  if (commands.length) return sqlVerdict(input.program, commands.some((value) => value === null) ? null : commands as string[], target, extra);
  if (input.stdin.script !== null) return sqlVerdict(input.program, [input.stdin.script], target, extra);
  return unknown(input.program, input.stdin.piped ? "It runs SQL from its input, which Glyph cannot see." : "It opens an interactive database session.", { family: "database", infrastructure: true, targets: [target] });
};

/* sqlite3's dot commands by what they do to this machine. sqlite3 takes the
   start of a name (.sy for .system), so a word that starts several counts
   as each of them; a word that starts none is unknown. */
const SQLITE_DOT_SAFE = new Set(["auth", "bail", "binary", "changes", "check", "crlf", "databases", "dbconfig", "dbinfo", "dump", "echo", "eqp", "exit",
  "expert", "explain", "fullschema", "headers", "help", "indexes", "indices", "intck", "limit", "lint", "mode", "nonce", "nullvalue", "parameter",
  "print", "progress", "prompt", "quit", "recover", "scanstats", "schema", "separator", "sha3sum", "show", "stats", "tables", "timeout", "timer",
  "unmodule", "version", "vfsinfo", "vfslist", "vfsname", "width"]);
/** Run a program, more commands or a library, or move to another folder. */
const SQLITE_DOT_RUNS = new Set(["archive", "ar", "cd", "connection", "excel", "filectrl", "imposter", "load", "read", "selftest", "session", "shell",
  "system", "testctrl", "www"]);
const SQLITE_DOT_WRITES = new Set(["backup", "clone", "iotrace", "log", "once", "open", "output", "save", "trace"]);
const SQLITE_DOT_READS = new Set(["import", "restore"]);
const SQLITE_DOTS = [...SQLITE_DOT_SAFE, ...SQLITE_DOT_RUNS, ...SQLITE_DOT_WRITES, ...SQLITE_DOT_READS];

type MachineEffect = { risk: CommandRisk; reasons: string[]; sensitive: SensitiveKind | null; paths: string[] };

function sqliteDot(line: string): MachineEffect {
  const [word = "", ...args] = line.trim().slice(1).split(/\s+/).map((arg) => arg.replace(/^(['"])([\s\S]*)\1$/, "$2"));
  const candidates = SQLITE_DOTS.includes(word) ? [word] : word ? SQLITE_DOTS.filter((name) => name.startsWith(word)) : [];
  const effect: MachineEffect = { risk: "read-only", reasons: [], sensitive: null, paths: [] };
  const unknownDot = (reason: string): MachineEffect => ({ ...effect, risk: "unknown", reasons: [reason] });
  if (!candidates.length) return unknownDot(`sqlite3 .${word} is not a dot command Glyph knows.`);
  if (candidates.some((name) => SQLITE_DOT_RUNS.has(name))) return unknownDot(`sqlite3 .${word} can run a program or more commands on this machine.`);
  const operands = args.filter((arg) => arg && !arg.startsWith("-"));
  if (operands.some((arg) => arg.startsWith("|"))) return unknownDot(`sqlite3 .${word} pipes to a command on this machine.`);
  if (candidates.some((name) => SQLITE_DOT_WRITES.has(name))) {
    // .once -x and -e open the result in a spreadsheet or an editor.
    if (args.some((arg) => /^-[xe]$/.test(arg))) return unknownDot(`sqlite3 .${word} ${args.find((arg) => /^-[xe]$/.test(arg))} opens another program.`);
    for (const file of operands.filter((arg) => !/^(?:stdout|stderr|off|on)$/.test(arg))) {
      effect.paths.push(file);
      const risk = writeRisk(file);
      if (risk === "read-only") continue;
      effect.risk = worse(effect.risk, risk);
      effect.reasons.push(risk === "destructive" ? `It writes to ${file}, a shell, SSH, credential or system file.` : `It writes to ${file}.`);
    }
  }
  if (candidates.some((name) => SQLITE_DOT_READS.has(name))) {
    effect.risk = worse(effect.risk, "mutating");
    const read = readerVerdict("cat", operands.map((file) => ({ value: file, dynamic: false, splittable: false, quoted: true })));
    if (read.sensitive) { effect.sensitive = read.sensitive; effect.reasons.push(...(read.reasons ?? [])); }
    effect.paths.push(...operands);
  }
  return effect;
}

/** Files SQL makes sqlite3 write: ATTACH creates a database file that is
 *  not there yet, VACUUM INTO writes a copy. */
function sqliteFileWrites(sql: string): string[] {
  const files: string[] = [];
  for (const match of sql.matchAll(/\battach\s+(?:database\s+)?(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)")/gi)) files.push(match[1] ?? match[2]);
  for (const match of sql.matchAll(/\bvacuum\b[^;]*?\binto\s+(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)")/gi)) files.push(match[1] ?? match[2]);
  return files.map((file) => file.replace(/''|""/g, (pair) => pair[0]));
}

const sqlite: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-cmd", "-separator", "-nullvalue", "-init", "-newline", "-vfs", "-maxsize", "-mmap", "-pagecache", "-lookaside"], booleans: ["-batch", "-bail", "-csv", "-header", "-noheader", "-json", "-line", "-list", "-readonly", "-version", "-help", "-echo", "-box", "-table", "-markdown", "-column", "-html", "-ascii", "-quote", "-safe", "-stats", "-memtrace", "-nofollow", "-append", "-deserialize", "-zip", "-interactive"] }));
  if (hasOption(parsed, "-version", "-help")) return read("sqlite3 -version", { family: "database" });
  if (hasOption(parsed, "-init")) return unknown("sqlite3 -init", "It runs SQL from a file Glyph cannot read.", { family: "database" });
  const sql = [...optionValues(parsed, "-cmd"), ...parsed.positionals.slice(1).map((word) => word.dynamic ? null : word.value)];
  const readonly = hasOption(parsed, "-readonly");
  const file = parsed.positionals[0];
  const base = { family: "database" as const, resources: file ? [file.value] : [] };
  const fromInput = input.stdin.script;
  const statements = sql.length ? sql : fromInput !== null ? [fromInput] : null;
  if (!statements) return unknown("sqlite3", input.stdin.piped ? "It runs SQL from its input, which Glyph cannot see." : "It opens an interactive database session.", base);
  if (statements.some((value) => value === null)) return unknown("sqlite3", "The SQL is built when the command runs.", base);
  // What the SQL does to the database, which -readonly keeps from changing,
  // apart from what dot commands and SQL do to files on this machine.
  let sqlRisk: CommandRisk = "read-only";
  let machine: CommandRisk = "read-only";
  let sensitive: SensitiveKind = "data";
  const reasons: string[] = [];
  const paths: string[] = [];
  for (const statement of statements as string[]) {
    for (const line of statement.split("\n").filter((text) => /^\s*\./.test(text))) {
      const effect = sqliteDot(line);
      machine = worse(machine, effect.risk);
      if (effect.sensitive === "secrets") sensitive = "secrets";
      reasons.push(...effect.reasons);
      paths.push(...effect.paths);
    }
    const query = statement.replace(/^\s*\.[^\n]*$/gm, "");
    if (!query.trim()) continue;
    const verdict = classifySql(query);
    sqlRisk = worse(sqlRisk, verdict.risk);
    reasons.push(verdict.reason);
    for (const written of sqliteFileWrites(query)) {
      paths.push(written);
      const risk = writeRisk(written);
      if (risk === "destructive") { machine = worse(machine, risk); reasons.push(`It writes to ${written}, a shell, SSH, credential or system file.`); }
    }
  }
  if (readonly && sqlRisk !== "unknown") sqlRisk = "read-only";
  return { ...base, risk: worse(sqlRisk, machine), operation: "sqlite3 query", sensitive, reasons: [...new Set(reasons)], ...(paths.length ? { paths } : {}) };
};

const REDIS_READ = /^(?:GET|MGET|HGET|HGETALL|HMGET|HKEYS|HVALS|HLEN|HEXISTS|LRANGE|LLEN|LINDEX|SMEMBERS|SCARD|SISMEMBER|ZRANGE|ZRANGEBYSCORE|ZREVRANGE|ZCARD|ZSCORE|KEYS|SCAN|SSCAN|HSCAN|ZSCAN|EXISTS|TTL|PTTL|TYPE|INFO|PING|DBSIZE|MONITOR|STRLEN|XRANGE|XREVRANGE|XLEN|XINFO|GETRANGE|ECHO|TIME|LASTSAVE|MEMORY|OBJECT|DUMP|RANDOMKEY|SLOWLOG|LATENCY|CLUSTER|COMMAND|ROLE|PUBSUB|SUBSCRIBE|PSUBSCRIBE|BITCOUNT|GETBIT|PFCOUNT|GEOPOS|GEODIST|GEORADIUS_RO|LPOS|SRANDMEMBER|ZRANK|ZREVRANK|HSTRLEN|SINTER|SUNION|SDIFF|ZCOUNT)$/;
const REDIS_DESTRUCTIVE = /^(?:DEL|UNLINK|FLUSHALL|FLUSHDB|SHUTDOWN|GETDEL|SWAPDB|RESTORE-ASKING|DEBUG|REPLICAOF|SLAVEOF|FAILOVER)$/;
const REDIS_UNKNOWN = /^(?:EVAL|EVALSHA|EVAL_RO|EVALSHA_RO|FCALL|FCALL_RO|FUNCTION|SCRIPT|MODULE|MULTI|EXEC)$/;

const redisCli: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-h", "-p", "-a", "-n", "-u", "--user", "--pass", "-s", "-r", "-i", "--pattern", "--count", "--cacert", "--cert", "--key", "--sni", "--rdb", "--functions-rdb", "--eval", "--ldb-sync-mode", "-d", "-D", "--ldb"], booleans: ["--tls", "-c", "-x", "--scan", "--bigkeys", "--memkeys", "--hotkeys", "--latency", "--latency-history", "--latency-dist", "--stat", "--raw", "--no-raw", "--csv", "--json", "-e", "--no-auth-warning", "--version", "-v", "--help", "-3", "--verbose", "--insecure", "--quoted-input", "--quoted-json"] }));
  const host = option(parsed, "-h") ?? hostFromUri(option(parsed, "-u") ?? "") ?? undefined;
  const target = databaseTarget(host ?? "localhost");
  const base = { family: "database" as const, infrastructure: true, targets: [target], selectors: [{ kind: "database-host" as const, value: target.value }],
    sensitive: (hasOption(parsed, "-a", "--pass") ? "secrets" : "data") as SensitiveKind };
  if (hasOption(parsed, "--version", "-v", "--help")) return read("redis-cli --version", { family: "database" });
  if (hasOption(parsed, "--eval")) return unknown("redis-cli --eval", "It runs a Lua script Glyph cannot read.", base);
  if (hasOption(parsed, "--rdb", "--functions-rdb")) return change("redis-cli --rdb", { ...base, writes: true });
  if (hasOption(parsed, "--scan", "--bigkeys", "--memkeys", "--hotkeys", "--latency", "--latency-history", "--latency-dist", "--stat")) return read("redis-cli", base);
  const commandWord = parsed.positionals[0];
  if (!commandWord) return unknown("redis-cli", input.stdin.piped || input.stdin.script !== null ? "It runs commands from its input, which Glyph cannot see." : "It opens an interactive Redis session.", base);
  if (commandWord.dynamic) return unknown("redis-cli", "The Redis command is chosen when it runs.", base);
  const command = commandWord.value.toUpperCase();
  const sub = (lit(parsed.positionals[1]) ?? "").toUpperCase();
  if (command === "CONFIG") return sub === "GET" ? read("redis-cli CONFIG GET", { ...base, sensitive: "secrets", reasons: ["Server configuration can include passwords."] }) : change(`redis-cli CONFIG ${sub}`.trim(), base);
  if (command === "CLIENT") return sub === "LIST" || sub === "INFO" || sub === "GETNAME" || sub === "ID" ? read(`redis-cli CLIENT ${sub}`, base) : change(`redis-cli CLIENT ${sub}`.trim(), base);
  if (REDIS_READ.test(command)) return read(`redis-cli ${command}`, { ...base, family: "database" });
  if (REDIS_DESTRUCTIVE.test(command)) return destroy(`redis-cli ${command}`, `${command} removes data or stops the server.`, { ...base, family: "database" });
  if (REDIS_UNKNOWN.test(command)) return unknown(`redis-cli ${command}`, `${command} runs a script or a batch Glyph cannot read.`, base);
  return change(`redis-cli ${command}`, { ...base, family: "database" });
};

const mongo: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["--eval", "--file", "-f", "--host", "--port", "-u", "--username", "-p", "--password", "--authenticationDatabase", "--tlsCAFile", "--apiVersion"], booleans: ["--quiet", "--nodb", "--norc", "--tls", "--json", "--version", "--help", "--shell"] }));
  const uri = lit(parsed.positionals[0]) ?? "";
  const target = databaseTarget(option(parsed, "--host") ?? hostFromUri(uri) ?? null);
  const base = { family: "database" as const, infrastructure: true, targets: [target], selectors: [{ kind: "database-host" as const, value: target.value }] };
  if (hasOption(parsed, "--version", "--help")) return read(`${input.program} --version`, { family: "database" });
  if (hasOption(parsed, "--file", "-f") || parsed.positionals.slice(1).some((word) => /\.js$/.test(word.value))) return unknown(input.program, "It runs a script file Glyph cannot read.", base);
  const code = optionValues(parsed, "--eval");
  if (!code.length) return unknown(input.program, "It opens an interactive database session.", base);
  if (code.some((value) => value === null)) return unknown(input.program, "The script is built when the command runs.", base);
  const text = code.join(";");
  if (/\.(?:drop|dropDatabase|deleteMany|deleteOne|remove|findOneAndDelete|dropIndex|dropIndexes)\s*\(/.test(text)) return destroy(`${input.program} --eval`, "The script deletes documents, collections or databases.", { ...base, sensitive: "data" });
  if (/\.(?:insert\w*|update\w*|replace\w*|create\w*|renameCollection|bulkWrite|findOneAnd(?:Update|Replace))\s*\(|\$out|\$merge/.test(text)) return change(`${input.program} --eval`, { ...base, sensitive: "data" });
  if (/^(?:\s*(?:db(?:\.[\w$]+)*\.(?:find|findOne|count\w*|aggregate|distinct|getCollectionNames|getCollectionInfos|stats|explain|getIndexes|getName|version|serverStatus|hostInfo|listCollections)\s*\([^;]*\)(?:\.\w+\([^;]*\))*|show\s+\w+|printjson\([^;]*\))\s*;?)+$/.test(text)) {
    return read(`${input.program} --eval`, { ...base, sensitive: "data", reasons: ["Query results can contain customer data."] });
  }
  return unknown(`${input.program} --eval`, "The script does something Glyph cannot classify.", base);
};

const dbDump: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-h", "--host", "-p", "--port", "-U", "--username", "-u", "--user", "-d", "--dbname", "-f", "--file", "-o", "--out", "--uri", "-t", "--table", "-n", "--schema", "-F", "--format", "-j", "--jobs", "-c", "--collection", "--db"], booleans: ["-a", "--data-only", "-s", "--schema-only", "-C", "--create", "--clean", "-v", "--verbose", "-W", "-w", "--all-databases", "--single-transaction", "--no-owner", "--drop", "--if-exists"] }));
  const host = option(parsed, "-h", "--host") ?? hostFromUri(option(parsed, "--uri", "-d", "--dbname") ?? lit(parsed.positionals[0]) ?? "") ?? null;
  const target = databaseTarget(host);
  const base = { family: "database" as const, infrastructure: true, targets: [target], selectors: [{ kind: "database-host" as const, value: target.value }] };
  const name = input.program;
  if (/dump|export/.test(name)) {
    return read(name, { ...base, sensitive: "data", writes: hasOption(parsed, "-f", "--file", "-o", "--out"), reasons: ["A dump contains the database’s data."] });
  }
  if (/^(?:dropdb|dropuser)$/.test(name)) return destroy(name, `${name} deletes a database or role.`, base);
  if (/^(?:createdb|createuser)$/.test(name)) return change(name, base);
  if (hasOption(parsed, "--clean", "-c", "--drop") && /restore/.test(name)) return destroy(`${name} --clean`, "It drops existing objects before restoring.", base);
  return change(name, { ...base, impact: "Loads data into the database, replacing what conflicts." });
};

const sqlClient = (queryFlags: string[], hostFlags: string[], fileFlags: string[]): ToolHandler => (input) => {
  const parsed = parseArgs(input.args, flags({ values: [...queryFlags, ...hostFlags, ...fileFlags, "-U", "-u", "-P", "-p", "-d", "--database", "--user", "--password", "--port", "-k", "--keyspace"], booleans: ["--version", "--help", "-V"] }));
  const host = option(parsed, ...hostFlags) ?? lit(parsed.positionals[0]) ?? null;
  const target = databaseTarget(host);
  if (hasOption(parsed, "--version", "--help", "-V")) return read(`${input.program} --version`, { family: "database" });
  if (hasOption(parsed, ...fileFlags)) return unknown(input.program, "It runs queries from a file Glyph cannot read.", { family: "database", infrastructure: true, targets: [target] });
  const queries = optionValues(parsed, ...queryFlags);
  if (!queries.length) return unknown(input.program, "It opens an interactive database session.", { family: "database", infrastructure: true, targets: [target] });
  return sqlVerdict(input.program, queries.some((value) => value === null) ? null : queries as string[], target);
};

/* ── Ansible and Vault ──────────────────────────────────────────────────── */

const ANSIBLE = flags({
  values: ["-i", "--inventory", "--inventory-file", "-m", "--module-name", "-a", "--args", "-u", "--user", "--become-user", "--become-method", "-e", "--extra-vars", "-l", "--limit", "-f", "--forks", "-t", "--tags", "--skip-tags", "--vault-password-file", "--vault-id", "-c", "--connection", "-T", "--timeout", "--private-key", "--key-file", "--ssh-common-args", "--ssh-extra-args", "--scp-extra-args", "--sftp-extra-args", "-M", "--module-path", "-P", "--poll", "-B", "--background", "--start-at-task", "-o", "--tree"],
  booleans: ["-b", "--become", "-k", "--ask-pass", "-K", "--ask-become-pass", "-C", "--check", "-D", "--diff", "--syntax-check", "--list-hosts", "--list-tasks", "--list-tags", "-v", "-vv", "-vvv", "-vvvv", "--verbose", "--ask-vault-pass", "--ask-vault-password", "--step", "--flush-cache", "--force-handlers", "-h", "--help", "--version", "-J", "--one-line"],
});
const ANSIBLE_READ_MODULES = new Set(["ping", "setup", "gather_facts", "debug", "stat", "slurp", "find", "command_info", "service_facts", "package_facts", "getent", "wait_for", "uri_info", "assert"]);

function ansibleTarget(input: ToolInput, inventory: string | null | undefined): TargetDraft {
  if (inventory !== undefined) return { kind: "other", scope: "ansible-inventory", value: inventory || null, source: "command" };
  const env = input.env.get("ANSIBLE_INVENTORY");
  return { kind: "other", scope: "ansible-inventory", value: env ? lit(env) : null, source: "command" };
}

const ansible: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, ANSIBLE);
  const target = ansibleTarget(input, option(parsed, "-i", "--inventory", "--inventory-file"));
  const elevated = hasOption(parsed, "-b", "--become");
  const pattern = lit(parsed.positionals[0]) ?? "hosts chosen at run time";
  const base = { family: "ansible" as const, infrastructure: true, targets: [target], elevated, resources: [pattern], selectors: [{ kind: "ansible-inventory" as const, value: target.value }] };
  if (hasOption(parsed, "--version", "-h", "--help")) return read("ansible --version", { family: "ansible" });
  if (hasOption(parsed, "--list-hosts")) return read("ansible --list-hosts", base);
  const module = option(parsed, "-m", "--module-name") ?? "command";
  const moduleArgs = option(parsed, "-a", "--args");
  const check = hasOption(parsed, "-C", "--check") && parsed.dynamic.length === 0;
  const operation = `ansible -m ${module ?? "?"}`;
  if (module === null) return unknown("ansible", "The module is chosen when the command runs.", base);
  if (/^(?:ansible\.builtin\.)?(?:command|shell|raw|script)$/.test(module)) {
    if (moduleArgs === null || moduleArgs === undefined) return unknown(operation, "The command it runs on the hosts is built when it runs.", base);
    if (/script$/.test(module)) return unknown(operation, "It runs a script on the hosts.", base);
    // Check mode skips command and shell tasks, so nothing runs on the hosts.
    if (check) return read(`${operation} --check`, base);
    input.nestedText(moduleArgs, { host: `hosts matching ${pattern}` });
    return { ...base, risk: "read-only", operation, impact: `Runs a command on every host matching ${pattern}.` };
  }
  const short = module.replace(/^ansible\.builtin\./, "");
  if (ANSIBLE_READ_MODULES.has(short)) return read(operation, { ...base, sensitive: short === "slurp" || short === "setup" ? "data" : null });
  if (check) return read(`${operation} --check`, base);
  if (/^(?:file|user|group)$/.test(short) && /state=absent/.test(moduleArgs ?? "")) return destroy(operation, "The module removes files, users or groups.", base);
  if (/^(?:reboot)$/.test(short)) return destroy(operation, "It reboots every matching host.", base);
  return change(operation, { ...base, family: "ansible", impact: `Changes every host matching ${pattern}.` });
};

const ansiblePlaybook: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, ANSIBLE);
  const target = ansibleTarget(input, option(parsed, "-i", "--inventory", "--inventory-file"));
  const base = { family: "ansible" as const, infrastructure: true, targets: [target], elevated: hasOption(parsed, "-b", "--become"), resources: shown(parsed.positionals), selectors: [{ kind: "ansible-inventory" as const, value: target.value }] };
  if (hasOption(parsed, "--version", "-h", "--help")) return read("ansible-playbook --version", { family: "ansible" });
  if (hasOption(parsed, "--syntax-check", "--list-hosts", "--list-tasks", "--list-tags")) return read("ansible-playbook (listing)", base);
  if (hasOption(parsed, "-C", "--check") && parsed.dynamic.length === 0) return read("ansible-playbook --check", { ...base, reasons: ["Check mode reports changes without making them, unless a task opts out."] });
  return unknown("ansible-playbook", "A playbook can change or delete anything on its hosts; Glyph does not read playbooks.", base);
};

const ansibleTools: ToolHandler = (input) => {
  const sub = lit(nonOptions(input.args)[0]) ?? "";
  const name = input.program;
  if (name === "ansible-vault") {
    if (sub === "view" || sub === "decrypt") return read(`${name} ${sub}`, { family: "ansible", sensitive: "secrets", reasons: ["It prints decrypted vault contents."], writes: sub === "decrypt" });
    return change(`${name} ${sub}`.trim(), { family: "ansible", writes: true });
  }
  if (name === "ansible-inventory") return read(`${name}`, { family: "ansible", sensitive: "secrets", reasons: ["Inventory variables can contain credentials."] });
  if (name === "ansible-galaxy") return /^(?:list|info|search)$/.test(sub) || /^(?:list|info|search)$/.test(lit(nonOptions(input.args)[1]) ?? "") ? read(`${name} ${sub}`) : change(`${name} ${sub}`.trim(), { family: "ansible" });
  if (name === "ansible-config" || name === "ansible-doc") return read(name, { family: "ansible" });
  return unknown(name, `${name} is not an Ansible tool Glyph knows.`, { family: "ansible" });
};

const vault: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-address", "--address", "-namespace", "-format", "-field", "-mount", "-method", "-path", "-ca-cert", "-policy", "-ttl", "-role"], booleans: ["-tls-skip-verify", "-no-print", "-force", "-f"] }));
  const address = option(parsed, "-address", "--address") ?? (input.env.has("VAULT_ADDR") ? lit(input.env.get("VAULT_ADDR")) : undefined);
  const target: TargetDraft = { kind: "other", scope: "vault", value: address || null, source: "command" };
  const base = { family: "vault" as const, infrastructure: true, targets: [target] };
  const [first, second] = parsed.positionals.map((word) => word.dynamic ? null : word.value);
  const operation = `vault ${[first, second].filter(Boolean).join(" ")}`.trim();
  if (!first) return read("vault", { ...base, infrastructure: false, targets: [] });
  if (first === "version" || first === "status" || first === "help") return read(operation, base);
  if (first === "read" || (first === "kv" && (second === "get" || second === "metadata" && lit(parsed.positionals[2]) === "get"))) return read(operation, { ...base, sensitive: "secrets", reasons: ["It prints secret values."] });
  if (first === "kv" && second === "list" || first === "list" || (first === "secrets" || first === "auth" || first === "policy" || first === "audit") && (second === "list" || second === "read")) return read(operation, base);
  if (first === "token") {
    if (second === "lookup" || second === "capabilities") return read(operation, base);
    if (second === "create") return change(operation, { ...base, sensitive: "secrets", reasons: ["It prints a new token."] });
    return change(operation, base);
  }
  if (first === "login") return change(operation, { ...base, sensitive: "secrets", reasons: ["It stores and may print a token."] });
  if (first === "delete" || (first === "kv" && (second === "delete" || second === "destroy" || second === "metadata" && lit(parsed.positionals[2]) === "delete"))) return destroy(operation, "It deletes secrets.", base);
  if (first === "write" || first === "kv" || first === "secrets" || first === "auth" || first === "policy" || first === "audit" || first === "lease" || first === "unwrap") return change(operation, { ...base, sensitive: first === "unwrap" ? "secrets" : null });
  return unknown(operation, `vault ${first} is not a command Glyph can classify.`, base);
};

/* ── Packages, builds and interpreters ──────────────────────────────────── */

const SCRIPT_REACHES_INFRA = /deploy|release|publish|migrat|prod|apply|destroy|push|upload|rollout|provision|terraform|kubectl|helm|infra|seed|drop|reset|purge|delete|nuke|teardown|ship/i;

function projectScript(tool: string, name: string, extra: Partial<ToolVerdict> = {}): ToolVerdict {
  if (SCRIPT_REACHES_INFRA.test(name)) {
    return unknown(`${tool} ${name}`, `It runs the project’s “${name}” script, whose name suggests it reaches infrastructure; Glyph does not read scripts.`, { family: "package", ...extra });
  }
  return change(`${tool} ${name}`, { family: "package", impact: `Runs the project’s “${name}” script on this machine. Glyph does not read what it does.`, ...extra });
}

const NODE_INSTALL = new Set(["install", "i", "add", "ci", "update", "up", "upgrade", "remove", "rm", "uninstall", "un", "unlink", "link", "ln", "dedupe", "prune", "rebuild", "init", "import", "patch", "patch-commit", "cache", "store", "fetch", "audit-fix", "set-version"]);
const NODE_READ = new Set(["view", "info", "show", "ls", "list", "outdated", "audit", "why", "explain", "doctor", "whoami", "search", "help", "root", "bin", "prefix", "-v", "--version", "-h", "--help", "licenses", "fund", "ping", "query", "config-list", "pkg-get"]);

/** Programs a package manager can run that run any code they are given. */
const RUNS_CODE = /^(?:node|nodejs|bun|deno|tsx|ts-node|python[\d.]*|ruby|perl|sh|bash|zsh|npx|bunx|pnpx)$/;

/** Options npm, pnpm, yarn and bun take before the command with a value in
 *  the next word (npm's -w is --workspace; pnpm's is --workspace-root). */
const NODE_VALUE_OPTIONS = new Set(["--filter", "-F", "--filter-prod", "--dir", "-C", "--prefix", "--cwd", "--workspace", "--reporter", "--loglevel",
  "--registry", "--userconfig", "--globalconfig", "--cache", "--cache-folder", "--modules-folder", "--global-folder", "--workspace-concurrency",
  "--store-dir", "--config", "-c", "--use-yarnrc", "--network-timeout", "--mutex", "--tag", "--otp"]);
const NODE_FLAG_OPTIONS = new Set(["-r", "--recursive", "-w", "--workspace-root", "-s", "--silent", "-q", "--quiet", "-g", "--global", "--ws", "-ws",
  "--workspaces", "--include-workspace-root", "--if-present", "--frozen-lockfile", "--offline", "--prefer-offline", "--color", "--no-color",
  "--parallel", "--stream", "--verbose", "--json", "--aggregate-output", "--no-bail", "--bail", "--sequential", "-D", "--dev", "-P", "--prod",
  "--production", "--immutable", "--ignore-scripts"]);
const NODE_ADDS = new Set(["install", "i", "add", "a", "ci", "update", "up", "upgrade"]);

/** The words from the package manager's command on, once the options
 *  before it are read; a string when an option there is one Glyph does not
 *  know, since its value could be taken for the command. */
function nodeCommand(tool: string, args: readonly ShellWord[]): readonly ShellWord[] | string {
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word.dynamic || !word.value.startsWith("-") || word.value === "-") return args.slice(index);
    if (word.value === "--") return args.slice(index + 1);
    const name = word.value.split("=", 1)[0];
    const takesValue = NODE_VALUE_OPTIONS.has(name) || (tool === "npm" && name === "-w");
    if (takesValue) { if (!word.value.includes("=")) index++; continue; }
    if (NODE_FLAG_OPTIONS.has(name) && !word.value.includes("=")) continue;
    return `${tool} ${word.value} is an option Glyph does not read before the command, so the command is unclear.`;
  }
  return [];
}

const nodePackage: ToolHandler = (input) => {
  const tool = input.program;
  if (onlyVersion(input.args)) return read(`${tool} --version`, { family: "package" });
  const command = nodeCommand(tool, input.args);
  if (typeof command === "string") return unknown(tool, command, { family: "package" });
  const words = command.filter((word) => !/^--?(?:silent|s|loglevel|quiet|q|frozen-lockfile|offline|prefer-offline|filter|recursive|r|workspace-root|w|if-present|reporter|color|no-color)(?:=.*)?$/.test(word.value));
  const first = words[0];
  if (!first) return tool === "yarn" ? change("yarn install", { family: "package", impact: "Installs the project’s dependencies, which can run install scripts." }) : read(tool, { family: "package" });
  if (first.dynamic) return unknown(tool, `The ${tool} command is chosen when it runs.`, { family: "package" });
  const verb = first.value;
  const second = lit(words[1]) ?? "";
  if (onlyVersion(words)) return read(`${tool} --version`, { family: "package" });
  // bun -e and -p run inline code, -r preloads a module.
  if (tool === "bun" && verb.startsWith("-")) return unknown(`bun ${verb}`, `bun ${verb} is an option Glyph does not read, such as -e, which runs inline code.`, { family: "interpreter" });
  // yarn node, and yarn, pnpm, bun or npm run of a program that runs code.
  const runTarget = verb === "run" || verb === "run-script" ? second : verb;
  if (RUNS_CODE.test(runTarget) && (tool !== "npm" || runTarget !== verb)) {
    return unknown(`${tool} ${runTarget}`, `It runs ${runTarget} with arguments Glyph does not read.`, { family: "interpreter" });
  }
  // npm set KEY VALUE is npm config set.
  if (verb === "config" || (verb === "set" && tool === "npm")) return packageConfig(tool, verb === "set" ? words : words.slice(1));
  if (NODE_READ.has(verb)) return read(`${tool} ${verb}`, { family: "package" });
  if (verb === "audit" && second === "fix") return change(`${tool} audit fix`, { family: "package" });
  if (verb === "publish" || verb === "deprecate" || verb === "unpublish" || verb === "dist-tag" || verb === "owner" || verb === "access" || verb === "team") {
    return verb === "unpublish"
      ? destroy(`${tool} unpublish`, "It removes a published package version.", { family: "package", infrastructure: true })
      : change(`${tool} ${verb}`, { family: "package", infrastructure: true, impact: "Publishes or changes a package in the registry." });
  }
  if (verb === "login" || verb === "logout" || verb === "adduser" || verb === "token") return change(`${tool} ${verb}`, { family: "package", sensitive: verb === "token" ? "secrets" : null, impact: "Changes registry credentials." });
  if (verb === "exec" || verb === "x" || verb === "dlx" || verb === "npx" || verb === "create" || (verb === "init" && words.length > 1)) {
    return unknown(`${tool} ${verb}`, "It downloads or runs a package’s program, which Glyph cannot read.", { family: "package" });
  }
  // yarn workspace NAME COMMAND runs COMMAND in that workspace, and yarn
  // workspaces run (or foreach … COMMAND) in each of them.
  if (tool === "yarn" && verb === "workspace") {
    const rest = words.slice(2);
    return rest.length ? nodePackage({ ...input, args: rest }) : unknown("yarn workspace", "It names no command Glyph can read.", { family: "package" });
  }
  if (tool === "yarn" && verb === "workspaces") {
    if (/^(?:info|list)$/.test(second)) return read(`yarn workspaces ${second}`, { family: "package" });
    if (second === "run") return words[2] && !words[2].dynamic ? projectScript("yarn workspaces", words[2].value) : unknown("yarn workspaces run", "The script is chosen when it runs.", { family: "package" });
    if (second === "foreach") {
      let index = 2;
      while (index < words.length && !words[index].dynamic && words[index].value.startsWith("-")) {
        if (/^(?:-j|--jobs|--include|--exclude|--from)$/.test(words[index].value)) index++;
        index++;
      }
      const rest = words.slice(index);
      return rest.length ? nodePackage({ ...input, args: rest }) : unknown("yarn workspaces foreach", "It names no command Glyph can read.", { family: "package" });
    }
    return unknown(`yarn workspaces ${second}`.trim(), second ? `yarn workspaces ${second} is not a command Glyph knows.` : "It names no command Glyph can read.", { family: "package" });
  }
  // yarn global add installs packages for every project, from the registry.
  if (tool === "yarn" && verb === "global") {
    if (/^(?:list|ls|bin|dir)$/.test(second)) return read(`yarn global ${second}`, { family: "package" });
    const named = words.slice(2).filter((word) => word.dynamic || !word.value.startsWith("-"));
    if ((second === "add" || second === "upgrade") && named.length) {
      return unknown(`yarn global ${second}`, `It installs ${shown(named, 3).join(", ")} from the registry for every project; install scripts run on this machine and Glyph cannot read them.`, { family: "package" });
    }
    return second === "remove" || second === "upgrade" ? change(`yarn global ${second}`, { family: "package", impact: "Changes globally installed packages." }) : unknown(`yarn global ${second}`.trim(), "It is a yarn global command Glyph does not know.", { family: "package" });
  }
  // A yarn plugin, or a yarn release from a URL or file, runs with every
  // later yarn command.
  if (tool === "yarn" && ((verb === "plugin" && second === "import") || (verb === "set" && second === "version" && !/^(?:stable|canary|latest|berry|classic|\d+(?:\.\d+){0,2})$/.test(lit(words[2]) ?? "")) || (verb === "policies" && second === "set-version" && words[2] !== undefined && (words[2].dynamic || /[/:]/.test(words[2].value))))) {
    return unknown(`yarn ${verb} ${second}`, "It installs yarn code that runs with every later yarn command, from a source Glyph cannot read.", { family: "package" });
  }
  if (NODE_ADDS.has(verb) && input.args.some((word) => !word.dynamic && word.value.length >= 5 && longOptionName(word.value, ["--registry"]) !== undefined)) {
    return unknown(`${tool} ${verb}`, "It installs from the registry it names, whose packages and install scripts Glyph cannot read.", { family: "package" });
  }
  // Adding a named package fetches code from the registry whose install
  // scripts run here; installing the project's own lockfile does not add any.
  if (verb === "install" || verb === "i" || verb === "add" || verb === "a") {
    const named = words.slice(1).filter((word) => word.dynamic || !word.value.startsWith("-"));
    if (named.length) return unknown(`${tool} ${verb}`, `It installs ${shown(named, 3).join(", ")} from the registry; install scripts run on this machine and Glyph cannot read them.`, { family: "package" });
  }
  if (NODE_INSTALL.has(verb)) return change(`${tool} ${verb}`, { family: "package", impact: "Changes installed packages or project files; install scripts may run." });
  if (verb === "run" || verb === "run-script" || verb === "rum" || verb === "urn") {
    if (!words[1]) return read(`${tool} run`, { family: "package" });
    if (words[1].dynamic) return unknown(`${tool} run`, "The script is chosen when it runs.", { family: "package" });
    return projectScript(tool, words[1].value);
  }
  if (/^(?:test|t|tst|start|stop|restart|build|dev|lint|format|typecheck|check|serve|preview|watch|compile)$/.test(verb)) return projectScript(tool, verb);
  if (tool === "npm") return unknown(`npm ${verb}`, `npm ${verb} is not a command Glyph knows.`, { family: "package" });
  if (/[/\\]|\.[cm]?[jt]sx?$/.test(verb)) return unknown(`${tool} ${verb}`, `It runs the file ${verb}, which Glyph does not read.`, { family: "interpreter" });
  // yarn, pnpm and bun run any other word as a project script or binary.
  return projectScript(tool, verb);
};

const npx: ToolHandler = (input) => unknown(input.program, `${input.program} downloads and runs a package’s program, which Glyph cannot read.`, { family: "package", resources: shown(nonOptions(input.args).slice(0, 1)) });

const PACKAGE_READ = /^(?:list|ls|show|info|search|freeze|outdated|check|doctor|env|why|tree|deps|help|--version|-v|-V|version|leaves|desc|home|log|uses|cat|which|where|prefix|--prefix|policy|depends|rdepends|madison|query|provides|whatprovides|repolist|history|status)$/;

/** A package manager's `config` (Phase 12 audit): list, get, show and debug
 *  print settings. Anything else writes the file that decides where packages
 *  come from, which credentials go with them and what runs when they install
 *  (pip.conf, .npmrc, .yarnrc, .condarc, poetry's and composer's config),
 *  like a write to .npmrc itself. */
const CONFIG_READ = /^(?:list|ls|get|show|debug|describe|validate|--show|--show-sources|--get|--describe|--validate|--list|-l|--json|-h|--help)$/;
const CONFIG_WRITE = /^(?:set|unset|add|append|prepend|remove|remove-key|delete|del|rm|edit|fix|--add|--append|--prepend|--set|--remove|--remove-key|--unset|--edit)$/;

function packageConfig(name: string, rest: readonly ShellWord[]): ToolVerdict {
  const reads = !rest.length || (!rest[0].dynamic && CONFIG_READ.test(rest[0].value)
    && rest.every((word) => !word.dynamic && !CONFIG_WRITE.test(word.value.split("=", 1)[0])));
  return reads ? read(`${name} config`, { family: "package" })
    : destroy(`${name} config`, `It changes ${name}'s configuration, which decides where packages come from and what runs when they install.`, { family: "package" });
}
const PACKAGE_DESTRUCTIVE = /^(?:purge|autoremove|autopurge|cleanup|clean|zap)$/;

const PIP_VALUES = new Set(["-r", "--requirement", "-c", "--constraint", "-e", "--editable", "-i", "--index-url", "--extra-index-url", "-f", "--find-links",
  "-t", "--target", "--prefix", "--root", "--src", "--upgrade-strategy", "--python-version", "--platform", "--implementation", "--abi", "--only-binary",
  "--no-binary", "--progress-bar", "--log", "--cache-dir", "--trusted-host", "--proxy", "--timeout", "--retries", "--exists-action", "--cert",
  "--client-cert", "-C", "--config-settings", "--report", "--python", "-p", "--index", "--default-index"]);

const PIP_LONG_VALUES = [...PIP_VALUES].filter((name) => name.startsWith("--"));

/** Where pip-style arguments fetch packages from besides the default index:
 *  another index, a requirements or constraints file at a URL, an editable
 *  checkout from version control, or find-links at a URL. Values may be
 *  attached (--index-url=…, -r…). */
function remoteSources(args: readonly ShellWord[]): string[] {
  const sources: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word.dynamic || !word.value.startsWith("-") || word.value === "-") continue;
    let name: string;
    let value: ShellWord | undefined;
    if (word.value.startsWith("--")) {
      const equals = word.value.indexOf("=");
      const written = equals > 0 ? word.value.slice(0, equals) : word.value;
      // pip takes any unambiguous start of a long option (--index-u).
      name = PIP_VALUES.has(written) ? written : longOptionName(written, PIP_LONG_VALUES) ?? written;
      value = equals > 0 ? { ...word, value: word.value.slice(equals + 1) } : args[index + 1];
    } else if (PIP_VALUES.has(word.value)) {
      name = word.value;
      value = args[index + 1];
    } else if (word.value.length > 2 && PIP_VALUES.has(word.value.slice(0, 2))) {
      name = word.value.slice(0, 2);
      value = { ...word, value: word.value.slice(2) };
    } else continue;
    // The value word is looked at again as a word of its own: it is never an
    // option these take, so nothing is skipped.
    if (!value) continue;
    const remote = value.dynamic || /:\/\/|^(?:git|hg|svn|bzr)\+|@/.test(value.value);
    if (/^(?:-i|--index-url|--extra-index-url|--index|--default-index)$/.test(name) || (remote && /^(?:-r|--requirement|-c|--constraint|-e|--editable|-f|--find-links)$/.test(name))) {
      sources.push(value.dynamic ? "a source chosen when the command runs" : value.value);
    }
  }
  return sources;
}

const installsFrom = (operation: string, sources: readonly string[]): ToolVerdict =>
  unknown(operation, `It fetches packages from ${sources.slice(0, 3).join(", ")}, which Glyph cannot read; their install and build scripts run on this machine.`, { family: "package" });

/** Packages named on the command line rather than the project's own files. */
function namedPackages(args: readonly ShellWord[]): ShellWord[] {
  const named: ShellWord[] = [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    // Only an option spelled in full takes the next word: pip has --pre
    // beside --prefix, so a shorter spelling could hide a package name.
    if (!word.dynamic && word.value.startsWith("-")) { if (PIP_VALUES.has(word.value)) index++; continue; }
    if (!word.dynamic && (word.value === "." || /^(?:\.{1,2}\/|\/)/.test(word.value))) continue;
    named.push(word);
  }
  return named;
}

const installsNamed = (operation: string, named: readonly ShellWord[]): ToolVerdict =>
  unknown(operation, `It installs ${shown(named, 3).join(", ")} from a package index; install scripts run on this machine and Glyph cannot read them.`, { family: "package" });

/** Package managers whose `add` or `install` takes package names. Gems
 *  build native extensions, conda packages run link scripts, Homebrew
 *  formulae and taps are Ruby code, and Composer packages can bring
 *  plugins: all of it runs here. */
const NAMED_INSTALL: Readonly<Record<string, readonly string[]>> = {
  uv: ["add"], poetry: ["add"], pipenv: ["install"], pipx: ["install", "inject"],
  gem: ["install", "update"], bundle: ["add"], bundler: ["add"], composer: ["require"],
  brew: ["install", "reinstall", "upgrade", "tap"], port: ["install"], conda: ["install"], mamba: ["install"], micromamba: ["install"],
};

const systemPackage: ToolHandler = (input) => {
  const name = input.program;
  const words = nonOptions(input.args);
  const verb = lit(words[0]) ?? "";
  if (!verb) return onlyVersion(input.args) ? read(`${name} --version`, { family: "package" }) : unknown(name, `${name} without a command Glyph can read.`, { family: "package" });
  if (verb === "config") return packageConfig(name, input.args.slice(input.args.indexOf(words[0]) + 1));
  if (PACKAGE_READ.test(verb)) return read(`${name} ${verb}`, { family: "package" });
  if (/^(?:publish|upload|push|release|deploy|yank)$/.test(verb)) return change(`${name} ${verb}`, { family: "package", infrastructure: true, impact: "Publishes or changes a package in a registry." });
  if (PACKAGE_DESTRUCTIVE.test(verb)) return destroy(`${name} ${verb}`, `${name} ${verb} removes packages, caches or configuration.`, { family: "package", impact: "Removes packages, caches or configuration." });
  const after = input.args.slice(input.args.indexOf(words[0]) + 1);
  // composer global COMMAND is COMMAND for every project.
  if (name === "composer" && verb === "global" && words.length > 1) return systemPackage({ ...input, args: after });
  // Another index or a remote requirements file for any uv command.
  if (name === "uv" || name === "pipenv") {
    const sources = remoteSources(after);
    if (sources.length) return installsFrom(`${name} ${verb}`, sources);
  }
  const sub = lit(words[1]) ?? "";
  // uv pip install, uv tool install or run, poetry self add: named
  // packages from the index.
  if ((name === "uv" && verb === "pip" && sub === "install") || (name === "uv" && verb === "tool" && /^(?:install|upgrade|run)$/.test(sub)) || (name === "poetry" && verb === "self" && /^(?:add|install)$/.test(sub))) {
    const named = namedPackages(after.slice(after.indexOf(words[1]) + 1));
    if (named.length) return installsNamed(`${name} ${verb} ${sub}`, named);
  }
  if (name === "uv" && verb === "tool" && /^(?:list|dir)$/.test(sub)) return read(`uv tool ${sub}`, { family: "package" });
  if (name === "poetry" && verb === "self" && /^(?:show)$/.test(sub)) return read("poetry self show", { family: "package" });
  if ((NAMED_INSTALL[name] ?? []).includes(verb)) {
    const named = namedPackages(after);
    if (named.length) return installsNamed(`${name} ${verb}`, named);
  }
  if (name === "pipx" && verb === "run") return unknown("pipx run", "pipx run downloads a package and runs its program, which Glyph cannot read.", { family: "package" });
  if (/^(?:run|exec|x|shell|script)$/.test(verb)) {
    const rest = words.slice(1);
    if (!rest.length) return unknown(`${name} ${verb}`, `${name} ${verb} opens a shell or runs a project script.`, { family: "package" });
    input.nestedWords(input.args.slice(input.args.indexOf(words[1])));
    return read(`${name} ${verb}`, { family: "package" });
  }
  return change(`${name} ${verb}`, { family: "package", impact: "Installs, removes or updates software; install scripts may run." });
};

/** cargo install and cargo add options that take a value. */
const CARGO_INSTALL_VALUES = new Set(["--version", "--vers", "--git", "--branch", "--tag", "--rev", "--path", "--root", "--index", "--registry", "--bin",
  "--example", "--features", "-F", "--target", "--target-dir", "-j", "--jobs", "--profile", "--color", "--message-format", "-Z", "--rename", "--package",
  "-p", "--manifest-path", "--lockfile-path"]);

const BUILD_STEPS = /^(?:build|test|check|clippy|fmt|doc|bench|run|clean|vet|tidy|generate|lint|compile|verify|package|install|assemble|bundle|tasks|dependencies|validate|sync|get|mod|work|fix|add|remove|update|new|restore|init|tree|metadata|search|vendor|format)$/;

const buildTool: ToolHandler = (input) => {
  const name = input.program;
  const words = nonOptions(input.args);
  const verb = lit(words[0]) ?? "";
  if (onlyVersion(input.args) || verb === "version" || verb === "help") return read(`${name} ${verb}`.trim(), { family: "package" });
  if (/^(?:publish|deploy|release|push|upload|yank|login|owner)$/.test(verb)) return change(`${name} ${verb}`, { family: "package", infrastructure: verb !== "login", impact: "Publishes to a registry or deploys." });
  if (name === "go" && verb === "generate") return unknown("go generate", "go generate runs commands named in the source files.", { family: "package" });
  // go run MODULE@VERSION downloads a module and runs its program, as npx does.
  const remoteModule = name === "go" && verb === "run" ? words.slice(1).find((word) => word.dynamic || /^[^@\s]+@\S+$/.test(word.value)) : undefined;
  if (remoteModule) return unknown("go run", `go run downloads and runs ${remoteModule.dynamic ? "a module chosen when it runs" : remoteModule.value}, whose code Glyph cannot read.`, { family: "package" });
  // cargo install CRATE and cargo add CRATE bring in code from crates.io (or
  // the git repository or registry named); its build scripts run here.
  if (name === "cargo" && (verb === "install" || verb === "add")) {
    const crates: ShellWord[] = [];
    let remote: string | null = null;
    const after = input.args.slice(input.args.indexOf(words[0]) + 1);
    for (let index = 0; index < after.length; index++) {
      const word = after[index];
      if (word.dynamic || !word.value.startsWith("-")) { crates.push(word); continue; }
      const option = word.value.split("=", 1)[0];
      if (/^--(?:git|index|registry)$/.test(option)) remote ??= option;
      if (!word.value.includes("=") && CARGO_INSTALL_VALUES.has(option)) index++;
    }
    if (crates.length || remote) {
      return unknown(`cargo ${verb}`, `It builds ${crates.length ? shown(crates, 3).join(", ") : "a crate"} from ${remote ? `the source given with ${remote}` : "crates.io"}; build scripts run on this machine and Glyph cannot read them.`, { family: "package" });
    }
  }
  const flag = (pattern: RegExp) => input.args.find((word) => !word.dynamic && pattern.test(word.value))?.value.split("=", 1)[0];
  const runner = name === "go" ? flag(/^--?(?:toolexec|exec|vettool)(?:=|$)/) : name === "cargo" ? flag(/^--config(?:=|$)/) : name === "gradle" ? flag(/^(?:-I|--init-script)(?:=|$)/) : undefined;
  if (runner) return unknown(`${name} ${runner}`, `${name} ${runner} makes the build run another program or load code from settings Glyph cannot read.`, { family: "package" });
  if (name === "go" && verb === "env" && input.args.some((word) => !word.dynamic && /^-[a-z]*w$/.test(word.value))) {
    return unknown("go env -w", "go env -w changes settings every later go command reads, such as GOFLAGS, the compiler and the toolchain.", { family: "package" });
  }
  // Maven plugin goals (exec:exec, antrun:run) run any program they name.
  const goal = name === "mvn" ? words.find((word) => word.dynamic || word.value.includes(":")) : undefined;
  if (goal) return unknown(`mvn ${goal.dynamic ? "" : goal.value}`.trim(), `mvn runs the plugin goal ${goal.dynamic ? "chosen when the command runs" : goal.value}, which can run any program.`, { family: "package" });
  if (name === "go" && /^(?:env|list|doc)$/.test(verb)) return read(`go ${verb}`, { family: "package" });
  if (verb && !BUILD_STEPS.test(verb)) {
    if (name === "cargo" || name === "go" || name === "dotnet" || name === "swift") {
      return unknown(`${name} ${verb}`, `${name} ${verb} is a plugin or a command Glyph does not know.`, { family: "package" });
    }
    // Gradle, Maven and friends: tasks and goals are project defined.
    return projectScript(name, verb);
  }
  return change(`${name}${verb ? ` ${verb}` : ""}`, { family: "package", impact: "Builds, tests or runs this project’s code on this machine." });
};

/** Variables that choose the shell make runs recipes with, its options or
 *  further makefiles. */
const MAKE_PROGRAM_VARIABLES = /^(?:SHELL|\.SHELLFLAGS|MAKESHELL|MAKEFLAGS|MFLAGS|GNUMAKEFLAGS|MAKEFILES)$/;

/** Make variables recipes commonly run as the command itself. */
const MAKE_COMMAND_VARIABLES = /^(?:RM|MKDIR|INSTALL|CP|MV|LN|PYTHON\d*|PERL|RUBY|NODE|NPM|GO|CARGO|DOCKER|SED|AWK|SH|BASH|MAKE|CMAKE|PIP\d*|JAVA|JAVAC|TAR|CURL|WGET|GIT|ECHO|PRINTF)$/;

/** Why a make variable set here could run a command: make puts its value
 *  into recipe lines the shell runs, so shell punctuation starts another
 *  command, and a command variable with arguments is another program. */
function makeVariableRisk(name: string, value: string): string | null {
  if (/[;|&<>()\n\\'"]/.test(value)) return `The make variable ${name} holds shell punctuation; make puts it into recipe lines the shell runs, where it can start another command.`;
  if (codeEnvironmentVariable(name, value)) return `It sets ${name}, which make runs as a command or passes to the compiler, to something other than a plain compiler or plain flags.`;
  if (MAKE_COMMAND_VARIABLES.test(name) && /\s/.test(value.trim())) return `It sets ${name}, which recipes run as a command, to a command with arguments.`;
  return null;
}

const make: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-C", "--directory", "-f", "--file", "--makefile", "-j", "--jobs", "-l", "--load-average", "-o", "-W", "-I", "--include-dir", "-E", "--eval", "--what-if", "--new-file", "--assume-new", "--old-file", "--assume-old"], booleans: ["-n", "--dry-run", "--just-print", "-k", "--keep-going", "-s", "--silent", "-B", "--always-make", "-q", "--question", "-i", "-e", "-r", "-R", "-w", "--no-print-directory", "-d", "--debug", "-p", "--print-data-base", "-t", "--touch", "-v", "--version", "-h", "--help"] }));
  const directory = option(parsed, "-C", "--directory");
  const folder = directory !== undefined ? { path: directory, moves: false } : undefined;
  if (hasOption(parsed, "-v", "--version", "-h", "--help") && parsed.positionals.length === 0) return read("make --version", { family: "package", folder });
  if (hasOption(parsed, "-E", "--eval")) return unknown("make --eval", "make --eval reads makefile text from the command line, which can run shell commands.", { family: "package", folder });
  if (optionValues(parsed, "-f", "--file", "--makefile").some((value) => value === null || value === "-" || /^\/dev\/(?:stdin|fd\/0)$/.test(value))) {
    return unknown("make -f -", "It reads a makefile from its input or one chosen when the command runs.", { family: "package", folder });
  }
  for (const word of parsed.positionals) {
    const at = word.value.indexOf("=");
    if (at < 0) continue;
    const name = word.value.slice(0, at).replace(/[:+?!]+$/, "").trim();
    // $(shell …), $(file >…) and backticks in a variable run or write
    // when make expands it; := expands it at once.
    if (runtimeWord(word) || /[$`]/.test(word.value.slice(at + 1))) {
      return unknown("make", `The make variable ${name || "set here"} holds a make function or text built when the command runs, which can run shell commands when make expands it.`, { family: "package", folder });
    }
    if (MAKE_PROGRAM_VARIABLES.test(name)) return unknown("make", `It sets ${name}, which changes the shell, options or makefiles make uses.`, { family: "package", folder });
    const risk = makeVariableRisk(name, word.value.slice(at + 1));
    if (risk) return unknown("make", risk, { family: "package", folder });
  }
  // make reads every environment variable as a make variable too.
  for (const [name, word] of input.env) {
    const risk = runtimeWord(word) ? null : makeVariableRisk(name, word.value);
    if (risk) return unknown("make", risk, { family: "package", folder });
  }
  // A dry run still reads the makefiles: $(shell …) in them runs, and so do
  // recipe lines marked +.
  if (hasOption(parsed, "-n", "--dry-run", "--just-print", "-q", "--question", "-p", "--print-data-base") && parsed.dynamic.length === 0) {
    return change("make (dry run)", { family: "package", folder, impact: "Reads the project’s makefiles, which can run commands even in a dry run." });
  }
  const targets = parsed.positionals.filter((word) => !/=/.test(word.value));
  if (targets.some((word) => word.dynamic)) return unknown("make", "The target is chosen when the command runs.", { family: "package", folder });
  if (!targets.length) return projectScript("make", "the default target", { folder });
  let verdict: ToolVerdict = change("make", { family: "package" });
  for (const target of targets) {
    const next = projectScript("make", target.value, { folder });
    if (RANK[next.risk] >= RANK[verdict.risk]) verdict = next;
  }
  return { ...verdict, folder };
};

const TEST_TOOLS = new Set(["pytest", "jest", "vitest", "mocha", "ava", "tap", "playwright", "cypress", "rspec", "phpunit", "tsc", "eslint", "ruff", "black", "mypy", "flake8", "pylint", "isort", "rubocop", "golangci-lint", "stylelint", "biome", "oxlint", "ctest", "cmake", "ninja", "meson", "bazel", "bazelisk", "buck", "buck2", "gcc", "g++", "clang", "clang++", "cc", "c++", "rustc", "javac", "kotlinc", "swiftc", "tox", "nox", "pre-commit", "vite", "webpack", "rollup", "esbuild", "parcel", "tsup", "jasmine", "karma", "storybook"]);
const LINT_ONLY = new Set(["shellcheck", "hadolint", "tflint", "actionlint", "markdownlint", "yamllint", "jsonlint", "kubeval", "kubeconform", "checkov", "tfsec", "trivy", "grype", "syft", "semgrep", "gitleaks", "trufflehog", "cloc", "tokei", "scc"]);

const testTool: ToolHandler = (input) => {
  if (onlyVersion(input.args)) return read(`${input.program} --version`, { family: "package" });
  if (input.program === "prettier" || input.program === "biome" || input.program === "eslint" || input.program === "ruff" || input.program === "black") {
    const writes = input.args.some((word) => /^(?:--write|-w|--fix|--apply|format)$/.test(word.value)) || (input.program === "black" && !input.args.some((word) => word.value === "--check" || word.value === "--diff"));
    if (!writes && input.program !== "eslint" && input.program !== "black") return read(input.program, { family: "package" });
  }
  return change(input.program, { family: "package", impact: "Runs this project’s tests, builds or tools on this machine. Glyph does not read their configuration." });
};

const lintOnly: ToolHandler = (input) => read(input.program, { family: "package", sensitive: input.program === "gitleaks" || input.program === "trufflehog" ? "secrets" : null });

const INTERPRETER_MODULES_LOCAL = new Set(["pytest", "unittest", "mypy", "black", "ruff", "flake8", "pylint", "isort", "pip", "venv", "build", "twine-check", "coverage", "tox", "nox", "doctest", "compileall", "py_compile", "ensurepip", "virtualenv"]);
/** Modules that run code given on the command line, or another script or
 *  module: their own verdict says nothing about what runs. */
const INTERPRETER_MODULES_RUN = new Set(["timeit", "cProfile", "profile", "trace", "pdb", "pydoc", "runpy", "code", "idlelib"]);

const deno: ToolHandler = (input) => {
  const verb = lit(input.args[0]) ?? "";
  if (onlyVersion(input.args)) return read("deno --version", { family: "interpreter" });
  if (/^(?:fmt|lint|check|doc|info|types|bench|test|coverage)$/.test(verb)) {
    return verb === "fmt" && !input.args.some((word) => word.value === "--check") ? change("deno fmt", { family: "package", writes: true }) : verb === "test" || verb === "bench" ? change(`deno ${verb}`, { family: "package" }) : read(`deno ${verb}`, { family: "package" });
  }
  if (verb === "task") return input.args[1] ? projectScript("deno task", input.args[1].dynamic ? "(chosen at run time)" : input.args[1].value) : read("deno task", { family: "package" });
  if (/^(?:install|add|remove|cache|compile|upgrade|outdated)$/.test(verb)) return change(`deno ${verb}`, { family: "package" });
  return unknown(`deno${verb ? ` ${verb}` : ""}`, "It runs code with Deno; Glyph does not read scripts.", { family: "interpreter" });
};

const taskRunner: ToolHandler = (input) => {
  const words = nonOptions(input.args);
  if (onlyVersion(input.args)) return read(`${input.program} --version`, { family: "package" });
  if (words.some((word) => word.dynamic)) return unknown(input.program, "The task is chosen when the command runs.", { family: "package" });
  const reaching = words.find((word) => SCRIPT_REACHES_INFRA.test(word.value));
  if (reaching) return projectScript(input.program, reaching.value);
  return change(input.program, { family: "package", impact: "Runs the project’s tasks on this machine. Glyph does not read what they do." });
};

const interpreter: ToolHandler = (input) => {
  const name = input.program;
  const args = input.args;
  if (!args.length) return unknown(name, `It opens an interactive ${name} session.`, { family: "interpreter" });
  if (onlyVersion(args) || (args.length === 1 && ["-version", "--version"].includes(args[0].value))) return read(`${name} --version`, { family: "interpreter" });
  const first = args[0].value;
  if (/^-[a-zA-Z]*[ce]$/.test(first) || first === "--eval" || first === "-e" || first === "-c" || first === "--print" || first === "-p" && name.startsWith("node")) {
    return unknown(`${name} ${first}`, `It runs inline ${name} code, which Glyph does not classify.`, { family: "interpreter" });
  }
  const moduleIndex = args.findIndex((word) => word.value === "-m");
  if (moduleIndex >= 0 && /^python/.test(name)) {
    const module = lit(args[moduleIndex + 1]) ?? "";
    // The same rules as pip itself: installing named packages is unknown.
    if (module === "pip") return pipHandler({ ...input, program: "pip", args: args.slice(moduleIndex + 2) });
    if (module === "json.tool") return read("python -m json.tool", { family: "interpreter" });
    if (INTERPRETER_MODULES_RUN.has(module)) return unknown(`python -m ${module}`, `python -m ${module} runs code given on the command line, or another script or module.`, { family: "interpreter" });
    if (module === "coverage" && args.slice(moduleIndex + 2).some((word) => word.value === "run")) {
      return unknown("python -m coverage run", "coverage run runs another script or module, which Glyph cannot read.", { family: "interpreter" });
    }
    if (INTERPRETER_MODULES_LOCAL.has(module)) return change(`python -m ${module}`, { family: "package", impact: "Runs this project’s tests or tools on this machine." });
    return unknown(`python -m ${module}`, `It runs the ${module || "chosen"} module, which Glyph cannot read.`, { family: "interpreter" });
  }
  const script = args.find((word) => !word.value.startsWith("-"));
  return unknown(`${name}${script ? ` ${script.value}` : ""}`, `It runs ${script ? script.value : "code"} with ${name}; Glyph does not read scripts.`, { family: "interpreter" });
};

const pipHandler: ToolHandler = (input) => {
  const verbWord = nonOptions(input.args)[0];
  const verb = lit(verbWord) ?? "";
  if (onlyVersion(input.args)) return read(`${input.program} --version`, { family: "package" });
  if (verb === "config") return packageConfig(input.program, input.args.slice(input.args.indexOf(verbWord) + 1));
  if (PACKAGE_READ.test(verb) || verb === "hash" || verb === "debug" || verb === "inspect") return read(`${input.program} ${verb}`, { family: "package" });
  // download and wheel build source packages, which runs their build code.
  if (verb === "install" || verb === "download" || verb === "wheel") {
    const after = input.args.slice(input.args.indexOf(verbWord) + 1);
    const sources = remoteSources(after);
    if (sources.length) return installsFrom(`${input.program} ${verb}`, sources);
    const named = namedPackages(after);
    if (named.length) return installsNamed(`${input.program} ${verb}`, named);
  }
  return change(`${input.program} ${verb}`.trim(), { family: "package", impact: "Installs or removes Python packages; install scripts may run." });
};

const twine: ToolHandler = (input) => {
  const verb = lit(input.args[0]) ?? "";
  return verb === "check" ? read("twine check", { family: "package" }) : change(`twine ${verb}`.trim(), { family: "package", infrastructure: true, impact: "Publishes a package to a registry." });
};

/* ── Remaining shell builtins ───────────────────────────────────────────── */

const historyCommand: ToolHandler = (input) => input.args.some((word) => /^-[a-zA-Z]*[cdw]/.test(word.value) || word.value === "-p")
  ? change(input.program, { family: "shell" })
  : read(input.program, { family: "shell", sensitive: "secrets", reasons: ["Shell history can contain credentials typed into earlier commands."] });

const setCommand: ToolHandler = (input) => input.args.length
  ? change("set", { family: "shell", impact: "Changes options of this shell." })
  : read("set", { family: "shell", sensitive: "secrets", reasons: ["It prints shell variables, which can contain credentials."] });

const shellState = (impact: string): ToolHandler => (input) => change(input.program, { family: "shell", impact, resources: shown(input.args, 3) });

/** hash, bind, bindkey, complete and compdef list their tables when given
 *  nothing (or only listing flags); with anything else they change what a
 *  later command name, key or completion runs. */
const lookupState = (listing: RegExp): ToolHandler => (input) => {
  if (input.args.every((word) => !word.dynamic && listing.test(word.value))) return read(input.program, { family: "shell" });
  if (input.program === "hash" && input.args.every((word) => !word.dynamic && word.value === "-r")) return change("hash -r", { family: "shell", impact: "Clears the shell’s command lookup table." });
  return unknown(input.program, `${input.program} with these arguments changes what a later command name, key or completion runs.`, { family: "shell", resources: shown(input.args, 3) });
};

const sourceCommand: ToolHandler = (input) => unknown(`${input.program} ${input.args[0]?.value ?? ""}`.trim(), "It runs a script in this shell; Glyph does not read scripts.", { family: "shell" });

const repeatCommand: ToolHandler = (input) => unknown(input.program, "It runs an earlier command again from the shell history, which Glyph cannot see.", { family: "shell" });

const trapCommand: ToolHandler = (input) => input.args.length <= 1 && input.args.every((word) => word.value === "-l" || word.value === "-p")
  ? read("trap", { family: "shell" }) : unknown("trap", "trap sets commands to run later on signals.", { family: "shell" });

const jobsControl: ToolHandler = (input) => unknown(input.program, `${input.program} resumes a job; Glyph cannot see what it is.`, { family: "shell" });

const printers: ToolHandler = (input) => {
  const at = input.program === "printf" ? input.args.findIndex((word) => word.value === "-v") : -1;
  if (at < 0) return read(input.program, { family: "shell" });
  const variable = input.args[at + 1];
  if (!variable || variable.dynamic || codeEnvironmentVariable(variable.value.replace(/\[.*$/, "")) || plantsSubstitution(variable.value)) {
    return unknown("printf -v", "printf -v sets a variable that changes which program runs, or one chosen when the command runs.", { family: "shell" });
  }
  // The stored text: $, a backtick, or an escape that prints one (\044,
  // \x24, \u0024) can make a command substitution that arithmetic runs.
  if (input.args.slice(at + 2).some((word) => runtimeWord(word) || /[$`]|\\(?:[0-7]|[xuU])/.test(word.value))) {
    return unknown("printf -v", `printf -v stores text in ${variable.value} that can hold a command substitution; arithmetic (let, (( )), [[ … -eq … ]]) would run it later.`, { family: "shell" });
  }
  return change("printf -v", { family: "shell" });
};

const printenv: ToolHandler = () => read("printenv", { family: "shell", sensitive: "secrets", reasons: ["It prints the environment, which can contain credentials."] });

const atCommand: ToolHandler = (input) => input.args.some((word) => word.value === "-l" || word.value === "-c") || input.program === "atq"
  ? read(input.program) : unknown(input.program, "It schedules commands to run later; Glyph cannot see them.");

const clipboard: ToolHandler = (input) => input.program === "pbpaste"
  ? read("pbpaste", { sensitive: "secrets", reasons: ["The clipboard can hold passwords and other secrets."] })
  : change(input.program, { impact: "Replaces the clipboard." });

const tcpdump: ToolHandler = (input) => input.args.some((word) => word.value === "-w") ? change("tcpdump -w", { writes: true, sensitive: "data" }) : read("tcpdump", { sensitive: "data", reasons: ["Captured traffic can contain credentials and customer data."] });

const nmap: ToolHandler = () => unknown("nmap", "Network scans can disrupt or alert other systems.", { family: "network", infrastructure: true });

/* ── Registry ───────────────────────────────────────────────────────────── */

const registry: Record<string, ToolHandler> = {
  cd: folderMove, pushd: folderMove, popd: folderMove, chdir: folderMove,
  export: exportVars, declare: exportVars, typeset: exportVars, local: exportVars, readonly: exportVars, unset: exportVars,
  eval: evalCommand, xargs, watch, find, fd, fdfind: fd,
  sed, gsed: sed, awk, gawk: awk, mawk: awk, nawk: awk, jq, yq: jq, gojq: jq, sort, tee,
  rm: rmLike, dd, cp: copyMove, mv: copyMove, install: copyMove, ln: copyMove, rsync,
  chmod: permission, chown: permission, chgrp: permission, chattr: permission, setfacl: permission, xattr: permission,
  mkdir: maker, touch: maker, mkfifo: maker, mktemp: maker,
  tar, gtar: tar, bsdtar: tar, zip: archive, unzip: archive, gzip: archive, gunzip: archive, bzip2: archive, bunzip2: archive,
  xz: archive, unxz: archive, zstd: archive, unzstd: archive, "7z": archive, "7za": archive, patch: maker,
  kill: processes, pkill: processes, killall: processes, skill: processes,
  systemctl, service, journalctl, dmesg, crontab, mount, umount: mount, swapon: mount, swapoff: mount,
  ip, ifconfig, iptables: firewall, ip6tables: firewall, nft: firewall, ufw: firewall, "firewall-cmd": firewall, pfctl: firewall,
  sysctl, hostname, hostnamectl: hostname, date: dateCommand, timedatectl: hostname,
  useradd: accounts, adduser: accounts, usermod: accounts, groupadd: accounts, groupmod: accounts, passwd: accounts, chpasswd: accounts, gpasswd: accounts, visudo: accounts, chsh: accounts, dscl: accounts,
  screen: multiplexer, tmux: multiplexer, zellij: multiplexer,
  "ssh-keygen": sshKeygen, "ssh-add": sshAdd, "ssh-keyscan": (input) => read("ssh-keyscan", { family: "ssh", resources: shown(nonOptions(input.args)) }),
  gpg, gpg2: gpg, openssl, security,
  defaults: macosSettings, scutil: macosSettings, networksetup: macosSettings, pmset: macosSettings, launchctl: macosSettings,
  tmutil: macosSettings, softwareupdate: macosSettings, plutil: macosSettings, csrutil: macosSettings, spctl: macosSettings, codesign: macosSettings,
  diskutil, open: opener, "xdg-open": opener, osascript: opener, start: opener, gio: opener,
  ssh, autossh: ssh, mosh, sshpass, scp, sftp, "ssh-copy-id": sshCopyId, sshfs,
  git: gitHandler, gh,
  curl, wget, http: httpie, https: httpie, xh: httpie, nc: rawNetwork, ncat: rawNetwork, netcat: rawNetwork, socat: rawNetwork, telnet: rawNetwork, nmap, tcpdump,
  psql, mysql, mariadb: mysql, sqlite3: sqlite, sqlite: sqlite, "redis-cli": redisCli, mongosh: mongo, mongo,
  pg_dump: dbDump, pg_dumpall: dbDump, mysqldump: dbDump, mariadump: dbDump, mongodump: dbDump, mongoexport: dbDump,
  pg_restore: dbDump, mongorestore: dbDump, mongoimport: dbDump, mysqlimport: dbDump, createdb: dbDump, createuser: dbDump, dropdb: dbDump, dropuser: dbDump,
  sqlcmd: sqlClient(["-Q", "-q"], ["-S"], ["-i"]), "clickhouse-client": sqlClient(["--query", "-q"], ["--host", "-h"], ["--queries-file"]), cqlsh: sqlClient(["-e", "--execute"], [], ["-f", "--file"]),
  ansible, "ansible-playbook": ansiblePlaybook, "ansible-vault": ansibleTools, "ansible-inventory": ansibleTools, "ansible-galaxy": ansibleTools, "ansible-config": ansibleTools, "ansible-doc": ansibleTools,
  vault,
  npm: nodePackage, pnpm: nodePackage, yarn: nodePackage, bun: nodePackage, npx, pnpx: npx, bunx: npx,
  pip: pipHandler, pip3: pipHandler, pipx: systemPackage, uv: systemPackage, poetry: systemPackage, pipenv: systemPackage, conda: systemPackage, mamba: systemPackage, micromamba: systemPackage,
  gem: systemPackage, bundle: systemPackage, bundler: systemPackage, composer: systemPackage, brew: systemPackage, port: systemPackage,
  apt: systemPackage, "apt-get": systemPackage, yum: systemPackage, dnf: systemPackage, zypper: systemPackage, apk: systemPackage, pacman: systemPackage,
  nix: systemPackage, "nix-env": systemPackage, snap: systemPackage, flatpak: systemPackage, mas: systemPackage, asdf: systemPackage, mise: systemPackage, rustup: systemPackage, sdk: systemPackage,
  twine,
  cargo: buildTool, go: buildTool, dotnet: buildTool, swift: buildTool, mvn: buildTool, gradle: buildTool, sbt: buildTool, lein: buildTool, mix: buildTool, xcodebuild: buildTool,
  make, gmake: make,
  python: interpreter, python2: interpreter, python3: interpreter, pypy: interpreter, pypy3: interpreter, node: interpreter, nodejs: interpreter,
  ruby: interpreter, perl: interpreter, php: interpreter, lua: interpreter, luajit: interpreter, rscript: interpreter, java: interpreter,
  kotlin: interpreter, scala: interpreter, groovy: interpreter, julia: interpreter, elixir: interpreter, erl: interpreter, "ts-node": interpreter, tsx: interpreter,
  deno, turbo: taskRunner, nx: taskRunner, lerna: taskRunner, just: taskRunner, task: taskRunner, rake: taskRunner, invoke: taskRunner, helmfile: (input) => genericVerbs(input, "kubernetes"),
  fish: (input) => unknown("fish", "Glyph does not read fish syntax.", { family: "shell", resources: shown(input.args, 2) }),
  pwsh: (input) => unknown(input.program, "Glyph does not read PowerShell.", { family: "shell" }), powershell: (input) => unknown(input.program, "Glyph does not read PowerShell.", { family: "shell" }),
  nu: (input) => unknown(input.program, "Glyph does not read Nushell.", { family: "shell" }), xonsh: (input) => unknown(input.program, "Glyph does not read xonsh.", { family: "shell" }),
  expect: (input) => unknown(input.program, "expect runs a script that types into other programs.", { family: "shell" }),
  history: historyCommand, fc: repeatCommand, r: repeatCommand, set: setCommand, trap: trapCommand,
  source: sourceCommand, ".": sourceCommand,
  alias: (input) => input.args.some((word) => word.value.includes("="))
    ? unknown("alias", "It defines an alias, which changes what later command names mean.", { family: "shell" })
    : read("alias", { family: "shell" }),
  unalias: shellState("Removes command aliases in this shell."),
  shopt: shellState("Changes options of this shell."), setopt: shellState("Changes options of this shell."), unsetopt: shellState("Changes options of this shell."),
  ulimit: (input) => input.args.length === 0 || input.args.every((word) => /^-[a-zA-Z]*a?$/.test(word.value) && input.args.length === 1) ? read("ulimit", { family: "shell" }) : change("ulimit", { family: "shell" }),
  umask: (input) => input.args.length === 0 || input.args.every((word) => word.value === "-S" || word.value === "-p") ? read("umask", { family: "shell" }) : change("umask", { family: "shell" }),
  hash: lookupState(/^-l$/), rehash: shellState("Changes the shell’s command lookup table."),
  bind: lookupState(/^-[pPlvVsSX]+$/), bindkey: lookupState(/^-[lL]$/),
  complete: lookupState(/^-p$/), compdef: lookupState(/^$/),
  let: evaluator, test: evaluator, "[": evaluator, "[[": evaluator, read: evaluator, getopts: evaluator,
  dc: (input) => unknown(input.program, "dc can run shell commands (its ! command)."),
  ldd: (input) => unknown(input.program, "ldd can run the program it inspects."),
  exit: shellState("Closes this shell."), logout: shellState("Closes this shell."), disown: shellState("Detaches jobs from this shell."),
  fg: jobsControl, bg: jobsControl, echo: printers, printf: printers, printenv,
  at: atCommand, batch: atCommand, atq: atCommand, atrm: (input) => change(input.program),
  pbcopy: clipboard, pbpaste: clipboard, xclip: clipboard, xsel: clipboard, "wl-copy": clipboard, "wl-paste": clipboard,
  screencapture: (input) => change(input.program, { writes: true }),
  stty: (input) => input.args.length === 0 || input.args.every((word) => word.value === "-a" || word.value === "size" || word.value === "-g") ? read("stty", { family: "shell" }) : change("stty", { family: "shell" }),
  route: (input) => input.args.some((word) => /^(?:add|delete|del|change|flush|replace)$/.test(word.value)) ? change("route", { impact: "Changes network routes on this machine." }) : read("route"),
  arp: (input) => input.args.some((word) => /^-[a-zA-Z]*[ds]/.test(word.value)) ? change("arp") : read("arp"),
  uniq: (input) => nonOptions(input.args).length >= 2 ? writerVerdict("uniq", [nonOptions(input.args)[1]]) : readerVerdict("uniq", input.args),
  wc: namesFrom, du: namesFrom, zstdcat,
  fuser: stops("k", "--kill", "Stops the processes using the files or ports."),
  ss: stops("K", "--kill", "Closes the network connections it finds."),
};

for (const name of READ_ONLY) if (!registry[name]) registry[name] = ls;
for (const name of Object.keys(READER_RULES)) registry[name] = ruledReader;
for (const name of Object.keys(DESTRUCTIVE_PROGRAMS)) registry[name] = destructiveProgram;
for (const name of EDITORS) registry[name] = editor;
for (const name of SHELLS) registry[name] = shell;
for (const name of TEST_TOOLS) registry[name] ??= testTool;
for (const name of ["prettier", "biome", "eslint", "ruff", "black"]) registry[name] = testTool;
for (const name of LINT_ONLY) registry[name] = lintOnly;
for (const [name, handler] of Object.entries(INFRA_HANDLERS)) registry[name] = handler;

/** mkfs.ext4, mkfs.apfs and friends. */
const mkfs: ToolHandler = (input) => destroy(input.program, "It formats a device, erasing what is on it.", { resources: shown(nonOptions(input.args)) });

/** Whether Glyph knows `name` as a program or builtin: a function by that
 *  name would run in its place afterwards. */
export function knownProgram(name: string): boolean {
  return toolHandler(name) !== undefined || READ_ONLY.has(name);
}

/** The handler for a program name, if Glyph knows it. */
export function toolHandler(name: string): ToolHandler | undefined {
  if (Object.prototype.hasOwnProperty.call(registry, name)) return registry[name];
  if (/^mkfs(?:\.|$)/.test(name) || /^newfs(?:_|$)/.test(name)) return mkfs;
  return undefined;
}

/** Exposed for the assignment-only path in the classifier. */
export const assignmentHandler: ToolHandler = exportVars;

export { genericVerbs };
