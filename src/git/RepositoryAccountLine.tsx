import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { GithubIcon } from "@hugeicons/core-free-icons";
import { displayEntryName } from "../explorer/entryNames";
import { openSettingsTo } from "../settings/settingsNavigation";
import { accountName, cliInfo, ghVersion, sameAccount, supportsChosenAccounts, type AccountRef, type CliInfo, type GitHubAccount } from "../connections/connectionModel";
import {
  assignAccount, assignmentsFull, effectiveAccount, MAX_ASSIGNMENTS, setWorkspaceDefault, useAccountStore, workspaceDefault, workspaceDefaultFor,
  type AccountStore, type EffectiveAccount,
} from "../connections/accountAssignments";
import {
  activeLogin, identitiesMismatch, pushIdentity, pushIdentityText, pushMismatchText, PUSH_MISMATCH_HELP, readRepositoryIdentities,
  type RepositoryIdentities,
} from "./repositoryIdentities";

/* "GitHub as …" in Source Control's repository header (PHASE10B §12): the
   account Glyph's own GitHub requests use for this repository, where that
   comes from, and on request the choice of account. Choosing changes one
   repository's assignment in Glyph and nothing else: not the commit author,
   not how Git pushes, not gh's active account, not another repository. */

export type IdentitiesRead = { root: string; value: RepositoryIdentities | null; error: string | null };

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause)).slice(0, 500);

/** Read when the repository or its push remote changes, after each commit
 *  attempt (`version`), on `reload`, and when the hosts Glyph has accounts
 *  on change: an account added in Settings, even in its own window, makes
 *  its host a GitHub host. Never on the status refresh. */
export function useRepositoryIdentities(repoRoot: string | null, pushRemote: string | null, version: number): { read: IdentitiesRead | null; reload: () => void } {
  const [read, setRead] = useState<IdentitiesRead | null>(null);
  const [again, setAgain] = useState(0);
  const hosts = [...new Set(useAccountStore().accounts.map((account) => account.host))].sort().join(" ");
  useEffect(() => {
    if (!repoRoot) { setRead(null); return; }
    let cancelled = false;
    readRepositoryIdentities(repoRoot, pushRemote).then(
      (value) => { if (!cancelled) setRead({ root: repoRoot, value, error: null }); },
      (cause) => { if (!cancelled) setRead({ root: repoRoot, value: null, error: message(cause) }); },
    );
    return () => { cancelled = true; };
  }, [repoRoot, pushRemote, version, again, hosts]);
  return { read: read && read.root === repoRoot ? read : null, reload: () => setAgain((value) => value + 1) };
}

const folderName = (path: string) => displayEntryName(path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path);
const trimmed = (path: string) => path.replace(/(.)[\\/]+$/, "$1");
const inside = (root: string, folder: string) => root === folder || root.startsWith(`${folder}/`) || root.startsWith(`${folder}\\`);

/** Who Glyph's requests use, for the line and the Context Bar. */
export function effectiveName(effective: EffectiveAccount, known: readonly GitHubAccount[]): string {
  if (effective.account) return accountName(effective.account, known);
  return effective.envToken ? `the token in ${effective.envToken}` : "gh’s active account";
}

/** "assigned", "default for clients", "gh’s active account, not assigned". */
export function shortSource(effective: EffectiveAccount): string {
  if (effective.source === "repository") return "assigned";
  if (effective.source === "workspace") return `default for ${folderName(effective.workspace ?? "")}`;
  return effective.account ? "gh’s active account, not assigned" : "not assigned";
}

/** What "No assignment" falls back to for this repository. */
function fallbackText(root: string, host: string, active: { login: string | null; envToken: string | null } | null, store: AccountStore): string {
  const fallback = workspaceDefaultFor(root, host, store);
  if (fallback) return `Use the default for ${folderName(fallback.workspace)}: ${accountName(fallback.account, store.accounts)}`;
  if (active?.envToken) return `Use gh’s own choice: the token in ${active.envToken}`;
  return active?.login ? `Use gh’s active account (${accountName({ host, login: active.login }, store.accounts)})` : "Use gh’s active account";
}

/** gh missing or too old to use a chosen account: nothing can be assigned. */
function ghProblem(info: CliInfo | null): string | null {
  if (!info) return null;
  if (!info.installed) return "The GitHub CLI is not installed, so Glyph cannot make GitHub requests or use a chosen account. Install gh, then add accounts in Settings → Connections.";
  if (ghVersion(info.version) && !supportsChosenAccounts(info.version)) {
    return `This GitHub CLI (${displayEntryName(info.version ?? "")}) keeps one account per host, so Glyph can use only gh’s active account. Glyph needs gh 2.40 or later to use a chosen one.`;
  }
  return null;
}

export function RepositoryAccountLine({ repoRoot, read, workspace, request, onRequestHandled, onReload }: {
  repoRoot: string;
  read: IdentitiesRead | null;
  /** The workspace folder: its default can cover this repository. */
  workspace: string;
  /** From the Command Center: open the choice. Handled once. */
  request: boolean;
  onRequestHandled: () => void;
  onReload: () => void;
}) {
  const store = useAccountStore();
  const [open, setOpen] = useState(false);
  const [gh, setGh] = useState<CliInfo | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const regionId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { setOpen(false); setStatus(null); }, [repoRoot]);
  useEffect(() => {
    if (!request) return;
    setOpen(true); setStatus(null); onReload();
    // Focus stays where the Command Center hands it back.
    toggleRef.current?.scrollIntoView?.({ block: "nearest" });
    onRequestHandled();
    // Only a new request opens it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // gh --version, locally: whether a chosen account can be used at all.
    cliInfo("gh").then((info) => { if (!cancelled) setGh(info); }, () => { if (!cancelled) setGh(null); });
    return () => { cancelled = true; };
  }, [open]);

  const identities = read?.value ?? null;
  const key = identities?.key ?? null;
  const host = key?.remote.host ?? null;
  const active = identities && host ? activeLogin(identities.active, host) : null;
  const effective = key && host ? effectiveAccount(key, host, active, store) : null;
  const mismatch = identities ? identitiesMismatch(identities, store) : null;
  if (!open && !effective) return null;

  const repository = key ? `${displayEntryName(key.remote.owner)}/${displayEntryName(key.remote.name)}` : "";
  const own = key && effective?.source === "repository" ? effective.account : null;
  const accounts = host ? store.accounts.filter((account) => account.host === host) : [];
  const problem = ghProblem(gh);
  const folder = trimmed(workspace);
  const covered = Boolean(key && folder && inside(key.root, folder));
  const workspaceChoice = covered && host ? workspaceDefault(folder, host, store) : null;

  const toggle = () => {
    if (!open) onReload();
    setOpen(!open); setStatus(null);
  };
  const close = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault(); event.stopPropagation(); setOpen(false); toggleRef.current?.focus();
  };
  const choose = (account: AccountRef | null) => {
    if (!key || !host) return;
    if (!assignAccount(key, account)) {
      setStatus(account && assignmentsFull(key)
        ? `Glyph keeps an account for at most ${MAX_ASSIGNMENTS} repositories, and none was changed. Set one you no longer use to no assignment first.`
        : "Glyph could not use that account here. Check it again in Settings → Connections.");
      return;
    }
    setStatus(account
      ? `Glyph’s GitHub requests for ${repository} now use ${accountName(account, store.accounts)}.`
      : `${repository} has no assignment now. ${fallbackText(key.root, host, active, store).replace(/^Use /, "Glyph’s requests use ")}.`);
  };
  const chooseDefault = (login: string) => {
    if (!host || !covered) return;
    const account = accounts.find((candidate) => candidate.login === login) ?? null;
    if (!setWorkspaceDefault(folder, host, account)) return;
    setStatus(account
      ? `Repositories in ${folderName(folder)} without their own assignment now use ${accountName(account, store.accounts)}.`
      : `Repositories in ${folderName(folder)} have no default account now.`);
  };

  // The account leads; where it comes from follows in the secondary tone,
  // as in the status bar's menu, and gives way first in a narrow sidebar.
  const line = !read ? "Reading the GitHub account…" : read.error ? "Could not read the GitHub account"
    : effective ? <>GitHub as {effectiveName(effective, store.accounts)}<span className="git-account-source"> · {shortSource(effective)}</span></> : "No GitHub remote";
  return <div className="git-identity git-account">
    <button type="button" ref={toggleRef} className="git-identity-toggle" data-problem={mismatch ? true : undefined} aria-expanded={open} aria-controls={regionId}
      title={effective ? `Glyph’s GitHub requests for this repository use ${effectiveName(effective, store.accounts)} (${shortSource(effective)}). Choose the account.` : "Choose the GitHub account for this repository"} onClick={toggle}>
      <HugeiconsIcon icon={GithubIcon} size={14} strokeWidth={1.7} aria-hidden="true" focusable="false" /><span className="git-identity-text">{line}</span><span className="git-identity-chevron" aria-hidden="true">⌄</span>
      {mismatch && <span className="git-account-mismatch">pushes as {mismatch.uses ? accountName({ host: mismatch.assigned.host, login: mismatch.uses }, store.accounts) : "another sign-in"}</span>}
    </button>
    {open && <div id={regionId} className="git-identity-details" role="region" aria-label="GitHub account for this repository" onKeyDown={close}>
      {read?.error && <p className="git-warning" role="alert">{read.error}</p>}
      {identities && !key && <p className="git-operation-note">{identities.otherRemotes
        ? "None of this repository’s remotes is a GitHub repository Glyph recognises, so its GitHub requests are gh’s own choice. An SSH host alias is not resolved: Glyph does not read SSH configuration."
        : "This repository has no GitHub remote. Add one, then choose an account here."}</p>}
      {key && host && effective && <>
        <p className="git-operation-note">Glyph’s GitHub requests for {repository}{host === "github.com" ? "" : ` on ${displayEntryName(host)}`} (review status, checks and issues) use:</p>
        {problem && <p className="git-warning" role="note">{problem}</p>}
        {accounts.length === 0 && <p className="git-operation-note">Glyph knows no GitHub accounts on {displayEntryName(host)} yet. Check the GitHub CLI’s accounts in Settings → Connections.</p>}
        <div className="git-account-choices" role="group" aria-label={`GitHub account for ${repository}`}>
          {accounts.map((account) => {
            const pressed = sameAccount(own, account);
            const tags = [
              active?.login && sameAccount(account, { host, login: active.login }) ? "gh’s active account" : null,
              account.inGh ? null : "not listed by gh at the last check",
              account.seen.state === "invalid" ? "sign-in failed at the last check" : null,
            ].filter(Boolean).join(" · ");
            return <button key={`${account.host}/${account.login}`} type="button" className="git-account-choice" aria-pressed={pressed}
              disabled={Boolean(problem) || (!account.inGh && !pressed)} onClick={() => choose(account)}>
              <span>{accountName(account, store.accounts)}</span>{tags && <span className="git-identity-source">{tags}</span>}
            </button>;
          })}
          <button type="button" className="git-account-choice" aria-pressed={!own} onClick={() => choose(null)}>
            <span>No assignment</span><span className="git-identity-source">{fallbackText(key.root, host, active, store)}</span>
          </button>
        </div>
        {status && <p className="git-operation-note" role="status">{status}</p>}
        {effective.stale && <p className="git-warning" role="note">An assignment kept from when this folder’s GitHub remote was {displayEntryName(effective.stale.remote)} is not used: the folder holds another repository now. Choosing an account replaces it.</p>}
        {covered && <label className="git-account-default">Default for repositories in {folderName(folder)} without their own
          <select value={workspaceChoice?.account.login ?? ""} disabled={Boolean(problem) && !workspaceChoice} onChange={(event) => chooseDefault(event.target.value)}>
            <option value="">None: gh’s active account</option>
            {accounts.filter((account) => account.inGh || sameAccount(account, workspaceChoice?.account)).map((account) => <option key={account.login} value={account.login} disabled={Boolean(problem)}>{accountName(account, store.accounts)}</option>)}
          </select>
        </label>}
        {identities?.transport && <p className="git-operation-note">{pushIdentityText(pushIdentity(identities.transport, identities.active), identities.transport, store.accounts)}</p>}
        {mismatch && <p className="git-warning" role="note">{pushMismatchText(mismatch, store.accounts)} {PUSH_MISMATCH_HELP}</p>}
        <p className="git-operation-note">This changes only Glyph’s own GitHub requests for this repository. The commit author, how Git pushes, gh’s active account and other repositories stay as they are.</p>
      </>}
      <div><button type="button" className="git-text-button git-account-manage" onClick={() => openSettingsTo("connections")}>Manage GitHub accounts in Settings…</button></div>
    </div>}
  </div>;
}
