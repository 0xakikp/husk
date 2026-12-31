import { useSyncExternalStore } from "react";
import {
  sameAccount, validGitHubHost, validGitHubLogin,
  type AccountRef, type ActiveGitHubAccount, type GitHubAccount, type GitHubCliAccount,
} from "./connectionModel";

/* Which GitHub account Glyph uses for a repository (PHASE10B §12).

   - The accounts are the GitHub CLI's own. This store remembers the ones a
     check listed (Settings → Connections, on request), with a label for each.
     It holds no token and no address.
   - An assignment names one repository by two things: its shared Git
     directory, which every worktree of the repository has in common (as the
     publish guard's named branches, PHASE10B §8), and its GitHub remote
     (host/owner/name). A repository that moved has another directory, so it
     is not matched. A folder that now holds another repository (another
     remote) keeps its record, but the record is not used, and Source Control
     says so.
   - A workspace default covers the repositories inside that workspace folder
     that have no assignment of their own.
   - The effective account: the repository's assignment, else the workspace
     default, else gh's active account, said as such.
   - Nothing here assigns anything by itself. Every change is a person's
     explicit choice, and changing one repository never touches another. */

export type GitHubRemote = { host: string; owner: string; name: string };
export const remoteKey = (remote: GitHubRemote) => `${remote.host}/${remote.owner}/${remote.name}`.toLowerCase();

/** How a repository is recognised: its shared Git directory, its top folder
 *  (for workspace defaults) and its GitHub remote. */
export type RepositoryKey = { repository: string; root: string; remote: GitHubRemote };

export type AccountAssignment = { repository: string; remote: string; account: AccountRef; at: number };
export type WorkspaceDefault = { workspace: string; account: AccountRef; at: number };
/** gh auth login was staged; the active account before it, to offer back. */
export type PendingSignIn = { host: string; previous: string | null; at: number };

export type AccountStore = {
  accounts: readonly GitHubAccount[];
  /** Removed in Glyph while gh may still have them: not re-added by a check. */
  removed: readonly AccountRef[];
  /** The last check (gh auth status), as gh listed it. */
  listed: readonly GitHubCliAccount[];
  checkedAt: number | null;
  assignments: readonly AccountAssignment[];
  defaults: readonly WorkspaceDefault[];
  pendingSignIn: PendingSignIn | null;
};

export const ACCOUNT_STORE_KEY = "glyph.github.identity.v1";
const MAX_ACCOUNTS = 32;
export const MAX_ASSIGNMENTS = 256;
const MAX_DEFAULTS = 64;
const MAX_LABEL = 40;
const EMPTY: AccountStore = { accounts: [], removed: [], listed: [], checkedAt: null, assignments: [], defaults: [], pendingSignIn: null };

const record = (value: unknown): Record<string, unknown> | null => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const time = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
const folder = (value: unknown): string | null => {
  if (typeof value !== "string" || !value || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) return null;
  return value.replace(/(.)[\\/]+$/, "$1");
};

export function accountRef(value: unknown): AccountRef | null {
  const entry = record(value);
  if (!entry || typeof entry.host !== "string" || typeof entry.login !== "string") return null;
  return validGitHubHost(entry.host) && validGitHubLogin(entry.login) ? { host: entry.host, login: entry.login } : null;
}

/** A label is shown text: control and bidirectional characters removed. */
export function cleanLabel(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, MAX_LABEL).trim();
  return text || undefined;
}

function listedAccount(value: unknown): GitHubCliAccount | null {
  const entry = record(value);
  const ref = accountRef(entry);
  if (!entry || !ref) return null;
  return { ...ref, active: entry.active === true, state: entry.state === "invalid" ? "invalid" : "ok", storage: typeof entry.storage === "string" ? entry.storage.slice(0, 40) : null };
}

/** Read defensively: anything malformed is dropped, and every list is capped. */
export function parseAccountStore(raw: string | null): AccountStore {
  let value: unknown;
  try { value = raw ? JSON.parse(raw) : null; } catch { return EMPTY; }
  const root = record(value);
  if (!root) return EMPTY;
  const list = (key: string) => Array.isArray(root[key]) ? root[key] as unknown[] : [];
  const accounts: GitHubAccount[] = [];
  for (const item of list("accounts")) {
    const entry = record(item); const ref = accountRef(entry); const seen = record(entry?.seen);
    if (!entry || !ref || accounts.some((known) => sameAccount(known, ref))) continue;
    const label = cleanLabel(entry.label);
    accounts.push({ ...ref, ...(label ? { label } : {}), inGh: entry.inGh !== false,
      seen: { active: seen?.active === true, state: seen?.state === "invalid" ? "invalid" : "ok", storage: typeof seen?.storage === "string" ? seen.storage.slice(0, 40) : null, at: time(seen?.at) } });
  }
  const removed = list("removed").map(accountRef).filter((ref): ref is AccountRef => Boolean(ref)).slice(-64);
  const assignments: AccountAssignment[] = [];
  for (const item of list("assignments")) {
    const entry = record(item); const repository = folder(entry?.repository); const account = accountRef(entry?.account);
    const remote = typeof entry?.remote === "string" && /^[a-z0-9.:-]+\/[^/\s]+\/[^/\s]+$/.test(entry.remote) ? entry.remote : null;
    if (!repository || !account || !remote) continue;
    // One record per repository: the latest wins.
    const at = assignments.findIndex((existing) => existing.repository === repository);
    if (at >= 0) assignments.splice(at, 1);
    assignments.push({ repository, remote, account, at: time(entry?.at) });
  }
  const defaults: WorkspaceDefault[] = [];
  for (const item of list("defaults")) {
    const entry = record(item); const workspace = folder(entry?.workspace); const account = accountRef(entry?.account);
    if (!workspace || !account) continue;
    const at = defaults.findIndex((existing) => existing.workspace === workspace && existing.account.host === account.host);
    if (at >= 0) defaults.splice(at, 1);
    defaults.push({ workspace, account, at: time(entry?.at) });
  }
  const pending = record(root.pendingSignIn);
  const pendingHost = typeof pending?.host === "string" && validGitHubHost(pending.host) ? pending.host : null;
  return {
    accounts: accounts.slice(0, MAX_ACCOUNTS),
    removed,
    listed: list("listed").map(listedAccount).filter((entry): entry is GitHubCliAccount => Boolean(entry)).slice(0, MAX_ACCOUNTS),
    checkedAt: typeof root.checkedAt === "number" && Number.isFinite(root.checkedAt) ? root.checkedAt : null,
    assignments: assignments.slice(-MAX_ASSIGNMENTS),
    defaults: defaults.slice(-MAX_DEFAULTS),
    pendingSignIn: pending && pendingHost ? { host: pendingHost, previous: typeof pending.previous === "string" && validGitHubLogin(pending.previous) ? pending.previous : null, at: time(pending.at) } : null,
  };
}

let current: AccountStore = EMPTY;
const storage = (): Storage | null => { try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; } };
try { current = parseAccountStore(storage()?.getItem(ACCOUNT_STORE_KEY) ?? null); } catch { current = EMPTY; }
const listeners = new Set<() => void>();

function commit(next: AccountStore): void {
  current = next;
  try { storage()?.setItem(ACCOUNT_STORE_KEY, JSON.stringify(current)); } catch { /* Kept for this session only. */ }
  for (const listener of [...listeners]) listener();
}

// Settings can open in a window of its own: follow changes made there.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== ACCOUNT_STORE_KEY) return;
    current = parseAccountStore(event.newValue);
    for (const listener of [...listeners]) listener();
  });
}

export const getAccountStore = (): AccountStore => current;
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function useAccountStore(): AccountStore {
  return useSyncExternalStore(subscribe, getAccountStore);
}

/** Accounts Glyph knows, on one host or all. */
export function knownAccounts(host?: string, store: AccountStore = current): readonly GitHubAccount[] {
  return host ? store.accounts.filter((account) => account.host === host) : store.accounts;
}

/** A check the person asked for (gh auth status): remember what gh listed.
 *  New accounts are added, unless they were removed in Glyph; accounts gh no
 *  longer lists stay, marked, with their assignments. Nothing is assigned. */
export function recordAccountCheck(listed: readonly GitHubCliAccount[], at = Date.now()): void {
  const valid = listed.filter((entry) => validGitHubHost(entry.host) && validGitHubLogin(entry.login));
  const seen = (entry: GitHubCliAccount) => ({ active: entry.active, state: entry.state, storage: entry.storage, at });
  const accounts: GitHubAccount[] = current.accounts.map((account) => {
    const entry = valid.find((candidate) => sameAccount(candidate, account));
    return entry ? { ...account, login: entry.login, seen: seen(entry), inGh: true } : { ...account, inGh: false };
  });
  for (const entry of valid) {
    if (accounts.some((account) => sameAccount(account, entry)) || current.removed.some((removed) => sameAccount(removed, entry))) continue;
    accounts.push({ host: entry.host, login: entry.login, seen: seen(entry), inGh: true });
  }
  commit({ ...current, accounts: accounts.slice(0, MAX_ACCOUNTS), listed: valid.slice(0, MAX_ACCOUNTS), checkedAt: at });
}

export function setAccountLabel(account: AccountRef, label: string): void {
  const text = cleanLabel(label);
  if (!current.accounts.some((known) => sameAccount(known, account))) return;
  commit({ ...current, accounts: current.accounts.map((known) => {
    if (!sameAccount(known, account)) return known;
    const { label: _previous, ...rest } = known;
    return text ? { ...rest, label: text } : rest;
  }) });
}

/** Forget an account in Glyph only, with every assignment and default that
 *  uses it. gh keeps its sign-in; nothing outside Glyph changes. */
export function forgetAccount(account: AccountRef): void {
  const ref = { host: account.host, login: account.login };
  commit({
    ...current,
    accounts: current.accounts.filter((known) => !sameAccount(known, ref)),
    removed: [...current.removed.filter((removed) => !sameAccount(removed, ref)), ref].slice(-64),
    assignments: current.assignments.filter((assignment) => !sameAccount(assignment.account, ref)),
    defaults: current.defaults.filter((entry) => !sameAccount(entry.account, ref)),
  });
}

/** Use an account removed in Glyph again, if the last check listed it. */
export function restoreAccount(account: AccountRef): void {
  const entry = current.listed.find((candidate) => sameAccount(candidate, account));
  const removed = current.removed.filter((candidate) => !sameAccount(candidate, account));
  const accounts = entry && !current.accounts.some((known) => sameAccount(known, entry))
    ? [...current.accounts, { host: entry.host, login: entry.login, seen: { active: entry.active, state: entry.state, storage: entry.storage, at: current.checkedAt ?? 0 }, inGh: true }]
    : current.accounts;
  commit({ ...current, removed, accounts: accounts.slice(0, MAX_ACCOUNTS) });
}

const usable = (account: AccountRef) => current.accounts.some((known) => sameAccount(known, account));

/** Every assignment slot is taken and none is this repository's: a new one
 *  is refused rather than dropping the oldest without a word. */
export function assignmentsFull(key: RepositoryKey, store: AccountStore = current): boolean {
  const repository = folder(key.repository);
  return store.assignments.length >= MAX_ASSIGNMENTS && !store.assignments.some((assignment) => assignment.repository === repository);
}

/** Use `account` for this repository, or no assignment (null). Only an
 *  account Glyph knows, on the repository's GitHub host. Replaces any record
 *  for the repository's directory, including one for an earlier remote. */
export function assignAccount(key: RepositoryKey, account: AccountRef | null, at = Date.now()): boolean {
  const repository = folder(key.repository);
  if (!repository) return false;
  if (account && (account.host !== key.remote.host || !usable(account) || assignmentsFull(key))) return false;
  const others = current.assignments.filter((assignment) => assignment.repository !== repository);
  const known = account && current.accounts.find((candidate) => sameAccount(candidate, account));
  commit({ ...current, assignments: (known ? [...others, { repository, remote: remoteKey(key.remote), account: { host: known.host, login: known.login }, at }] : others).slice(-MAX_ASSIGNMENTS) });
  return true;
}

/** The default for repositories inside `workspace` on the account's host,
 *  or none for `host` (null). */
export function setWorkspaceDefault(workspace: string, host: string, account: AccountRef | null, at = Date.now()): boolean {
  const path = folder(workspace);
  if (!path || (account && (account.host !== host || !usable(account)))) return false;
  const others = current.defaults.filter((entry) => !(entry.workspace === path && entry.account.host === host));
  const known = account && current.accounts.find((candidate) => sameAccount(candidate, account));
  commit({ ...current, defaults: (known ? [...others, { workspace: path, account: { host: known.host, login: known.login }, at }] : others).slice(-MAX_DEFAULTS) });
  return true;
}

const inside = (root: string, workspace: string) => root === workspace || root.startsWith(`${workspace}/`) || root.startsWith(`${workspace}\\`);

/** The workspace default that covers a repository's top folder: the closest
 *  workspace folder above it with a default on `host`. */
export function workspaceDefaultFor(root: string, host: string, store: AccountStore = current): WorkspaceDefault | null {
  const path = folder(root);
  if (!path) return null;
  return store.defaults.filter((entry) => entry.account.host === host && inside(path, entry.workspace))
    .sort((left, right) => right.workspace.length - left.workspace.length)[0] ?? null;
}

export function workspaceDefault(workspace: string, host: string, store: AccountStore = current): WorkspaceDefault | null {
  const path = folder(workspace);
  return store.defaults.find((entry) => entry.workspace === path && entry.account.host === host) ?? null;
}

export function assignmentsUsing(account: AccountRef, store: AccountStore = current): { repositories: number; workspaces: number } {
  return {
    repositories: store.assignments.filter((assignment) => sameAccount(assignment.account, account)).length,
    workspaces: store.defaults.filter((entry) => sameAccount(entry.account, account)).length,
  };
}

export type AccountSource = "repository" | "workspace" | "gh-active";

export type EffectiveAccount = {
  host: string;
  /** Null: gh's active account, whose login is not known here. */
  account: AccountRef | null;
  source: AccountSource;
  /** The workspace folder whose default applies. */
  workspace?: string;
  /** Kept for this repository's directory from when its GitHub remote was
   *  another one. Not used. */
  stale?: AccountAssignment;
  /** gh's own choice is a token in this environment variable, not its
   *  active account (only when nothing is assigned). */
  envToken?: string;
};

/** The account Glyph's GitHub requests for a repository use on `host`. */
export function effectiveAccount(key: RepositoryKey | null, host: string, active: ActiveGitHubAccount | null, store: AccountStore = current): EffectiveAccount {
  let stale: AccountAssignment | undefined;
  if (key) {
    const own = store.assignments.find((assignment) => assignment.repository === folder(key.repository));
    if (own && own.remote === remoteKey(key.remote)) {
      if (own.account.host === host) return { host, account: own.account, source: "repository" };
    } else if (own) stale = own;
    const fallback = workspaceDefaultFor(key.root, host, store);
    if (fallback) return { host, account: fallback.account, source: "workspace", workspace: fallback.workspace, ...(stale ? { stale } : {}) };
  }
  const mine = active && active.host === host ? active : null;
  const login = mine && !mine.envToken ? mine.login : null;
  return { host, account: login ? { host, login } : null, source: "gh-active", ...(mine?.envToken ? { envToken: mine.envToken } : {}), ...(stale ? { stale } : {}) };
}

const folderName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;

/** Where the effective account comes from, in the interface's words. */
export function accountSourceText(effective: EffectiveAccount): string {
  if (effective.source === "repository") return "assigned to this repository";
  if (effective.source === "workspace") return `the default for ${folderName(effective.workspace ?? "")}`;
  return effective.envToken ? `gh uses ${effective.envToken} from the environment Glyph started in` : "gh’s active account, not assigned";
}

/** gh auth login was staged for `host`; `previous` was gh's active account. */
export function notePendingSignIn(host: string, previous: string | null, at = Date.now()): void {
  if (!validGitHubHost(host)) return;
  commit({ ...current, pendingSignIn: { host, previous: previous && validGitHubLogin(previous) ? previous : null, at } });
}

export function clearPendingSignIn(): void {
  if (current.pendingSignIn) commit({ ...current, pendingSignIn: null });
}

/** For tests: start from a given store (or empty), without other windows. */
export function resetAccountStore(next: AccountStore = EMPTY): void {
  commit(next);
}
