/* Who a commit in this repository is recorded as, how it is signed, and how
   its remotes are reached (roadmap §5b and Multi-account developer
   identity). Everything comes from local evidence, through the same Git that
   commits, so `includeIf` files and environment variables count exactly as
   they do for a real commit. Nothing here contacts a remote.

   - The author is what `git var GIT_AUTHOR_IDENT` reports. A second read
     with user.useConfigOnly=true tells a configured author from Git's
     fallback: without an email in Git config (or GIT_AUTHOR_EMAIL), Git takes
     the EMAIL variable or guesses one from this computer's user and host
     names, and that address stays in every commit that is pushed.
   - Where each value comes from is read with `git config --show-scope
     --show-origin`.
   - Signing is reported as configured. The one failure stated is one Git
     enforces itself: SSH signing without a key.
   - Remote addresses are reduced to host and transport. An address that
     carries a password or token is flagged; it is never shown. */

import { runGitOutput } from "./client";
import { listRemotes } from "./workspaceActions";

export type ConfigEntry = { key: string; value: string | null; scope: string; origin: string };

const IDENTITY_KEYS = "^(user\\.(name|email|signingkey)|author\\.(name|email)|commit\\.gpgsign|gpg\\.format|gpg\\.ssh\\.defaultkeycommand)$";

/** `git config -z --show-scope --show-origin --get-regexp`: each entry is
 *  scope NUL origin NUL key, then LF and the value unless it has none. */
export function parseConfigEntries(out: string): ConfigEntry[] {
  const parts = out.split("\0");
  const entries: ConfigEntry[] = [];
  for (let index = 0; index + 2 < parts.length; index += 3) {
    const keyValue = parts[index + 2];
    const newline = keyValue.indexOf("\n");
    entries.push({
      scope: parts[index],
      origin: parts[index + 1].replace(/^file:/, ""),
      key: (newline < 0 ? keyValue : keyValue.slice(0, newline)).toLowerCase(),
      value: newline < 0 ? null : keyValue.slice(newline + 1),
    });
  }
  return entries;
}

/** The value Git uses: the last one read. */
function last(entries: readonly ConfigEntry[], key: string): ConfigEntry | undefined {
  for (let index = entries.length - 1; index >= 0; index--) if (entries[index].key === key) return entries[index];
  return undefined;
}

/** Git's boolean: a key with no value is true; so are true, yes, on and any
 *  non-zero number. */
export function gitBoolean(entry: ConfigEntry | undefined): boolean {
  if (!entry) return false;
  if (entry.value === null) return true;
  const value = entry.value.trim().toLowerCase();
  if (["true", "yes", "on"].includes(value)) return true;
  return /^-?\d+$/.test(value) && Number(value) !== 0;
}

/** "Name <email> 1735689600 +0100" */
export function parseIdent(line: string): { name: string; email: string } | null {
  const match = /^(.*) <([^<>]*)> \d+ [+-]\d{4}$/.exec(line.trim());
  return match ? { name: match[1], email: match[2] } : null;
}

export type ValueSource =
  | { kind: "config"; key: string; scope: string; origin: string }
  /** GIT_AUTHOR_NAME or GIT_AUTHOR_EMAIL in the environment Glyph started with. */
  | { kind: "environment" }
  /** Email: the EMAIL variable, or a guess from this computer's user and host
   *  names. Name: the account's full name on this computer. */
  | { kind: "fallback" };

export type CommitAuthor =
  | { status: "set"; name: string; email: string; nameSource: ValueSource; emailSource: ValueSource }
  /** Git would commit, with an email that is not in Git config. */
  | { status: "fallback"; name: string; email: string; nameSource: ValueSource; emailSource: ValueSource }
  /** Git refuses to commit. */
  | { status: "missing" };

/** Git trims these from both ends of a name or email when it writes the
 *  author (ident.c, `crud`). */
const withoutCrud = (value: string) => value.replace(/^[\u0000-\u0020,:;<>"\\']+|[\u0000-\u0020,:;<>"\\']+$/g, "");

function sourceOf(entries: readonly ConfigEntry[], keys: readonly string[], value: string, strict: boolean): ValueSource {
  for (const key of keys) {
    const entry = last(entries, key);
    if (entry && entry.value !== null && withoutCrud(entry.value) === value) return { kind: "config", key, scope: entry.scope, origin: entry.origin };
    // author.* outranks user.*: a set author.email is the one Git used.
    if (entry) break;
  }
  return strict ? { kind: "environment" } : { kind: "fallback" };
}

export type Signing =
  | { on: false }
  | { on: true; format: "openpgp" | "ssh" | "x509"; key: string | null; keySource: ValueSource | null; keyCommand: boolean };

function signingOf(entries: readonly ConfigEntry[]): Signing {
  if (!gitBoolean(last(entries, "commit.gpgsign"))) return { on: false };
  const format = (last(entries, "gpg.format")?.value ?? "openpgp").trim().toLowerCase();
  const key = last(entries, "user.signingkey");
  return {
    on: true,
    format: format === "ssh" || format === "x509" ? format : "openpgp",
    key: key?.value?.trim() || null,
    keySource: key?.value?.trim() ? { kind: "config", key: "user.signingkey", scope: key.scope, origin: key.origin } : null,
    keyCommand: Boolean(last(entries, "gpg.ssh.defaultkeycommand")?.value?.trim()),
  };
}

/** Git refuses to sign with SSH when neither a key nor a key command is set. */
export const signingWithoutKey = (signing: Signing) => signing.on && signing.format === "ssh" && !signing.key && !signing.keyCommand;

export type RemoteAddress = {
  host: string | null;
  transport: "https" | "http" | "ssh" | "git" | "file" | "local" | "other";
  /** A password, or a username that is an access token. */
  credentials: boolean;
};

const TOKEN_USER = /^(gh[pousr]_|github_pat_|glpat-)/;

function decoded(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

/** Host and transport only. Git's rules: a `scheme://` URL; else
 *  `[user@]host:path` when no slash comes before the first colon; else a
 *  path (a Windows drive letter is a path, not a host). */
export function summarizeRemote(url: string): RemoteAddress {
  const value = url.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value)?.[1]?.toLowerCase();
  if (scheme) {
    const authority = value.slice(scheme.length + 3).split(/[/?#]/)[0] ?? "";
    const at = authority.lastIndexOf("@");
    const userInfo = at >= 0 ? authority.slice(0, at) : "";
    const hostPort = at >= 0 ? authority.slice(at + 1) : authority;
    const separator = userInfo.indexOf(":");
    const user = separator >= 0 ? userInfo.slice(0, separator) : userInfo;
    const password = separator >= 0 ? userInfo.slice(separator + 1) : "";
    const host = (hostPort.startsWith("[") ? hostPort.slice(0, hostPort.indexOf("]") + 1) : hostPort.split(":")[0]) || null;
    const transport = scheme === "https" || scheme === "http" || scheme === "git" || scheme === "file" ? scheme
      : scheme === "ssh" || scheme === "git+ssh" || scheme === "ssh+git" ? "ssh" : "other";
    return { host: transport === "file" ? null : host, transport, credentials: Boolean(password) || TOKEN_USER.test(decoded(user)) };
  }
  if (/^[A-Za-z]:[\\/]/.test(value)) return { host: null, transport: "local", credentials: false };
  const colon = value.indexOf(":");
  if (colon > 0 && !value.slice(0, colon).includes("/")) {
    const left = value.slice(0, colon);
    return { host: left.slice(left.lastIndexOf("@") + 1) || null, transport: "ssh", credentials: false };
  }
  return { host: null, transport: "local", credentials: false };
}

/** The same address without its user information, or null when it has none
 *  or keeps a query (which may carry a token of its own). */
export function withoutCredentials(url: string): string | null {
  const value = url.trim();
  const match = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)(.*)$/i.exec(value);
  if (!match) return null;
  const at = match[2].lastIndexOf("@");
  if (at < 0 || match[3].includes("?")) return null;
  return `${match[1]}${match[2].slice(at + 1)}${match[3]}`;
}

export type RemoteIdentity = { name: string; fetch: RemoteAddress[]; push: RemoteAddress[]; pushConfigured: boolean };

export type CommitIdentity = { author: CommitAuthor; signing: Signing; remotes: RemoteIdentity[] | null };

async function authorAndConfig(repoRoot: string): Promise<{ author: CommitAuthor; entries: ConfigEntry[] }> {
  const [plain, strict, config] = await Promise.all([
    runGitOutput(["var", "GIT_AUTHOR_IDENT"], repoRoot, { acceptedExitCodes: [128] }),
    runGitOutput(["-c", "user.useConfigOnly=true", "var", "GIT_AUTHOR_IDENT"], repoRoot, { acceptedExitCodes: [128] }),
    runGitOutput(["config", "-z", "--show-scope", "--show-origin", "--get-regexp", IDENTITY_KEYS], repoRoot, { acceptedExitCodes: [1] }),
  ]);
  const entries = config.exit_code === 0 ? parseConfigEntries(config.stdout) : [];
  // Git's own message for an unusable guess names this computer's user and
  // host; only the outcome is kept.
  const ident = plain.exit_code === 0 ? parseIdent(plain.stdout) : null;
  if (!ident) return { author: { status: "missing" }, entries };
  const configured = strict.exit_code === 0;
  const nameSource = sourceOf(entries, ["author.name", "user.name"], ident.name, configured);
  const emailSource = sourceOf(entries, ["author.email", "user.email"], ident.email, configured);
  return { author: { status: emailSource.kind === "fallback" ? "fallback" : "set", ...ident, nameSource, emailSource }, entries };
}

/** The author and signing only: read again just before a commit. */
export async function readCommitAuthor(repoRoot: string): Promise<{ author: CommitAuthor; signing: Signing }> {
  const { author, entries } = await authorAndConfig(repoRoot);
  return { author, signing: signingOf(entries) };
}

/** Everything, for the identity details: read when the repository changes,
 *  after a commit, and each time the details are opened. */
export async function readCommitIdentity(repoRoot: string): Promise<CommitIdentity> {
  const [{ author, entries }, remotes, pushConfig] = await Promise.all([
    authorAndConfig(repoRoot),
    // A remote Git cannot describe leaves the author and signing readable.
    listRemotes(repoRoot).catch(() => null),
    runGitOutput(["config", "-z", "--name-only", "--get-regexp", "^remote\\..*\\.pushurl$"], repoRoot, { acceptedExitCodes: [1] }),
  ]);
  const pushConfigured = new Set(pushConfig.exit_code === 0
    ? pushConfig.stdout.split("\0").filter(Boolean).map((key) => key.replace(/^remote\./i, "").replace(/\.pushurl$/i, "")) : []);
  return {
    author,
    signing: signingOf(entries),
    remotes: remotes && remotes.map((remote) => ({
      name: remote.name,
      fetch: remote.fetchUrls.map(summarizeRemote),
      push: remote.pushUrls.map(summarizeRemote),
      pushConfigured: pushConfigured.has(remote.name),
    })),
  };
}

const CONTROL = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

/** Git writes the author into each commit as "Name <email>". */
export function checkAuthor(name: string, email: string): string | null {
  const person = name.trim(), address = email.trim();
  if (!person) return "Enter a name.";
  if (!address) return "Enter an email address.";
  if (CONTROL.test(person) || CONTROL.test(address)) return "Remove line breaks and control characters.";
  if (/[<>]/.test(person) || /[<>\s]/.test(address)) return "Names cannot contain < or >, and addresses cannot contain spaces, < or >.";
  if (person.startsWith("-") || address.startsWith("-")) return "A name or address cannot start with a hyphen.";
  if (!/^[^@]+@[^@]+$/.test(address)) return "Enter an address with one @, such as you@example.com.";
  if (person.length > 200 || address.length > 254) return "This name or address is too long.";
  return null;
}

/** Sets the author in this repository's own config, shared by its
 *  worktrees. Global config is never changed. */
export async function setRepositoryAuthor(repoRoot: string, name: string, email: string): Promise<void> {
  const problem = checkAuthor(name, email);
  if (problem) throw new Error(problem);
  await runGitOutput(["config", "--local", "user.name", name.trim()], repoRoot, { mutation: true });
  await runGitOutput(["config", "--local", "user.email", email.trim()], repoRoot, { mutation: true });
}

/** Removes a password or token from a remote's address, only for a remote
 *  with one address of that kind; the cleaned address is what was shown. */
export async function removeRemoteCredentials(repoRoot: string, remote: string, push: boolean): Promise<void> {
  const entry = (await listRemotes(repoRoot)).find((candidate) => candidate.name === remote);
  if (!entry) throw new Error(`The remote ${remote} no longer exists.`);
  if (push) {
    // Without its own push address, a remote pushes to its fetch address:
    // setting one here would add a push address, not clean one.
    const own = await runGitOutput(["config", "--get-all", `remote.${remote}.pushurl`], repoRoot, { acceptedExitCodes: [1] });
    if (own.exit_code !== 0) throw new Error(`${remote} has no separate push address.`);
  }
  const urls = push ? entry.pushUrls : entry.fetchUrls;
  if (urls.length !== 1) throw new Error(`${remote} has several ${push ? "push " : ""}addresses. Edit them in a terminal with git remote set-url.`);
  if (!summarizeRemote(urls[0]).credentials) return;
  const clean = withoutCredentials(urls[0]);
  if (!clean) throw new Error(`Glyph cannot remove the credentials from ${remote}’s address. Edit it in a terminal with git remote set-url.`);
  await runGitOutput(["remote", "set-url", ...(push ? ["--push"] : []), "--", remote, clean], repoRoot, { mutation: true });
}

/** The address a removal would save, for the confirmation. */
export async function cleanedAddress(repoRoot: string, remote: string, push: boolean): Promise<string | null> {
  const entry = (await listRemotes(repoRoot)).find((candidate) => candidate.name === remote);
  const urls = entry ? (push ? entry.pushUrls : entry.fetchUrls) : [];
  return urls.length === 1 ? withoutCredentials(urls[0]) : null;
}
