import { getConnectionByHost, type SshConnection } from "./connectionManager";
import { sftpTargetFromConnection, validateSftpTarget, type SftpTarget } from "../remotes/sftpTarget";

/** The remote explorer, Ask Glyph's remote workspace and remote edits reach a
 * host through one identity string, the target label: `[user@]host[:port][ via jump]`.
 * It is canonical, so two terminals reach the same label only when Glyph
 * would open the same SSH connection, and it parses back into the explicit
 * user, port and jump host that `ssh` is given (remote.rs). A bare alias
 * means "whatever your SSH config says", which is what `ssh alias` does.
 * Identity files are remembered for this launch only; they choose how to
 * authenticate, not where. */
export type RemoteTarget = SftpTarget;

const identities = new Map<string, string>();
const NAME = String.raw`(?!-)[A-Za-z0-9_.%\[\]-]+`;
const LABEL = new RegExp(String.raw`^(?:([A-Za-z0-9_.-]+)@)?(\[[0-9A-Fa-f:.%]+\]|${NAME}|[0-9A-Fa-f:]+)(?::(\d{1,5}))?(?: via ((?!-)[A-Za-z0-9_.:@%\[\]-]+))?$`);

export function remoteTargetLabel(target: RemoteTarget): string {
  const valid = validateSftpTarget(target);
  return `${valid.user ? `${valid.user}@` : ""}${valid.host}${valid.port ? `:${valid.port}` : ""}${valid.jumpHost ? ` via ${valid.jumpHost}` : ""}`;
}

export function parseRemoteTargetLabel(label: string): RemoteTarget | null {
  const match = LABEL.exec(label.trim());
  if (!match) return null;
  const [, user, host, port, jumpHost] = match;
  try {
    return validateSftpTarget({ host, ...(user ? { user } : {}), ...(port ? { port: Number(port) } : {}), ...(jumpHost ? { jumpHost } : {}) });
  } catch {
    return null;
  }
}

/** Keep the identity file for this launch and return the label to use everywhere. */
export function rememberRemoteTarget(target: RemoteTarget): string {
  const label = remoteTargetLabel(target);
  if (target.identityFile) identities.set(label, target.identityFile);
  return label;
}

/** The exact target for a label, or an error: Glyph never guesses a host. */
export function resolveRemoteTarget(label: string): RemoteTarget {
  const target = parseRemoteTargetLabel(label);
  if (!target) throw new Error(`Glyph can't resolve the SSH target "${label}" safely, so it did not connect. Open the host from Remotes or from its SSH terminal again.`);
  const identityFile = identities.get(label);
  return identityFile ? { ...target, identityFile } : target;
}

/** A saved connection's label carries its explicit user, port and jump host;
 * a connection that inherits the SSH config keeps the alias alone. */
export function remoteLabelForConnection(connection: SshConnection): string {
  return rememberRemoteTarget(sftpTargetFromConnection(connection));
}

/** Home and the Command Center name hosts as typed or saved. A saved
 * connection with that host supplies its full target; anything else is an
 * SSH-config alias and resolves as `ssh <alias>` would. */
export function remoteLabelForHost(host: string): string | null {
  const saved = getConnectionByHost(host);
  if (saved) return remoteLabelForConnection(saved);
  const direct = parseRemoteTargetLabel(host);
  return direct ? remoteTargetLabel(direct) : null;
}

export type SshShellCommand = { remote: false } | { remote: true; label: string | null; reason?: string };

const SSH_FLAGS_WITH_VALUE = new Set(["-B", "-b", "-c", "-D", "-E", "-e", "-F", "-I", "-i", "-J", "-L", "-l", "-m", "-O", "-o", "-p", "-Q", "-R", "-S", "-W", "-w"]);
/** `-o` options that cannot change which host or account is reached. */
const HARMLESS_OPTIONS = new Set(["serveraliveinterval", "serveralivecountmax", "connecttimeout", "loglevel", "forwardagent", "forwardx11",
  "forwardx11trusted", "compression", "tcpkeepalive", "requesttty", "sendenv", "setenv", "stricthostkeychecking", "addkeystoagent",
  "identitiesonly", "preferredauthentications", "pubkeyauthentication", "passwordauthentication", "kbdinteractiveauthentication", "escapechar"]);
const MOSH_FLAGS_WITH_VALUE = new Set(["-p", "--ssh", "--server", "--predict", "--port"]);

function shellWords(command: string): string[] | null {
  if (/[\n\r\x00]/.test(command)) return null;
  const words: string[] = [];
  let word = "", quote = "", escaped = false;
  for (const char of command.trim()) {
    if (escaped) { word += char; escaped = false; }
    else if (char === "\\" && quote !== "'") escaped = true;
    else if (quote) { if (char === quote) quote = ""; else word += char; }
    else if (char === "'" || char === '"') quote = char;
    else if (/\s/.test(char)) { if (word) words.push(word); word = ""; }
    else word += char;
  }
  if (quote || escaped) return null;
  if (word) words.push(word);
  return words;
}

function destination(word: string): Partial<RemoteTarget> | null {
  const uri = /^ssh:\/\/(?:([^@/]+)@)?(\[[^\]]+\]|[^:/]+)(?::(\d{1,5}))?\/?$/.exec(word);
  if (uri) return { host: uri[2], ...(uri[1] ? { user: uri[1] } : {}), ...(uri[3] ? { port: Number(uri[3]) } : {}) };
  const at = word.lastIndexOf("@");
  return at >= 0 ? { host: word.slice(at + 1), user: word.slice(0, at) } : { host: word };
}

/** Read an interactive `ssh`/`mosh` command the way the explorer will have to
 * reproduce it. `-l`, `-p`, `-J` and `-i` are carried; options that could send
 * `ssh` somewhere else (`-F`, most `-o`, control sockets, mosh `--ssh`) make
 * the session remote with no usable target, and Glyph says why. */
export function parseSshShellCommand(command: string): SshShellCommand {
  const words = shellWords(command);
  if (!words) return { remote: false };
  while (words[0] === "command" || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0] ?? "")) words.shift();
  const executable = (words.shift() ?? "").split("/").pop();
  if (executable !== "ssh" && executable !== "mosh") return { remote: false };
  const refuse = (reason: string): SshShellCommand => ({ remote: true, label: null, reason });
  const target: Partial<RemoteTarget> = {};
  let dest: Partial<RemoteTarget> | null = null;
  let rawDest = "";
  let moshSsh: string | undefined;
  const withValue = executable === "ssh" ? SSH_FLAGS_WITH_VALUE : MOSH_FLAGS_WITH_VALUE;
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    if (word === "--") { rawDest = words[index + 1] ?? ""; dest = rawDest ? destination(rawDest) : null; break; }
    if (!word.startsWith("-")) { rawDest = word; dest = destination(word); break; }
    const flag = word.startsWith("--") ? word.split("=")[0] : word.slice(0, 2);
    const attached = word.startsWith("--") ? (word.includes("=") ? word.slice(word.indexOf("=") + 1) : undefined) : word.length > 2 ? word.slice(2) : undefined;
    let value: string | undefined;
    if (withValue.has(flag)) {
      value = attached ?? words[++index];
      if (value === undefined) return refuse("the SSH command is incomplete");
    } else if (word.length > 2 && !word.startsWith("--") && [...word.slice(1)].some((letter) => withValue.has(`-${letter}`))) {
      return refuse(`Glyph doesn't read combined SSH flags like ${word}`);
    }
    if (executable === "mosh") {
      if (flag === "--ssh") moshSsh = value;
      continue;
    }
    if (flag === "-l") target.user = value;
    else if (flag === "-p") { if (!/^\d{1,5}$/.test(value!)) return refuse("the SSH port is not a number"); target.port = Number(value); }
    else if (flag === "-J") target.jumpHost = value;
    else if (flag === "-i") target.identityFile = value;
    else if (flag === "-F") return refuse("ssh -F reads another SSH config, which can point the same name at a different host");
    else if (flag === "-o") { if (!HARMLESS_OPTIONS.has(value!.split("=")[0].trim().toLowerCase())) return refuse(`ssh -o ${value!.split("=")[0]} can change where the connection goes`); }
    else if (flag === "-S" || flag === "-O") return refuse("SSH control sockets can carry the connection elsewhere");
  }
  if (!dest) return refuse("the SSH command names no host");
  if (moshSsh !== undefined) {
    // mosh runs the given ssh command itself; read it with the same rules.
    const inner = parseSshShellCommand(`${moshSsh} -- ${rawDest}`);
    return inner.remote ? inner : refuse("mosh --ssh names a command Glyph can't read as ssh");
  }
  try {
    const merged = { ...dest, ...target, ...(target.user ?? dest.user ? { user: target.user ?? dest.user } : {}) };
    if (dest.user && target.user && dest.user !== target.user) return refuse("the SSH command names two different users");
    if (dest.port && target.port && dest.port !== target.port) return refuse("the SSH command names two different ports");
    return { remote: true, label: rememberRemoteTarget(validateSftpTarget({ ...merged, ...(merged.identityFile ? { authType: "key" } : {}) })) };
  } catch (error) {
    return refuse(error instanceof Error ? error.message : "the SSH target is not valid");
  }
}
