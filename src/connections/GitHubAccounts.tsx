import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { displayEntryName } from "../explorer/entryNames";
import {
  accountName, readActiveGitHubAccount, readGitHubAccounts, sameAccount, supportsChosenAccounts, ghVersion, validGitHubHost,
  type AccountRef, type CliInfo, type GitHubAccount,
} from "./connectionModel";
import {
  assignmentsUsing, clearPendingSignIn, forgetAccount, notePendingSignIn, recordAccountCheck, restoreAccount, setAccountLabel,
  setWorkspaceDefault, useAccountStore, workspaceDefault,
} from "./accountAssignments";
import { gitHubCliCommand, stageGitHubCommand, type GitHubCliStep } from "./stageGitHubCommand";

/* Settings → Connections → GitHub (PHASE10B §12): the GitHub CLI's accounts
   as Glyph knows them. Adding, signing in and signing out are gh's own
   commands, which Glyph types into a terminal for the person to run; it never
   runs them, never switches gh's active account and holds no token.
   Removing an account here forgets it in Glyph only. */

const show = displayEntryName;
const folderName = (path: string) => show(path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path);
const text = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500);
const when = (at: number) => new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** What removing an account from Glyph changes, for its confirmation. */
export function removalText(used: { repositories: number; workspaces: number }): string {
  const count = [used.repositories ? plural(used.repositories, "repository", "repositories") : "", used.workspaces ? plural(used.workspaces, "workspace default", "workspace defaults") : ""].filter(Boolean).join(" and ");
  const verbs = used.repositories + used.workspaces === 1 ? "uses it goes back" : "use it go back";
  return `Glyph forgets it and its label${count ? `, and the ${count} that ${verbs} to a workspace default or gh’s active account` : ""}. The GitHub CLI keeps its sign-in, and nothing outside Glyph changes.`;
}

type Staged = { step: GitHubCliStep; command: string; error: string | null };

/** gh's active login for `host`, read locally; unknown on any failure. */
const activeBefore = (host: string) => readActiveGitHubAccount(host).then((active) => active.envToken ? null : active.login, () => null);

function LabelField({ account }: { account: GitHubAccount }) {
  const [value, setValue] = useState(account.label ?? "");
  useEffect(() => { setValue(account.label ?? ""); }, [account.label]);
  const save = () => { if ((account.label ?? "") !== value.trim()) setAccountLabel(account, value); };
  return <input className="conn-account-label" aria-label={`Label for ${account.login} on ${account.host}`} placeholder="Label, such as Work" maxLength={40}
    value={value} onChange={(event) => setValue(event.target.value)} onBlur={save}
    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); save(); } if (event.key === "Escape") { setValue(account.label ?? ""); } }} />;
}

export function GitHubAccounts({ gh, workspace, mcpGitHub }: { gh: CliInfo | null; workspace: string; mcpGitHub: boolean }) {
  const store = useAccountStore();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [removing, setRemoving] = useState<GitHubAccount | null>(null);
  const [removedNow, setRemovedNow] = useState<AccountRef | null>(null);
  const [adding, setAdding] = useState(false);
  const [host, setHost] = useState("github.com");
  const [staged, setStaged] = useState<Staged | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const confirmId = useId();
  const installed = Boolean(gh?.installed);
  const tooOld = installed && Boolean(ghVersion(gh?.version)) && !supportsChosenAccounts(gh?.version);

  useEffect(() => { if (removing) confirmRef.current?.focus(); }, [removing]);

  /** gh auth status, on request only: it checks the accounts with GitHub. */
  const check = async () => {
    setChecking(true); setCheckError(""); setStaged(null);
    try { recordAccountCheck(await readGitHubAccounts()); }
    catch (error) { setCheckError(text(error)); }
    finally { setChecking(false); }
  };

  const stage = async (step: GitHubCliStep) => {
    let command: string;
    try { command = gitHubCliCommand(step); } catch (error) { setStaged({ step, command: "", error: text(error) }); return; }
    setCopied(null);
    // What to offer back once gh makes the new account active.
    const before = step.kind === "login" ? await activeBefore(step.host) : null;
    try {
      await stageGitHubCommand(step);
      if (step.kind === "login") notePendingSignIn(step.host, before);
      if (step.kind === "switch") clearPendingSignIn();
      if (step.kind === "logout") setRemovedNow(null);
      setStaged({ step, command, error: null });
    } catch (error) {
      setStaged({ step, command, error: text(error) });
    }
  };
  const copy = async (command: string, step?: GitHubCliStep) => {
    const before = step?.kind === "login" ? await activeBefore(step.host) : null;
    try {
      await writeText(command);
      setCopied(command);
      if (step?.kind === "login") notePendingSignIn(step.host, before);
    } catch { setCopied(null); }
  };

  const pending = store.pendingSignIn;
  const nowActive = pending ? store.listed.find((entry) => entry.host === pending.host && entry.active)?.login ?? null : null;
  const offerSwitchBack = Boolean(pending?.previous && store.checkedAt !== null && store.checkedAt >= pending.at && nowActive && nowActive.toLowerCase() !== pending.previous.toLowerCase());
  const removedInGh = store.removed.filter((removed) => store.listed.some((entry) => sameAccount(entry, removed)));
  const hosts = [...new Set(store.accounts.map((account) => account.host))];
  const folder = workspace.replace(/(.)[\\/]+$/, "$1");
  const closeConfirm = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setRemoving(null); } };

  const stagedNote = staged && (staged.error
    ? <div className="conn-github-note" role="alert"><p>Glyph could not type <code>{staged.command || "the command"}</code>: {staged.error}</p>
        {staged.command && <p><button type="button" className="conn-link" onClick={() => void copy(staged.command, staged.step)}>Copy the command</button>{copied === staged.command ? " Copied. Paste it into a local terminal and run it there." : ""}</p>}</div>
    : <p className="conn-github-note" role="status">Typed <code>{staged.command}</code> in the terminal, not run. Switch to it, check the command and press Return.{staged.step.kind === "login" ? " When gh has finished, choose Check again here." : ""}</p>);

  return <div className="conn-github">
    {mcpGitHub ? <p className="conn-meta">GitHub integration (MCP) is configured with its own token.</p> : null}
    {tooOld && <p className="conn-meta" role="note">This GitHub CLI ({show(gh?.version ?? "")}) keeps one account per host. Glyph needs gh 2.40 or later to use a chosen account; until then it uses gh’s active account and nothing can be assigned.</p>}
    {store.accounts.length ? (
      <ul className="conn-accounts" aria-label="GitHub accounts">
        {store.accounts.map((account) => {
          const used = assignmentsUsing(account, store);
          return <li key={`${account.host}/${account.login}`} className="conn-account">
            <span className="conn-account-who">
            <span className="conn-account-login">{account.label ? `${show(account.label)} · ` : ""}{account.login}</span>
            <span className="conn-meta">{show(account.host)} · GitHub CLI{account.seen.storage ? ` (${show(account.seen.storage)})` : ""}</span>
            {account.inGh && account.seen.active ? <span className="conn-tag">Active in gh</span> : null}
            {account.inGh && account.seen.state === "invalid" ? <span className="conn-state" data-state="unavailable"><span className="conn-dot" aria-hidden="true" />Sign-in failed</span> : null}
            {!account.inGh ? <span className="conn-meta">Not listed by gh at the last check</span> : null}
            {used.repositories + used.workspaces > 0 ? <span className="conn-meta">Used by {[used.repositories ? plural(used.repositories, "repository", "repositories") : "", used.workspaces ? plural(used.workspaces, "workspace", "workspaces") : ""].filter(Boolean).join(" and ")}</span> : null}
            </span>
            <span className="conn-account-tools">
              <LabelField account={account} />
              <button type="button" className="conn-link" aria-label={`Remove ${account.login} on ${account.host} from Glyph`} onClick={() => { setRemoving(account); setRemovedNow(null); setStaged(null); }}>Remove from Glyph…</button>
            </span>
          </li>;
        })}
      </ul>
    ) : store.checkedAt !== null ? <p className="conn-meta">{removedInGh.length
      ? "No accounts are in Glyph. The GitHub CLI still has the ones removed below."
      : "No accounts are signed in to the GitHub CLI."}</p> : null}
    <p className="conn-meta">{store.checkedAt !== null
      ? `Last checked ${when(store.checkedAt)}. Glyph keeps the login, host and storage kind only; tokens are never shown or kept.`
      : "Show accounts runs gh auth status, which checks your accounts with GitHub. Tokens are never shown or kept."}</p>
    {checkError ? <p className="conn-meta" role="alert">{checkError}</p> : null}

    {removing && <div className="conn-github-note" role="group" aria-labelledby={confirmId} tabIndex={-1} ref={confirmRef} onKeyDown={closeConfirm}>
      <p id={confirmId}><strong>Remove {removing.login} on {show(removing.host)} from Glyph?</strong> {removalText(assignmentsUsing(removing, store))}</p>
      <div className="conn-github-actions">
        <button type="button" onClick={() => { forgetAccount(removing); setRemovedNow({ host: removing.host, login: removing.login }); setRemoving(null); }}>Remove from Glyph</button>
        <button type="button" onClick={() => setRemoving(null)}>Cancel</button>
      </div>
    </div>}
    {removedNow && <div className="conn-github-note" role="status">
      <p>Removed {removedNow.login} from Glyph. It is still signed in to the GitHub CLI.{installed ? " To sign it out of gh as well, Glyph can type gh auth logout in a terminal for you to run. That signs it out of gh for every program on this computer; it does not revoke the token on GitHub." : ""}</p>
      {installed && <div className="conn-github-actions">
        <button type="button" onClick={() => void stage({ kind: "logout", host: removedNow.host, login: removedNow.login })}>Type gh auth logout in the terminal…</button>
        <button type="button" onClick={() => setRemovedNow(null)}>Keep it in gh</button>
      </div>}
    </div>}

    {removedInGh.length > 0 && <div className="conn-github-removed">
      <p className="conn-meta">Removed from Glyph, still signed in to gh:</p>
      <ul className="conn-accounts" aria-label="GitHub accounts removed from Glyph">
        {removedInGh.map((account) => <li key={`${account.host}/${account.login}`}><span className="conn-account-login">{account.login}</span><span className="conn-meta">{show(account.host)}</span>
          <button type="button" className="conn-link" aria-label={`Use ${account.login} on ${account.host} in Glyph again`} onClick={() => restoreAccount(account)}>Use in Glyph again</button></li>)}
      </ul>
    </div>}

    {offerSwitchBack && pending?.previous && nowActive && <div className="conn-github-note" role="group" aria-label="gh’s active account changed">
      <p><strong>gh’s active account on {show(pending.host)} is now {nowActive}.</strong> Signing in made it the active account for every program that uses gh on this computer. Glyph can type gh auth switch in a terminal to make {pending.previous} active again.</p>
      <div className="conn-github-actions">
        <button type="button" onClick={() => void stage({ kind: "switch", host: pending.host, login: pending.previous! })}>Make {pending.previous} active again…</button>
        <button type="button" onClick={() => clearPendingSignIn()}>Keep {nowActive} active</button>
      </div>
    </div>}

    <div className="conn-github-actions">
      <button type="button" disabled={checking || !installed} onClick={() => void check()}
        title="Runs gh auth status, which checks your accounts with GitHub. Tokens are never shown or kept.">
        {checking ? "Checking…" : store.checkedAt !== null ? "Check again" : "Show accounts"}
      </button>
      {installed && !adding && <button type="button" onClick={() => { setAdding(true); setStaged(null); }}>Add an account…</button>}
    </div>
    {installed && adding && <form className="conn-github-note" aria-label="Add a GitHub account" onSubmit={(event) => { event.preventDefault(); if (validGitHubHost(host.trim())) void stage({ kind: "login", host: host.trim() }); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setAdding(false); } }}>
      <p>Accounts are added with the GitHub CLI’s own sign-in. Glyph types <code>gh auth login --hostname {validGitHubHost(host.trim()) ? host.trim() : "…"}</code> in the active local terminal for you to run; nothing runs until you press Return.</p>
      <p><strong>When it finishes, gh makes the new account its active account for every program on this computer.</strong> Glyph then offers to make the previous one active again.{tooOld ? " This GitHub CLI keeps one account per host, so signing in replaces the account it has." : ""}</p>
      <label className="conn-github-host">Host<input value={host} onChange={(event) => setHost(event.target.value.toLowerCase())} aria-invalid={validGitHubHost(host.trim()) ? undefined : true} spellCheck={false} autoCapitalize="off" autoCorrect="off" /></label>
      <div className="conn-github-actions">
        <button type="submit" disabled={!validGitHubHost(host.trim())}>Type gh auth login in the terminal…</button>
        <button type="button" disabled={!validGitHubHost(host.trim())} onClick={() => void copy(gitHubCliCommand({ kind: "login", host: host.trim() }), { kind: "login", host: host.trim() })}>Copy the command</button>
        <button type="button" onClick={() => setAdding(false)}>Cancel</button>
      </div>
      {copied && copied.startsWith("gh auth login") && <p role="status">Copied. Paste it into a local terminal and run it there.</p>}
    </form>}
    {stagedNote}

    {folder && hosts.map((accountHost) => {
      const current = workspaceDefault(folder, accountHost, store);
      const choices = store.accounts.filter((account) => account.host === accountHost && (account.inGh || sameAccount(account, current?.account)));
      return <label key={accountHost} className="conn-github-default">Default for repositories in {folderName(folder)}{accountHost === "github.com" ? "" : ` on ${show(accountHost)}`}
        <select value={current?.account.login ?? ""} disabled={tooOld && !current} onChange={(event) => {
          const account = choices.find((candidate) => candidate.login === event.target.value) ?? null;
          setWorkspaceDefault(folder, accountHost, account);
        }}>
          <option value="">None: gh’s active account</option>
          {choices.map((account) => <option key={account.login} value={account.login} disabled={tooOld}>{accountName(account, store.accounts)}</option>)}
        </select>
        <span className="conn-meta">Used by the repositories in this folder that have no account of their own. Choose one per repository in Source Control.</span>
      </label>;
    })}
  </div>;
}
