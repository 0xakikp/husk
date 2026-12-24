import { useCallback, useEffect, useRef, useState } from "react";
import { repositoryCommonDir, type RepositorySnapshot } from "./client";
import { GitDiffView } from "./GitDiffView";
import {
  applyStash, checkBranchName, createBranch, displayRemoteUrl, inspectStash, listBranches, listRemotes, listStashes,
  publishBranch, recordedDefaultBranches, saveStash, setBranchUpstream, switchBranch,
  type BranchEntry, type RemoteEntry, type StashEntry,
} from "./workspaceActions";
import { describePublishReason, namedBranches, publishReason, setNamedBranch, useNamedBranches, validBranchName } from "./publishGuard";
import "./RepositoryActions.css";
import { EXACT_INPUT } from "./exactInput";
import { headLabel } from "./repositoryWording";
import {
  checkPushAccount, identitiesMismatch, pushIdentity, pushIdentityText, pushMismatchText, readRepositoryIdentities, sameMismatch, PUSH_MISMATCH_HELP,
  type RepositoryIdentities,
} from "./repositoryIdentities";
import { useAccountStore } from "../connections/accountAssignments";

export type RepositoryActionRunner = (label: string, action: (fresh: RepositorySnapshot) => Promise<unknown>, after?: () => void) => Promise<void>;
export type RepositoryActionsProps = {
  snapshot: RepositorySnapshot;
  kind: "branches" | "publish" | "stash";
  onClose: () => void;
  onChanged: () => void;
  runAction: RepositoryActionRunner;
};
const readable = (error: unknown) => (error instanceof Error ? error.message : "Git could not complete this request.").slice(0, 2000);
const display = (text: string) => text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

export function RepositoryActions({ snapshot, kind, onClose, onChanged, runAction }: RepositoryActionsProps) {
  const [branches, setBranches] = useState<BranchEntry[]>([]);
  const [remotes, setRemotes] = useState<RemoteEntry[]>([]);
  const [stashes, setStashes] = useState<StashEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [startRef, setStartRef] = useState("");
  const [remoteName, setRemoteName] = useState("");
  const [destination, setDestination] = useState(snapshot.branch);
  const [reviewed, setReviewed] = useState(false);
  const [upstreamRef, setUpstreamRef] = useState("");
  const [defaults, setDefaults] = useState<ReadonlyMap<string, string>>(new Map());
  const [repository, setRepository] = useState<string | null>(null);
  const [askName, setAskName] = useState("");
  const [askError, setAskError] = useState<string | null>(null);
  const named = useNamedBranches(repository);
  /* Who the publish signs in as (PHASE10B §12), for the chosen remote: read
     when the remote changes, and again when Publish is pressed. */
  const store = useAccountStore();
  const [sendAs, setSendAs] = useState<{ root: string; remote: string; value: RepositoryIdentities | null; error: string | null } | null>(null);
  const [sendAsVersion, setSendAsVersion] = useState(0);
  const [stashMessage, setStashMessage] = useState("");
  const [includeUntracked, setIncludeUntracked] = useState(false);
  const [selectedStash, setSelectedStash] = useState<StashEntry | null>(null);
  const [stashPreview, setStashPreview] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const live = useRef(true);
  const locked = useRef(false);
  const generation = useRef(0);
  const previewGeneration = useRef(0);
  useEffect(() => { live.current = true; return () => { live.current = false; generation.current++; previewGeneration.current++; }; }, []);
  useEffect(() => {
    setDestination(snapshot.branch); setReviewed(false); setUpstreamRef("");
    setSelectedStash(null); setStashPreview(null); setPreviewLoading(false); previewGeneration.current++;
  }, [snapshot.repoRoot, snapshot.branch, kind]);

  const reload = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setError(null);
    try {
      if (kind === "stash") {
        const rows = await listStashes(snapshot.repoRoot);
        if (live.current && request === generation.current) setStashes(rows);
      } else {
        const publishing = kind === "publish";
        const [refs, addresses, recorded, common] = await Promise.all([
          listBranches(snapshot.repoRoot),
          publishing ? listRemotes(snapshot.repoRoot) : Promise.resolve([]),
          publishing ? recordedDefaultBranches(snapshot.repoRoot) : Promise.resolve(new Map<string, string>()),
          publishing ? repositoryCommonDir(snapshot.repoRoot) : Promise.resolve(null),
        ]);
        if (live.current && request === generation.current) {
          setBranches(refs); setRemotes(addresses); setDefaults(recorded); setRepository(common);
          setRemoteName((current) => addresses.some((entry) => entry.name === current) ? current : addresses[0]?.name ?? "");
          setReviewed(false);
        }
      }
    } catch (cause) { if (live.current && request === generation.current) setError(readable(cause)); }
    finally { if (live.current && request === generation.current) setLoading(false); }
  }, [snapshot.repoRoot, kind]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    if (kind !== "publish" || !remoteName) { setSendAs(null); return; }
    let cancelled = false;
    const root = snapshot.repoRoot, remote = remoteName;
    readRepositoryIdentities(root, remote).then(
      (value) => { if (!cancelled) setSendAs({ root, remote, value, error: null }); },
      (cause) => { if (!cancelled) setSendAs({ root, remote, value: null, error: readable(cause) }); },
    );
    return () => { cancelled = true; };
  }, [kind, remoteName, snapshot.repoRoot, sendAsVersion]);

  const submit = async (label: string, action: (fresh: RepositorySnapshot) => Promise<unknown>, after?: () => void) => {
    if (locked.current || loading || error) return;
    locked.current = true; setBusy(true); setError(null);
    try {
      await runAction(label, action, () => {
        if (!live.current) return;
        after?.(); onChanged(); void reload();
      });
    } catch (cause) { if (live.current) setError(readable(cause)); }
    finally { locked.current = false; if (live.current) setBusy(false); }
  };
  const preview = async (stash: StashEntry) => {
    const request = ++previewGeneration.current;
    setSelectedStash(stash); setStashPreview(null); setPreviewLoading(true); setError(null);
    try {
      const text = await inspectStash(stash.oid, snapshot.repoRoot);
      if (live.current && request === previewGeneration.current) setStashPreview(text);
    } catch (cause) { if (live.current && request === previewGeneration.current) setError(readable(cause)); }
    finally { if (live.current && request === previewGeneration.current) setPreviewLoading(false); }
  };
  const disabled = loading || busy || Boolean(error);
  const dirty = snapshot.files.length > 0;
  const selectedRemote = remotes.find((remote) => remote.name === remoteName);
  const remoteBranches = branches.filter((branch) => branch.kind === "remote");
  const title = kind === "branches" ? "Branches" : kind === "publish" ? "Publish & tracking" : "Saved work · stashes";
  const target = destination.trim();
  const publishable = !snapshot.detached && !snapshot.unborn;
  const important = selectedRemote && target ? publishReason({ remote: selectedRemote.name, branch: target }, defaults, named) : null;
  const signIn = sendAs && selectedRemote && sendAs.root === snapshot.repoRoot && sendAs.remote === selectedRemote.name ? sendAs : null;
  const signInMismatch = signIn?.value ? identitiesMismatch(signIn.value, store) : null;
  // The destination can be named in one press when publishing to it would not ask yet.
  const askable = publishable && validBranchName(target) && !publishReason({ remote: selectedRemote?.name ?? "", branch: target }, defaults, named) ? target : "";
  const addAsk = async (name: string) => {
    if (!repository || disabled) return;
    setAskError(null);
    try { await checkBranchName(name, snapshot.repoRoot); }
    catch (cause) { if (live.current) setAskError(readable(cause)); return; }
    setNamedBranch(repository, name, true);
    if (live.current) setAskName("");
  };
  /* Read again when Publish is pressed: a fetch (Git 2.48+) or
     `git remote set-head` can record a default after the list loaded. A
     reason that was not on screen stops the publish and puts it there. */
  const publishChecked = async (options: { branch: string; remote: string; destination: string; expectedPushUrls: string[] }, root: string) => {
    const shown = signInMismatch;
    const [recorded, common, account] = await Promise.all([recordedDefaultBranches(root), repositoryCommonDir(root), checkPushAccount(root, options.remote)]);
    const reason = publishReason({ remote: options.remote, branch: options.destination }, recorded, namedBranches(common));
    if (reason && !important) {
      if (live.current) { setDefaults(recorded); setRepository(common); setReviewed(false); }
      throw new Error(`${describePublishReason(reason)} Review the destination again before publishing.`);
    }
    // The account it signs in as must be the one that was on screen.
    if (!sameMismatch(account, shown)) {
      if (live.current) { setReviewed(false); setSendAsVersion((value) => value + 1); }
      throw new Error(account ? `${pushMismatchText(account, store.accounts)} Review the account again before publishing.` : "How this publish signs in changed. Review it again before publishing.");
    }
    return publishBranch(options, root);
  };

  return <section className="git-repository-actions" aria-label={title}>
    <header><strong>{title}</strong><button type="button" aria-label="Close repository actions" disabled={busy} onClick={onClose}>×</button></header>
    <div className="git-repository-action-body">
    <p className="git-action-hint">Local · {display(headLabel(snapshot))}</p>
    {error && <p role="alert" className="git-action-error">{error}</p>}
    {loading && <p role="status" className="git-action-hint">Loading local Git data…</p>}
    {kind === "branches" && <>
      {dirty && <p className="git-action-warning">Commit or stash all changes before switching or creating a branch. Unsaved editor files must be saved too.</p>}
      <label>Local branch<select aria-label="Switch local branch" disabled={disabled || dirty} value="" onChange={(event) => {
        const ref = event.target.value;
        if (ref) void submit("Switching branch", (fresh) => switchBranch(ref, fresh.repoRoot));
      }}><option value="">Choose a branch…</option>{branches.filter((branch) => branch.kind === "local").map((branch) => <option key={branch.ref} value={branch.ref} disabled={(!snapshot.detached && branch.name === snapshot.branch) || Boolean(branch.worktreePath && branch.worktreePath !== snapshot.repoRoot)}>{display(branch.name)}{branch.name === snapshot.branch && !snapshot.detached ? " · current" : branch.worktreePath ? " · other worktree" : ""}</option>)}</select></label>
      <form onSubmit={(event) => { event.preventDefault(); if (!name.trim() || disabled || dirty || snapshot.unborn) return; void submit("Creating branch", (fresh) => createBranch(name.trim(), fresh.repoRoot, startRef || undefined), () => setName("")); }}>
        <label>New branch name<input {...EXACT_INPUT} aria-label="New branch name" value={name} disabled={disabled} onChange={(event) => setName(event.target.value)} placeholder="feature/my-change" autoComplete="off" /></label>
        <label>Start from<select aria-label="New branch starting point" value={startRef} disabled={disabled} onChange={(event) => setStartRef(event.target.value)}><option value="">Current commit</option>{branches.map((branch) => <option key={branch.ref} value={branch.ref}>{display(branch.name)} · {branch.kind}</option>)}</select></label>
        <button type="submit" disabled={disabled || dirty || !name.trim() || snapshot.unborn}>Create & switch</button>
      </form>
      {snapshot.unborn && <p className="git-action-hint">Make the first commit before creating another branch.</p>}
      <p className="git-action-hint">Remote branches are the last fetched local records. No network requests run when this menu opens.</p>
    </>}
    {kind === "publish" && <>
      {snapshot.detached || snapshot.unborn ? <p className="git-action-warning">Create or switch to a branch with a commit before publishing.</p> : <>
        <form onSubmit={(event) => {
          event.preventDefault(); if (disabled || !reviewed || !selectedRemote || !destination.trim()) return;
          const options = { branch: snapshot.branch, remote: selectedRemote.name, destination: destination.trim(), expectedPushUrls: [...selectedRemote.pushUrls] };
          void submit("Publishing branch", (fresh) => publishChecked(options, fresh.repoRoot), () => setReviewed(false));
        }}>
          <label>Remote<select aria-label="Publish remote" value={remoteName} disabled={disabled} onChange={(event) => { setRemoteName(event.target.value); setReviewed(false); }}><option value="">Choose a remote…</option>{remotes.map((remote) => <option key={remote.name} value={remote.name}>{display(remote.name)}</option>)}</select></label>
          <label>Destination branch<input {...EXACT_INPUT} aria-label="Publish destination branch" value={destination} disabled={disabled} onChange={(event) => { setDestination(event.target.value); setReviewed(false); }} autoComplete="off" /></label>
          {selectedRemote && <div className="git-action-review"><strong>{display(snapshot.branch)} → {display(selectedRemote.name)}/{display(destination || "…")}</strong>{selectedRemote.pushUrls.map((url, i) => <p key={i}>{displayRemoteUrl(url)}</p>)}<p>Pushes this branch only and sets its upstream. No force-push. {selectedRemote.pushUrls.length > 1 ? "Every listed push address receives the branch." : ""}</p>{important && <p className="git-action-warning" role="note">{describePublishReason(important)} Publishing adds this branch's commits to it.</p>}
            {signIn?.value?.transport && <p className="git-action-sign-in">{pushIdentityText(pushIdentity(signIn.value.transport, signIn.value.active), signIn.value.transport, store.accounts)}</p>}
            {signIn?.error && <p className="git-action-warning" role="note">Glyph could not read how this publish signs in: {signIn.error}</p>}
            {signInMismatch && <p className="git-action-warning" role="note">{pushMismatchText(signInMismatch, store.accounts)} {PUSH_MISMATCH_HELP}</p>}</div>}
          <label className="git-action-checkbox"><input type="checkbox" checked={reviewed} disabled={disabled || !selectedRemote} onChange={(event) => setReviewed(event.target.checked)} />I reviewed the remote{signInMismatch ? ", destination and the account it signs in as" : " and destination"}.</label>
          <button type="submit" disabled={disabled || !selectedRemote || !destination.trim() || !reviewed}>{important ? `Publish to ${display(important.branch)}` : "Publish branch"}</button>
        </form>
        {!loading && !remotes.length && <p className="git-action-hint">No remote configured. Add one in the terminal, then refresh. Glyph never creates a hosted repository automatically.</p>}
        <div className="git-action-separator" />
        <label>Track an existing remote branch<select aria-label="Existing upstream branch" value={upstreamRef} disabled={disabled} onChange={(event) => setUpstreamRef(event.target.value)}><option value="">Choose a fetched remote branch…</option>{remoteBranches.map((branch) => <option key={branch.ref} value={branch.ref}>{display(branch.name)}</option>)}</select></label>
        <button type="button" disabled={disabled || !upstreamRef} onClick={() => void submit("Setting upstream", (fresh) => setBranchUpstream(snapshot.branch, upstreamRef, fresh.repoRoot))}>Set upstream · local only</button>
        <p className="git-action-hint">Changes branch tracking; does not push, pull, or modify files. Fetch explicitly if the branch is missing.</p>
      </>}
      <div className="git-action-separator" />
      <section className="git-publish-guard" aria-label="Ask before publishing">
        <strong>Ask before publishing to</strong>
        {(defaults.size > 0 || named.length > 0) && <ul>
          {[...defaults].map(([remote, branch]) => <li key={`default:${remote}`}><span>{display(branch)}</span><span className="git-action-hint">{display(remote)}'s default branch, as recorded in refs/remotes/{display(remote)}/HEAD</span></li>)}
          {named.map((branch) => <li key={`named:${branch}`}><span>{display(branch)}</span><span className="git-action-hint">named for this repository</span><button type="button" aria-label={`Stop asking before publishing to ${branch}`} disabled={!repository} onClick={() => repository && setNamedBranch(repository, branch, false)}>Remove</button></li>)}
        </ul>}
        {!loading && defaults.size === 0 && <p className="git-action-hint">This clone has no record of a remote's default branch (refs/remotes/&lt;remote&gt;/HEAD), so Glyph cannot tell which one it is. Name it below to be asked.</p>}
        {askable && <button type="button" disabled={disabled || !repository} onClick={() => void addAsk(askable)}>Ask before publishing to {display(askable)}</button>}
        <form onSubmit={(event) => { event.preventDefault(); const name = askName.trim(); if (name) void addAsk(name); }}>
          <label>Another branch<input {...EXACT_INPUT} aria-label="Branch to ask about before publishing" value={askName} disabled={disabled || !repository} aria-invalid={askError ? true : undefined} onChange={(event) => { setAskName(event.target.value); setAskError(null); }} placeholder="release" autoComplete="off" /></label>
          {askError && <p role="alert" className="git-action-error">{askError}</p>}
          <button type="submit" disabled={disabled || !repository || !askName.trim()}>Ask before publishing</button>
        </form>
        <p className="git-action-hint">Kept on this device for every worktree of this repository. Glyph asks before Push and Publish send commits to these branches; Git itself, and the terminal, are unchanged.</p>
      </section>
    </>}
    {kind === "stash" && <>
      <form onSubmit={(event) => { event.preventDefault(); if (disabled || !dirty || snapshot.unborn) return; void submit("Saving stash", (fresh) => saveStash({ message: stashMessage, includeUntracked }, fresh.repoRoot), () => { setStashMessage(""); setSelectedStash(null); setStashPreview(null); }); }}>
        <label>Stash message<input aria-label="Stash message" value={stashMessage} disabled={disabled} onChange={(event) => setStashMessage(event.target.value)} placeholder="Work to resume later" maxLength={1000} /></label>
        <label className="git-action-checkbox"><input type="checkbox" checked={includeUntracked} disabled={disabled} onChange={(event) => setIncludeUntracked(event.target.checked)} />Include untracked files</label>
        <p className="git-action-warning">Saving moves tracked changes into a local stash and removes them from the working tree. {includeUntracked ? "Untracked files will be moved too; they can include secrets." : "Untracked files stay where they are."} Ignored files and submodule work are not saved.</p>
        <button type="submit" disabled={disabled || !dirty || snapshot.unborn || snapshot.files.some((file) => file.conflicted)}>Save work to stash</button>
      </form>
      {snapshot.unborn && <p className="git-action-hint">Git needs its first commit before it can save stashes.</p>}
      <div className="git-action-separator" />
      <ul className="git-stash-list">{stashes.map((stash) => <li key={stash.oid}><button type="button" disabled={busy} aria-expanded={selectedStash?.oid === stash.oid} onClick={() => void preview(stash)}><strong>{display(stash.subject)}</strong><span>{stash.selector} · {stash.oid.slice(0, 8)} · {stash.date.slice(0, 10)}</span></button></li>)}</ul>
      {!loading && !stashes.length && <p className="git-action-hint">No saved stashes.</p>}
      {selectedStash && <div className="git-stash-preview"><strong>{display(selectedStash.selector)} · {selectedStash.oid.slice(0, 8)}</strong>{previewLoading ? <p role="status">Loading stash diff…</p> : stashPreview !== null ? <GitDiffView text={stashPreview} title={`Stash ${selectedStash.oid.slice(0, 8)}`} /> : null}<p className="git-action-warning">Apply restores saved changes and staging where possible. Conflicts may need manual resolution. The stash is kept even after applying.</p><button type="button" disabled={disabled || dirty || previewLoading || stashPreview === null} onClick={() => void submit("Applying stash", (fresh) => applyStash(selectedStash.oid, fresh.repoRoot), () => { setSelectedStash(null); setStashPreview(null); })}>Apply & keep stash</button>{dirty && <p className="git-action-hint">Commit or stash current changes before applying this stash.</p>}</div>}
    </>}
    </div>
    <footer><span>{busy ? "Working…" : "Local lists · network on request"}</span><button type="button" disabled={loading || busy} onClick={() => void reload()}>Refresh list</button></footer>
  </section>;
}
