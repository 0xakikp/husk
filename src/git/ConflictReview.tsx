import { useCallback, useState } from "react";
import type { GitFile } from "./client";
import type { ConflictOperation, ConflictSide } from "./conflicts";
import { readConflictVersions } from "./patches";
import { useGitWorkspaceQuery } from "./useGitWorkspaceQuery";
import { getFileState } from "../editor/dirtyStore";

type Version = "ours" | "theirs" | "base";
const LABEL: Record<Version, string> = { ours: "Side 2 · ours", theirs: "Side 3 · theirs", base: "Base" };

/** What the two sides are for the stopped operation. In a rebase they are
 *  swapped relative to a merge (git-rebase(1)); `git am` keeps Git's terms. */
const ROLES: Partial<Record<ConflictOperation, string>> = {
  merge: "In a merge, “ours” is the branch you are on and “theirs” is the branch being merged in.",
  rebase: "In a rebase the sides are swapped: “ours” is the branch being rebased onto, and “theirs” is your commit being replayed.",
  "cherry-pick": "In a cherry-pick, “ours” is the branch you are on and “theirs” is the commit being picked.",
  revert: "In a revert, “ours” is the branch you are on and “theirs” is the file as it was before the reverted commit.",
};

export function ConflictReview({ file, cwd, disabled, operation = null, onClose, onOpenFile, onResolved, onTakeSide }: {
  file: GitFile; cwd: string; disabled: boolean; operation?: ConflictOperation | null; onClose: () => void;
  onOpenFile?: () => void; onResolved: () => Promise<void>;
  /** Replace the working file with one side (PHASE10B §5); `done` runs only
   *  when that worked. */
  onTakeSide?: (side: ConflictSide, oid: string, done: () => void) => Promise<void>;
}) {
  const load = useCallback((root: string) => readConflictVersions(file.path, root), [file.path]);
  const { data, loading, error, refresh } = useGitWorkspaceQuery(cwd, load);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [side, setSide] = useState<Version>("ours");
  const [notice, setNotice] = useState("");
  const [taken, setTaken] = useState<ConflictSide | null>(null);
  const [taking, setTaking] = useState(false);
  const identity = `${cwd}\0${file.path}`;
  const working = `${cwd.replace(/\/$/, "")}/${file.path}`;
  const shown = data?.[side];

  const take = async (value: ConflictSide) => {
    const oid = data?.oids?.[value];
    if (!onTakeSide || !oid) return;
    if (getFileState(working) !== "clean") { setNotice("Save or discard your editor changes to this file first."); return; }
    setNotice(""); setTaken(null); setTaking(true);
    try { await onTakeSide(value, oid, () => { setConfirmed(null); setTaken(value); }); }
    finally { setTaking(false); }
  };

  return <section className="git-resolve-review" aria-label="Confirm conflict resolution">
    <header><strong>Resolve {file.path}</strong><button type="button" className="git-icon-button" aria-label="Close conflict review" onClick={onClose}>×</button></header>
    <p>Compare the index versions, then edit the working file to remove the conflict markers{onTakeSide ? ", or use one side as it is" : ""}. Showing a version never changes your file.</p>
    <div className="git-conflict-tabs" aria-label="Conflict version">
      {(["ours", "theirs", "base"] as const).map((value) => <button type="button" className="git-button" aria-pressed={side === value} key={value} onClick={() => setSide(value)}>{LABEL[value]}</button>)}
    </div>
    {loading ? <p role="status">Loading conflict versions…</p> : error ? <p role="alert">{error}</p> : <pre tabIndex={0} aria-label={`${side} conflict content`}>{shown === null ? "This version does not contain the file." : shown || "(empty file)"}</pre>}
    {onTakeSide && side !== "base" && data && !loading && !error && (shown === null
      ? <p>This side deleted the file. To take that, delete the working file, then mark it resolved.</p>
      : <>
        <div><button type="button" className="git-button" disabled={disabled || taking || !data.oids?.[side]} onClick={() => void take(side)}>Use {side} for this file</button></div>
        <p>Replaces the working file with this side, after a checkpoint of the file as it is now. The conflict stays until you mark it resolved.</p>
      </>)}
    {taken && <p role="status">The working file now has {LABEL[taken]}. Check it, then mark it resolved.</p>}
    <p>“Ours” and “theirs” are Git’s index roles.{operation && ROLES[operation] ? ` ${ROLES[operation]}` : ""} Review the actual content before resolving.</p>
    <div>{onOpenFile && <button type="button" className="git-button" onClick={onOpenFile}>Open working file</button>}<button type="button" className="git-text-button" disabled={loading} onClick={() => { setConfirmed(null); refresh(); }}>Refresh versions</button></div>
    <label className="git-resolution-check"><input type="checkbox" checked={confirmed === identity} onChange={(event) => setConfirmed(event.target.checked ? identity : null)} />I reviewed the saved file and resolved this conflict.</label>
    {notice && <p role="alert">{notice}</p>}
    <div><button type="button" className="git-button" onClick={onClose}>Cancel</button><button type="button" className="git-button" disabled={disabled || confirmed !== identity} onClick={async () => {
      if (getFileState(working) !== "clean") { setNotice("Save your editor changes before marking this file resolved."); return; }
      setConfirmed(null); await onResolved();
    }}>Mark resolved</button></div>
    <p>Mark resolved stages the saved file for the next commit; it does not merge content automatically.</p>
  </section>;
}
