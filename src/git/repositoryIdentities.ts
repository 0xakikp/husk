/* The identities a repository acts with, kept apart (PHASE10B §12):

   - GitHub API: the account Glyph's own gh requests use for this
     repository (review status, checks, issues). Assigned in Glyph
     (connections/accountAssignments); gh's active account otherwise.
   - Git author and signing: what Git writes into each commit
     (commitIdentity.ts).
   - Transport: how Git signs in to the remote when it pushes. SSH uses SSH
     keys; HTTPS uses the credential helpers in Git config. gh's helper
     (`gh auth git-credential`) answers as gh's active account, whatever
     Glyph assigned.

   Everything is read locally through Git, and gh's active account through
   gh's own configuration. Nothing contacts a remote, nothing reads a
   credential, and a helper that is a command is named, never shown: its
   text can hold a token. Changing one identity never changes another. */

import { repositoryCommonDir, runGit, runGitOutput } from "./client";
import { listRemotes, type RemoteEntry } from "./workspaceActions";
import { summarizeRemote, type RemoteAddress } from "./commitIdentity";
import {
  accountName, readActiveGitHubAccount, validGitHubHost, validGitHubLogin,
  type AccountRef, type ActiveGitHubAccount, type GitHubAccount,
} from "../connections/connectionModel";
import {
  accountSourceText, effectiveAccount, getAccountStore, type AccountStore, type EffectiveAccount, type GitHubRemote, type RepositoryKey,
} from "../connections/accountAssignments";

const show = (text: string) => text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "�");

/** github.com, GitHub Enterprise Cloud (`*.ghe.com`), and any host where
 *  Glyph has seen a gh account (an Enterprise Server). */
export function gitHubHostCheck(store: AccountStore = getAccountStore()): (host: string) => boolean {
  const known = new Set(store.accounts.map((account) => account.host));
  return (host) => host === "github.com" || host.endsWith(".ghe.com") || known.has(host);
}

/** A remote address that names one GitHub repository: host, owner, name.
 *  `ssh.github.com` (SSH over port 443) is github.com. User information is
 *  ignored and never kept. */
export function parseGitHubRemote(url: string, isGitHubHost: (host: string) => boolean = gitHubHostCheck()): GitHubRemote | null {
  const value = url.trim();
  let host: string;
  let path: string;
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value)?.[1]?.toLowerCase();
  if (scheme) {
    if (!["https", "http", "ssh", "git+ssh", "ssh+git", "git"].includes(scheme)) return null;
    const rest = value.slice(scheme.length + 3);
    const end = rest.indexOf("/");
    if (end < 0 || /[?#]/.test(rest)) return null;
    const authority = rest.slice(0, end);
    const hostPort = authority.slice(authority.lastIndexOf("@") + 1);
    const colon = hostPort.lastIndexOf(":");
    const port = colon >= 0 ? hostPort.slice(colon + 1) : "";
    if (colon >= 0 && !/^\d{1,5}$/.test(port)) return null;
    host = (colon >= 0 ? hostPort.slice(0, colon) : hostPort).toLowerCase();
    // A web port is part of an Enterprise Server host's name; an SSH port is not.
    if (port && ((scheme === "https" && port !== "443") || (scheme === "http" && port !== "80"))) host = `${host}:${port}`;
    path = rest.slice(end + 1);
  } else {
    // Git's scp-like form: [user@]host:path, with no slash before the colon.
    const match = /^(?:[^@/\s]+@)?([^/:\s]+):([^\s]+)$/.exec(value);
    if (!match) return null;
    host = match[1].toLowerCase();
    path = match[2];
  }
  if (host === "ssh.github.com") host = "github.com";
  const parts = path.replace(/\/+$/, "").replace(/\.git$/i, "").split("/");
  if (parts.length !== 2 || parts.some((part) => !/^[A-Za-z0-9_.-]{1,100}$/.test(part) || part === "." || part === "..")) return null;
  if (!validGitHubHost(host) || !isGitHubHost(host)) return null;
  return { host, owner: parts[0], name: parts[1] };
}

/** The GitHub remote a repository is recognised by: `origin` when it is a
 *  GitHub repository, else the first remote (in Git's order) that is. */
export function keyRemote(remotes: readonly RemoteEntry[], isGitHubHost: (host: string) => boolean): { name: string; remote: GitHubRemote } | null {
  const candidates = [...remotes.filter((remote) => remote.name === "origin"), ...remotes.filter((remote) => remote.name !== "origin")];
  for (const entry of candidates) {
    const remote = entry.fetchUrls[0] ? parseGitHubRemote(entry.fetchUrls[0], isGitHubHost) : null;
    if (remote) return { name: entry.name, remote };
  }
  return null;
}

type ConfigPair = { key: string; value: string | null };

/** `git config -z --get-regexp`: "key LF value NUL", or "key NUL" for a key
 *  with no value. Section and variable names come lowercased; a subsection
 *  (a URL here) keeps its case. */
export function parseConfigPairs(out: string): ConfigPair[] {
  return out.split("\0").filter(Boolean).map((entry) => {
    const newline = entry.indexOf("\n");
    return newline < 0 ? { key: entry, value: null } : { key: entry.slice(0, newline), value: entry.slice(newline + 1) };
  });
}

type UrlParts = { scheme: string | null; user: string | null; host: string; port: string | null; path: string | null };

const DEFAULT_PORT: Record<string, string> = { https: "443", http: "80", ssh: "22", git: "9418" };

function decoded(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

/** `scheme://[user[:password]@]host[:port][/path]`, or without `scheme://`
 *  the partial form Git also accepts in a credential section. */
function urlParts(value: string): UrlParts | null {
  const match = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(value.trim());
  const scheme = match ? match[1].toLowerCase() : null;
  const rest = match ? match[2] : value.trim();
  const slash = rest.search(/[/?#]/);
  const authority = slash < 0 ? rest : rest.slice(0, slash);
  const tail = slash < 0 ? "" : rest.slice(slash).split(/[?#]/)[0];
  const at = authority.lastIndexOf("@");
  const user = at >= 0 ? decoded(authority.slice(0, at).split(":")[0]) : null;
  const hostPort = authority.slice(at + 1);
  const colon = hostPort.lastIndexOf(":");
  const host = (colon >= 0 && /^\d*$/.test(hostPort.slice(colon + 1)) ? hostPort.slice(0, colon) : hostPort).toLowerCase();
  if (!host) return null;
  let port = colon >= 0 && /^\d+$/.test(hostPort.slice(colon + 1)) ? hostPort.slice(colon + 1) : null;
  if (port && scheme && DEFAULT_PORT[scheme] === port) port = null;
  return { scheme, user, host, port, path: tail ? tail.replace(/\/{2,}/g, "/") : null };
}

/** One host label at a time; `*` stands for exactly one label. */
function hostMatches(pattern: string, host: string): boolean {
  const want = pattern.split("."), have = host.split(".");
  return want.length === have.length && want.every((label, index) => label === "*" || label === have[index]);
}

/** Whether `credential.<section>.*` applies to `url`, by Git's rules: the
 *  same scheme, host (with `*` labels), port and user when the section names
 *  one, and a path that the section's path is a prefix of, at a slash. A
 *  section without a scheme is a partial URL: host (and user, path) only. */
export function credentialSectionMatches(section: string, url: string): boolean {
  const want = urlParts(section), have = urlParts(url);
  if (!want || !have) return false;
  if (want.user !== null && want.user !== have.user) return false;
  if (want.scheme === null) {
    const host = want.port ? `${want.host}:${want.port}` : want.host;
    return host === (have.port ? `${have.host}:${have.port}` : have.host) && (want.path === null || want.path === have.path);
  }
  if (want.scheme !== have.scheme || !hostMatches(want.host, have.host) || want.port !== have.port) return false;
  const prefix = (want.path ?? "/").replace(/\/$/, "");
  const path = have.path ?? "/";
  return !prefix || path === prefix || path.startsWith(`${prefix}/`);
}

export type CredentialHelper =
  /** `gh auth git-credential`: gh's active account for the host. */
  | { kind: "gh" }
  /** `git credential-<name>`: osxkeychain, manager, store, cache… */
  | { kind: "named"; name: string }
  /** A shell command or a program's path. Not shown: it can hold a token. */
  | { kind: "command" };

const GH_HELPER = /(?:^|[\s/\\!'"])gh(?:\.exe)?['"]?\s+auth\s+git-credential(?:\s|$)/;

export function describeHelper(value: string): CredentialHelper {
  const text = value.trim();
  if (GH_HELPER.test(text)) return { kind: "gh" };
  if (text.startsWith("!") || /^(?:\/|[A-Za-z]:[\\/]|~)/.test(text)) return { kind: "command" };
  const name = text.split(/\s+/)[0] ?? "";
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/.test(name) ? { kind: "named", name } : { kind: "command" };
}

/** The helpers Git asks, in order, for `url`: every `credential.helper` and
 *  matching `credential.<url>.helper` in config order, an empty value
 *  clearing those before it. And the username Git sends them: the address's
 *  own, else the last matching `credential.username`. */
export function credentialHelpers(pairs: readonly ConfigPair[], url: string): { helpers: CredentialHelper[]; username: string | null } {
  let helpers: CredentialHelper[] = [];
  let username: string | null = null;
  for (const { key, value } of pairs) {
    const match = /^credential\.(?:(.+)\.)?(helper|username)$/.exec(key);
    if (!match || (match[1] !== undefined && !credentialSectionMatches(match[1], url))) continue;
    if (match[2] === "helper") helpers = value?.trim() ? [...helpers, describeHelper(value)] : [];
    else if (value?.trim()) username = value.trim();
  }
  const own = urlParts(url)?.user;
  return { helpers, username: own || username };
}

export type Transport = {
  remote: string;
  address: RemoteAddress;
  /** The GitHub repository it pushes to, when it is one. */
  github: GitHubRemote | null;
  /** Push addresses after the first (Git pushes to every one). */
  more: number;
  /** HTTPS: the helpers Git asks, in order, and the username it sends. */
  helpers: CredentialHelper[];
  username: string | null;
  /** SSH: core.sshCommand is set (not shown: it can name a key file). */
  sshCommand: boolean;
};

export function transportFor(remote: RemoteEntry, pairs: readonly ConfigPair[], isGitHubHost: (host: string) => boolean): Transport | null {
  const urls = remote.pushUrls.length ? remote.pushUrls : remote.fetchUrls;
  const url = urls[0];
  if (!url) return null;
  const address = summarizeRemote(url);
  const web = address.transport === "https" || address.transport === "http";
  const { helpers, username } = web ? credentialHelpers(pairs, url) : { helpers: [], username: null };
  return {
    remote: remote.name, address, github: parseGitHubRemote(url, isGitHubHost), more: urls.length - 1,
    // Only a login is kept: anything else (an address, a token) is not
    // compared and never shown.
    helpers, username: !address.credentials && username && validGitHubLogin(username) ? username : null,
    sshCommand: address.transport === "ssh" && pairs.some((pair) => pair.key === "core.sshcommand" && Boolean(pair.value?.trim())),
  };
}

export type RepositoryIdentities = {
  repoRoot: string;
  /** How the repository is recognised for assignments; null without a
   *  GitHub remote. */
  key: RepositoryKey | null;
  /** The remote `key` was read from. */
  keyRemoteName: string | null;
  /** True when the repository has remotes but none is a GitHub repository
   *  Glyph recognises (an SSH host alias, for one). */
  otherRemotes: boolean;
  /** How Git pushes the current branch: to its upstream's remote, else to
   *  the GitHub remote. */
  transport: Transport | null;
  /** gh's active account, per GitHub host involved. */
  active: readonly ActiveGitHubAccount[];
};

const CONFIG_KEYS = "^(credential\\..*|core\\.sshcommand)$";

async function credentialConfig(repoRoot: string): Promise<ConfigPair[]> {
  const out = await runGitOutput(["config", "-z", "--get-regexp", CONFIG_KEYS], repoRoot, { acceptedExitCodes: [1] });
  return out.exit_code === 0 ? parseConfigPairs(out.stdout) : [];
}

async function activeFor(hosts: readonly string[]): Promise<ActiveGitHubAccount[]> {
  // gh's active account is read from gh's configuration; a failure means
  // unknown, never a guess.
  return Promise.all([...new Set(hosts)].map((host) => readActiveGitHubAccount(host).catch(() => ({ host, login: null, envToken: null }))));
}

/** The repository key for a folder inside a repository (Glyph's own gh
 *  requests use it to find the assigned account). */
export async function readRepositoryKey(cwd: string): Promise<RepositoryKey | null> {
  const isGitHubHost = gitHubHostCheck();
  const [repository, top, remotes] = await Promise.all([
    repositoryCommonDir(cwd),
    runGit(["rev-parse", "--show-toplevel"], cwd),
    listRemotes(cwd),
  ]);
  const found = keyRemote(remotes, isGitHubHost);
  const root = top.replace(/\r?\n$/, "");
  return found && root ? { repository, root, remote: found.remote } : null;
}

/** Read again each time it is shown and just before a push or publish.
 *  `pushRemote`: the remote a push from here goes to, when known. */
export async function readRepositoryIdentities(repoRoot: string, pushRemote: string | null = null): Promise<RepositoryIdentities> {
  const isGitHubHost = gitHubHostCheck();
  const [repository, remotes, pairs] = await Promise.all([repositoryCommonDir(repoRoot), listRemotes(repoRoot), credentialConfig(repoRoot)]);
  const found = keyRemote(remotes, isGitHubHost);
  const pushEntry = remotes.find((remote) => remote.name === pushRemote) ?? remotes.find((remote) => remote.name === found?.name) ?? null;
  const transport = pushEntry ? transportFor(pushEntry, pairs, isGitHubHost) : null;
  const hosts = [found?.remote.host, transport?.github?.host].filter((host): host is string => Boolean(host));
  return {
    repoRoot,
    key: found ? { repository, root: repoRoot, remote: found.remote } : null,
    keyRemoteName: found?.name ?? null,
    otherRemotes: !found && remotes.length > 0,
    transport,
    active: await activeFor(hosts),
  };
}

/** Who a push signs in as. */
export type PushIdentity =
  /** gh's Git credential helper: gh's active account, or a token variable
   *  in the environment Glyph started in. */
  | { kind: "gh"; host: string; login: string | null; envToken: string | null }
  /** Another credential helper, as `username` when Git sends one. */
  | { kind: "helper"; helper: CredentialHelper; username: string | null; others: number }
  /** A password or token written in the remote's address. */
  | { kind: "address" }
  /** HTTPS without a credential helper: Git asks for a sign-in. */
  | { kind: "prompt" }
  /** SSH keys, chosen by SSH. */
  | { kind: "ssh"; command: boolean }
  | { kind: "none" };

export function pushIdentity(transport: Transport | null, active: readonly ActiveGitHubAccount[]): PushIdentity {
  if (!transport) return { kind: "none" };
  if (transport.address.transport === "ssh") return { kind: "ssh", command: transport.sshCommand };
  if (transport.address.transport !== "https" && transport.address.transport !== "http") return { kind: "none" };
  if (transport.address.credentials) return { kind: "address" };
  const [first, ...others] = transport.helpers;
  if (!first) return { kind: "prompt" };
  const host = transport.github?.host ?? transport.address.host ?? "";
  if (first.kind === "gh") {
    const mine = active.find((entry) => entry.host === host);
    return { kind: "gh", host, login: mine?.envToken ? null : mine?.login ?? null, envToken: mine?.envToken ?? null };
  }
  return { kind: "helper", helper: first, username: transport.username, others: others.length };
}

export function helperText(helper: CredentialHelper): string {
  if (helper.kind === "gh") return "gh’s Git credential helper";
  if (helper.kind === "command") return "a credential helper command in Git config";
  const known: Record<string, string> = {
    osxkeychain: "the macOS keychain (osxkeychain)", manager: "Git Credential Manager", "manager-core": "Git Credential Manager",
    store: "a plain-text file (credential store)", cache: "Git’s memory cache", libsecret: "the system keyring (libsecret)", wincred: "Windows Credential Manager",
  };
  return known[helper.name] ?? `git credential-${show(helper.name)}`;
}

/** "Pushes over HTTPS through gh’s Git credential helper, as fixture-work,
 *  gh’s active account." */
export function pushIdentityText(push: PushIdentity, transport: Transport | null, known: readonly GitHubAccount[] = []): string {
  const where = transport ? `${show(transport.remote)}${transport.address.host ? ` (${show(transport.address.host)})` : ""}` : "";
  switch (push.kind) {
    case "gh":
      if (push.envToken) return `Pushes to ${where} over HTTPS sign in with the token in ${push.envToken}, from the environment Glyph started in, through gh’s Git credential helper.`;
      return push.login
        ? `Pushes to ${where} over HTTPS sign in as ${accountName({ host: push.host, login: push.login }, known)}, gh’s active account, through gh’s Git credential helper.`
        : `Pushes to ${where} over HTTPS sign in as gh’s active account, through gh’s Git credential helper. Glyph could not read which account that is.`;
    case "helper":
      return `Pushes to ${where} over HTTPS sign in with ${helperText(push.helper)}${push.username ? ` as ${show(push.username)}` : ""}${push.others ? `, then ${push.others === 1 ? "one more helper" : `${push.others} more helpers`}` : ""}. Glyph cannot tell which GitHub account that sign-in belongs to.`;
    case "address": return `Pushes to ${where} sign in with the password or token written in its address.`;
    case "prompt": return `Pushes to ${where} over HTTPS have no credential helper: Git would ask for a sign-in, which Glyph cannot answer.`;
    case "ssh": return `Pushes to ${where} over SSH sign in with ${push.command ? "the SSH command set in Git config (core.sshCommand)" : "your SSH keys"}. Glyph cannot tell which GitHub account a key belongs to.`;
    case "none": return transport ? `Pushes to ${where} go to ${transport.address.transport === "local" || transport.address.transport === "file" ? "a folder on this computer" : "a remote that is not reached over HTTPS or SSH"}.` : "This branch has no remote to push to.";
  }
}

/** A push that will sign in as someone other than the account assigned for
 *  GitHub requests. Only an assignment (or a workspace default) can differ:
 *  with neither, both are gh's choice. */
export type PushMismatch = {
  assigned: AccountRef;
  source: EffectiveAccount;
  /** The login the push will use, when known. */
  uses: string | null;
  reason: "other-account" | "unknown-active" | "environment-token" | "other-user";
};

export function pushMismatch(effective: EffectiveAccount, push: PushIdentity): PushMismatch | null {
  if (effective.source === "gh-active" || !effective.account) return null;
  const assigned = effective.account;
  const same = (login: string) => login.toLowerCase() === assigned.login.toLowerCase();
  if (push.kind === "gh") {
    if (push.host !== effective.host) return null;
    if (push.envToken) return { assigned, source: effective, uses: null, reason: "environment-token" };
    if (!push.login) return { assigned, source: effective, uses: null, reason: "unknown-active" };
    return same(push.login) ? null : { assigned, source: effective, uses: push.login, reason: "other-account" };
  }
  if (push.kind === "helper" && push.username && !same(push.username)) return { assigned, source: effective, uses: push.username, reason: "other-user" };
  return null;
}

export function pushMismatchText(mismatch: PushMismatch, known: readonly GitHubAccount[] = []): string {
  const assigned = `${accountName(mismatch.assigned, known)} (${accountSourceText(mismatch.source)})`;
  switch (mismatch.reason) {
    case "other-account": return `This push signs in as ${accountName({ host: mismatch.assigned.host, login: mismatch.uses ?? "" }, known)}, gh’s active account, not as ${assigned}.`;
    case "unknown-active": return `This push signs in as gh’s active account, which Glyph could not read, so it may not be ${assigned}.`;
    case "environment-token": return `This push signs in with a token from the environment Glyph started in, not as ${assigned}.`;
    case "other-user": return `This push signs in as ${show(mismatch.uses ?? "")}, not as ${assigned}.`;
  }
}

/** How to make pushes use the assigned account: never done by Glyph. */
export const PUSH_MISMATCH_HELP = "Glyph does not change how Git signs in. To push as the assigned account, make it gh’s active account (gh auth switch) or change this repository’s remote or credential settings in a terminal.";

export function activeLogin(active: readonly ActiveGitHubAccount[], host: string): ActiveGitHubAccount | null {
  return active.find((entry) => entry.host === host) ?? null;
}

/** For the GitHub host a push goes to: the account Glyph's requests use
 *  there, and whether the push will sign in as someone else. */
export function identitiesMismatch(identities: RepositoryIdentities, store: AccountStore = getAccountStore()): PushMismatch | null {
  const host = identities.transport?.github?.host;
  if (!host) return null;
  const effective = effectiveAccount(identities.key, host, activeLogin(identities.active, host), store);
  return pushMismatch(effective, pushIdentity(identities.transport, identities.active));
}

/** Read just before a push or publish to `remote`. */
export async function checkPushAccount(repoRoot: string, remote: string): Promise<PushMismatch | null> {
  return identitiesMismatch(await readRepositoryIdentities(repoRoot, remote));
}

/** Whether a confirmed question still describes the push. */
export function sameMismatch(left: PushMismatch | null, right: PushMismatch | null): boolean {
  if (!left || !right) return left === right;
  return left.reason === right.reason && left.uses === right.uses && left.assigned.host === right.assigned.host
    && left.assigned.login.toLowerCase() === right.assigned.login.toLowerCase();
}
