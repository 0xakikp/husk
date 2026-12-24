import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { RepositorySnapshot } from "./client";
import type { RepositoryActionRunner } from "./RepositoryActions";
import { listBranches, type BranchEntry } from "./workspaceActions";
import {
  addWorktree, inspectWorktreeRemoval, listWorktrees, pruneWorktrees, removeWorktree, suggestWorktreeFolder, worktreeLocation,
  type WorktreeEntry, type WorktreeRemoval,
} from "./worktrees";
import "./RepositoryActions.css";
import { EXACT_INPUT } from "./exactInput";
import { headLabel } from "./repositoryWording";

const readable = (error: unknown) => (error instanceof Error ? error.message : typeof error === "string" ? error : "Git could not complete this request.").slice(0, 2000);
const display = (text: string) => text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
const folderOf = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
/** A path that wraps after a folder separator before it breaks inside a name. */
const wrappable = (path: string) => display(path).split(/([\\/])/).map((piece, index) => piece === "/" || piece === "\\" ? <Fragment key={index}>{piece}<wbr /></Fragment> : piece);

function terminalWarning({ count, running }: { count: number; running: number }) {
  const shells = count === 1 ? "A terminal in Glyph is in this folder. Its shell stays open in the deleted folder." : `${count} terminals in Glyph are in this folder. Their shells stay open in the deleted folder.`;
  return running === 0 ? shells : `${shells} ${running === 1 ? "A command is" : `${running} commands are`} running there and may fail.`;
}

/** Opens a new terminal tab in the folder (App listens). Nothing is typed
 *  into an existing terminal. */
export function openTerminalAt(cwd: string) {
  window.dispatchEvent(new CustomEvent("husk:open-terminal-at", { detail: { cwd } }));
}

/** Worktrees (PHASE10B §4): see every worktree of this repository, add one
 *  beside it for a new or existing branch, open it in a new terminal, and
 *  remove one only after seeing which ignored files Git deletes with it. */
export function WorktreesPanel({ snapshot, onClose, onChanged, runAction }: {
  snapshot: RepositorySnapshot; onClose: () => void; onChanged: () => void; runAction: RepositoryActionRunner;
}) {
  const root = snapshot.repoRoot;
  const [worktrees, setWorktrees] = useState<WorktreeEntry[]>([]);
  const [branches, setBranches] = useState<BranchEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createBranch, setCreateBranch] = useState(true);
  const [branch, setBranch] = useState("");
  const [start, setStart] = useState("");
  const [folder, setFolder] = useState("");
  const [folderEdited, setFolderEdited] = useState(false);
  const [removal, setRemoval] = useState<{ path: string; review: WorktreeRemoval | null; terminals: { count: number; running: number } } | null>(null);
  const live = useRef(true);
  const generation = useRef(0);
  useEffect(() => { live.current = true; return () => { live.current = false; generation.current++; }; }, []);

  const reload = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setError(null);
    try {
      const [list, refs] = await Promise.all([listWorktrees(root), listBranches(root)]);
      if (!live.current || request !== generation.current) return;
      setWorktrees(list); setBranches(refs);
    } catch (cause) { if (live.current && request === generation.current) setError(readable(cause)); }
    finally { if (live.current && request === generation.current) setLoading(false); }
  }, [root]);
  useEffect(() => { void reload(); }, [reload]);

  const run = async (label: string, action: (fresh: RepositorySnapshot) => Promise<unknown>, after?: () => void) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await runAction(label, action, () => { if (live.current) { after?.(); onChanged(); void reload(); } }); }
    catch (cause) { if (live.current) setError(readable(cause)); }
    finally { if (live.current) setBusy(false); }
  };

  const chooseBranch = (value: string) => {
    setBranch(value);
    if (!folderEdited) setFolder(value ? suggestWorktreeFolder(value) : "");
  };
  const add = () => run("Adding worktree", (fresh) => addWorktree({ folder, branch, createBranch, startRef: createBranch && start ? start : undefined }, fresh.repoRoot), () => {
    setBranch(""); setFolder(""); setFolderEdited(false); setStart("");
  });

  const review = async (path: string) => {
    const none = { count: 0, running: 0 };
    setRemoval({ path, review: null, terminals: none }); setError(null);
    try {
      const [result, terminals] = await Promise.all([
        inspectWorktreeRemoval(path, root),
        // Git does not check for shells in the folder; Glyph warns about its own.
        import("../terminal/registry").then(({ localTerminalsIn }) => {
          const found = localTerminalsIn(path);
          return { count: found.length, running: found.filter((terminal) => terminal.running).length };
        }, () => none),
      ]);
      if (live.current) setRemoval((current) => current?.path === path ? { path, review: result, terminals } : current);
    } catch (cause) { if (live.current) { setRemoval(null); setError(readable(cause)); } }
  };
  const remove = (path: string, reviewed: WorktreeRemoval) => run("Removing worktree", (fresh) => removeWorktree(path, fresh.repoRoot, reviewed), () => setRemoval(null));
  const prune = () => run("Cleaning up worktrees", (fresh) => pruneWorktrees(fresh.repoRoot));

  const disabled = loading || busy;
  const main = worktrees[0];
  const free = branches.filter((entry) => entry.kind === "local" && !entry.worktreePath);
  const missing = worktrees.filter((entry) => entry.prunable !== null && entry.locked === null).length;
  const valid = Boolean(branch.trim() && folder.trim());

  return <section className="git-repository-actions" aria-label="Worktrees">
    <header><strong>Worktrees</strong><button type="button" aria-label="Close worktrees" disabled={busy} onClick={onClose}>×</button></header>
    <div className="git-repository-action-body">
      <p className="git-action-hint">A worktree is another folder with its own branch checked out, sharing this repository's history. Use one to work on two branches at once without stashing.</p>
      {error && <p role="alert" className="git-action-error">{error}</p>}
      {loading && !worktrees.length && <p role="status" className="git-action-hint">Loading worktrees…</p>}
      <ul className="git-worktree-list" aria-label="Worktrees">{worktrees.map((entry) => {
        const badges = [entry.main ? "Main" : "", entry.current ? "Shown here" : "", entry.locked !== null ? `Locked${entry.locked ? `: ${entry.locked}` : ""}` : "", entry.prunable !== null ? "Folder missing" : "", entry.bare ? "Bare" : ""].filter(Boolean);
        const removable = !entry.main && !entry.current && entry.locked === null && entry.prunable === null;
        return <li key={entry.path} className="git-worktree">
          <div className="git-worktree-head">
            <strong>{display(folderOf(entry.path))}</strong>
            <span className="git-worktree-branch">{entry.branch ? display(entry.branch) : entry.head ? headLabel({ branch: entry.head, detached: true }) : "No commits yet"}</span>
          </div>
          <span className="git-worktree-path" title={display(entry.path)}>{wrappable(entry.path)}</span>
          {badges.length > 0 && <span className="git-worktree-badges">{badges.map((badge) => <span key={badge}>{display(badge)}</span>)}</span>}
          <div className="git-worktree-actions">
            {!entry.current && entry.prunable === null && !entry.bare && <button type="button" disabled={busy} onClick={() => openTerminalAt(entry.path)}>Open in new terminal</button>}
            {removable && <button type="button" disabled={disabled || removal?.path === entry.path} onClick={() => void review(entry.path)}>Remove…</button>}
          </div>
          {removal?.path === entry.path && <div className="git-action-review" role="group" aria-label={`Remove ${folderOf(entry.path)}`}>
            {removal.review === null ? <p role="status" className="git-action-hint">Checking what Git would delete…</p> : <>
              {removal.review.ignored.length > 0
                ? <><p className="git-action-warning">Git deletes these ignored files with the worktree. They are not in any commit, stash or checkpoint:</p>
                  <ul className="git-worktree-ignored">{removal.review.ignored.map((path) => <li key={path}><code>{wrappable(path)}</code></li>)}{removal.review.more && <li>…and more</li>}</ul></>
                : <p className="git-action-hint">No ignored files would be deleted.</p>}
              {removal.terminals.count > 0 && <p className="git-action-warning">{terminalWarning(removal.terminals)}</p>}
              <p className="git-action-hint">Git refuses if the worktree has changes or untracked files. Its branch is kept.</p>
              <div className="git-checkpoint-delete">
                <button type="button" disabled={disabled} onClick={() => void remove(entry.path, removal.review!)}>Remove worktree</button>
                <button type="button" disabled={busy} onClick={() => setRemoval(null)}>Keep</button>
              </div>
            </>}
          </div>}
        </li>;
      })}</ul>
      {missing > 0 && <button type="button" className="git-worktree-prune" disabled={disabled} onClick={() => void prune()}>Clean up {missing} missing worktree{missing === 1 ? "" : "s"}</button>}
      <div className="git-action-separator" />
      <form onSubmit={(event) => { event.preventDefault(); if (!disabled && valid) void add(); }} aria-label="New worktree">
        <strong className="git-worktree-form-title">New worktree</strong>
        <fieldset className="git-worktree-mode">
          <label className="git-action-checkbox"><input type="radio" name="worktree-branch" checked={createBranch} disabled={disabled} onChange={() => { setCreateBranch(true); chooseBranch(""); }} />New branch</label>
          <label className="git-action-checkbox"><input type="radio" name="worktree-branch" checked={!createBranch} disabled={disabled || !free.length} onChange={() => { setCreateBranch(false); chooseBranch(""); }} />Existing branch</label>
        </fieldset>
        {createBranch
          ? <label>Branch name<input {...EXACT_INPUT} aria-label="New branch name" value={branch} disabled={disabled} onChange={(event) => chooseBranch(event.target.value)} placeholder="feature/login" autoComplete="off" spellCheck={false} /></label>
          : <label>Branch<select aria-label="Existing branch" value={branch} disabled={disabled} onChange={(event) => chooseBranch(event.target.value)}>
            <option value="">Choose a branch not checked out elsewhere</option>
            {free.map((entry) => <option key={entry.ref} value={entry.name}>{display(entry.name)}</option>)}
          </select></label>}
        {createBranch && <label>Start from<select aria-label="Start from" value={start} disabled={disabled} onChange={(event) => setStart(event.target.value)}>
          <option value="">Current commit{snapshot.branch && !snapshot.detached ? ` (${display(snapshot.branch)})` : ""}</option>
          {branches.map((entry) => <option key={entry.ref} value={entry.ref}>{entry.kind === "remote" ? `${display(entry.name)} · remote` : display(entry.name)}</option>)}
        </select></label>}
        <label>Folder name<input {...EXACT_INPUT} aria-label="Worktree folder name" value={folder} disabled={disabled} onChange={(event) => { setFolder(event.target.value); setFolderEdited(true); }} placeholder="feature-login" maxLength={64} autoComplete="off" spellCheck={false} /></label>
        {main && folder && <p className="git-action-hint git-worktree-target">Created at {wrappable(worktreeLocation(main.path, folder))}</p>}
        <button type="submit" disabled={disabled || !valid}>Add worktree</button>
      </form>
    </div>
    <footer><span>{busy ? "Working…" : "Never forced · branches are kept"}</span><button type="button" disabled={disabled} onClick={() => void reload()}>Refresh list</button></footer>
  </section>;
}
