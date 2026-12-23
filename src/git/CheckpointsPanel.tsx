import { useCallback, useEffect, useRef, useState } from "react";
import type { RepositorySnapshot } from "./client";
import type { RepositoryActionRunner } from "./RepositoryActions";
import {
  checkpointChanges, createCheckpoint, deleteCheckpoint, listCheckpoints, restoreCheckpoint,
  type Checkpoint, type CheckpointChange, type CheckpointRestore,
} from "./checkpoints";
import { getFileState } from "../editor/dirtyStore";
import "./RepositoryActions.css";

const readable = (error: unknown) => (error instanceof Error ? error.message : typeof error === "string" ? error : "Git could not complete this request.").slice(0, 2000);
const display = (text: string) => text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
const when = (seconds: number) => new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const STATUS: Record<CheckpointChange["status"], string> = { modified: "Changed", created: "New since · restoring removes it", deleted: "Removed since · restoring brings it back" };

/** Checkpoints (PHASE10B §3): take one, see what changed since, and put back
 *  only the chosen files. Every restore is preceded by an automatic
 *  checkpoint, so it can be undone from here. */
export function CheckpointsPanel({ snapshot, onClose, onChanged, runAction }: {
  snapshot: RepositorySnapshot; onClose: () => void; onChanged: () => void; runAction: RepositoryActionRunner;
}) {
  const root = snapshot.repoRoot;
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [selected, setSelected] = useState<Checkpoint | null>(null);
  const [changes, setChanges] = useState<CheckpointChange[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [restored, setRestored] = useState<{ result: CheckpointRestore; paths: string[] } | null>(null);
  const live = useRef(true);
  const generation = useRef(0);
  const compareGeneration = useRef(0);
  useEffect(() => { live.current = true; return () => { live.current = false; generation.current++; compareGeneration.current++; }; }, []);

  const reload = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setError(null);
    try {
      const list = await listCheckpoints(root);
      if (live.current && request === generation.current) setCheckpoints(list);
    } catch (cause) { if (live.current && request === generation.current) setError(readable(cause)); }
    finally { if (live.current && request === generation.current) setLoading(false); }
  }, [root]);
  useEffect(() => { void reload(); }, [reload]);

  const compare = async (checkpoint: Checkpoint) => {
    const request = ++compareGeneration.current;
    setSelected(checkpoint); setChanges(null); setChosen(new Set()); setConfirmDelete(false); setError(null);
    try {
      const list = await checkpointChanges(root, checkpoint.id);
      if (!live.current || request !== compareGeneration.current) return;
      setChanges(list);
      setChosen(new Set(list.filter((change) => !change.blocked).map((change) => change.path)));
    } catch (cause) { if (live.current && request === compareGeneration.current) setError(readable(cause)); }
  };

  const run = async (label: string, action: (fresh: RepositorySnapshot) => Promise<unknown>, after?: () => void) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await runAction(label, action, () => { if (live.current) { after?.(); onChanged(); void reload(); } }); }
    catch (cause) { if (live.current) setError(readable(cause)); }
    finally { if (live.current) setBusy(false); }
  };

  const take = () => run("Taking checkpoint", (fresh) => createCheckpoint(fresh.repoRoot, label.trim() || "Checkpoint"), () => setLabel(""));

  const restore = (checkpoint: Checkpoint, paths: string[]) => {
    const unsaved = paths.filter((path) => getFileState(`${root.replace(/\/$/, "")}/${path}`) !== "clean");
    if (unsaved.length) { setError(`Save or discard your editor changes first: ${unsaved.slice(0, 3).map(display).join(", ")}${unsaved.length > 3 ? "…" : ""}`); return; }
    let result: CheckpointRestore | null = null;
    void run("Restoring from checkpoint", async (fresh) => { result = await restoreCheckpoint(fresh.repoRoot, fresh.repoRoot, checkpoint, paths); }, () => {
      if (result) setRestored({ result, paths });
      setSelected(null); setChanges(null); setChosen(new Set());
    });
  };

  const remove = (checkpoint: Checkpoint) => run("Deleting checkpoint", (fresh) => deleteCheckpoint(fresh.repoRoot, checkpoint.id), () => {
    setSelected(null); setChanges(null); setConfirmDelete(false);
  });

  const toggle = (path: string, on: boolean) => setChosen((current) => {
    const next = new Set(current);
    if (on) next.add(path); else next.delete(path);
    return next;
  });

  const disabled = loading || busy;
  const restorable = changes?.filter((change) => !change.blocked) ?? [];
  const allChosen = restorable.length > 0 && restorable.every((change) => chosen.has(change.path));
  const removing = changes?.filter((change) => change.status === "created" && chosen.has(change.path)).length ?? 0;

  return <section className="git-repository-actions" aria-label="Checkpoints">
    <header><strong>Checkpoints</strong><button type="button" aria-label="Close checkpoints" disabled={busy} onClick={onClose}>×</button></header>
    <div className="git-repository-action-body">
      <p className="git-action-hint">A checkpoint saves this working tree, including untracked files that are not ignored, without changing it, your staged changes or your branches. Glyph also takes one before it applies AI edits to several files, and before every restore.</p>
      {error && <p role="alert" className="git-action-error">{error}</p>}
      {restored && <div className="git-action-review" role="status">
        <strong>Restored {plural(restored.result.restored.length + restored.result.removed.length, "file")}</strong>
        {restored.result.removed.length > 0 && <p>Removed {plural(restored.result.removed.length, "file")} created since the checkpoint.</p>}
        <p>The state before the restore is saved as “{display(restored.result.before.label)}”.</p>
        <button type="button" disabled={disabled} onClick={() => { const { result, paths } = restored; setRestored(null); restore(result.before, paths); }}>Undo restore</button>
      </div>}
      <form onSubmit={(event) => { event.preventDefault(); if (!disabled) void take(); }}>
        <label>Checkpoint name<input aria-label="Checkpoint name" value={label} disabled={disabled} onChange={(event) => setLabel(event.target.value)} placeholder="Before refactoring the router" maxLength={200} autoComplete="off" /></label>
        <button type="submit" disabled={disabled}>Take checkpoint</button>
      </form>
      <div className="git-action-separator" />
      {loading && <p role="status" className="git-action-hint">Loading checkpoints…</p>}
      <ul className="git-stash-list" aria-label="Checkpoints">{checkpoints.map((checkpoint) => <li key={checkpoint.id}>
        <button type="button" disabled={busy} aria-expanded={selected?.id === checkpoint.id} onClick={() => void compare(checkpoint)}>
          <strong>{display(checkpoint.label)}</strong>
          <span>{checkpoint.automatic ? "Automatic · " : ""}{when(checkpoint.at)} · {plural(checkpoint.files, "changed file")}</span>
        </button>
      </li>)}</ul>
      {!loading && !checkpoints.length && <p className="git-action-hint">No checkpoints yet.</p>}
      {selected && <div className="git-stash-preview" aria-label={`Changes since ${selected.label}`}>
        <strong>Since “{display(selected.label)}”</strong>
        {changes === null ? <p role="status" className="git-action-hint">Comparing with the working tree…</p>
          : changes.length === 0 ? <p className="git-action-hint">The working tree matches this checkpoint.</p>
          : <fieldset className="git-checkpoint-files">
            <legend className="git-action-hint">Choose the files to put back as they were.</legend>
            <label className="git-action-checkbox"><input type="checkbox" checked={allChosen} disabled={disabled || !restorable.length} onChange={(event) => setChosen(event.target.checked ? new Set(restorable.map((change) => change.path)) : new Set())} />All restorable files</label>
            {changes.map((change) => <label key={change.path} className="git-action-checkbox git-checkpoint-file">
              <input type="checkbox" checked={chosen.has(change.path)} disabled={disabled || Boolean(change.blocked)} onChange={(event) => toggle(change.path, event.target.checked)} />
              <span className="git-checkpoint-file-text">
                <span className="git-checkpoint-path">{display(change.path)}</span>
                <span className={`git-checkpoint-status is-${change.status}`}>{STATUS[change.status]}{change.binary ? " · binary" : ""}</span>
                {change.blocked && <small className="git-action-hint">{change.blocked}</small>}
              </span>
            </label>)}
          </fieldset>}
        {changes && changes.length > 0 && <>
          <p className="git-action-warning">Restore writes the chosen files as they were in this checkpoint{removing ? ` and removes ${plural(removing, "file")} created since` : ""}. A checkpoint of the current state is taken first, so you can undo it. Staged changes and branches stay as they are.</p>
          <button type="button" disabled={disabled || chosen.size === 0} onClick={() => restore(selected, [...chosen])}>Restore {plural(chosen.size, "file")}</button>
        </>}
        <div className="git-checkpoint-delete">
          {confirmDelete
            ? <><span className="git-action-hint">Delete “{display(selected.label)}”? Its snapshot cannot be restored afterwards.</span><button type="button" disabled={disabled} onClick={() => void remove(selected)}>Delete</button><button type="button" disabled={disabled} onClick={() => setConfirmDelete(false)}>Keep</button></>
            : <button type="button" disabled={disabled} onClick={() => setConfirmDelete(true)}>Delete checkpoint…</button>}
        </div>
      </div>}
    </div>
    <footer><span>{busy ? "Working…" : "Local only · never pushed"}</span><button type="button" disabled={disabled} onClick={() => void reload()}>Refresh list</button></footer>
  </section>;
}
