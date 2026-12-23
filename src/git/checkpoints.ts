import { invoke } from "@tauri-apps/api/core";
import { onFileChanged } from "../editor/fileChanges";
import { recordTimelineEvent } from "../timeline/store";

/** A snapshot of a repository's working tree (PHASE10B §3): tracked changes
 *  and untracked files that are not ignored, kept under
 *  refs/glyph/checkpoints/. Taking one changes nothing in the working tree,
 *  the index, HEAD, branches or the stash list. */
export type Checkpoint = {
  id: string;
  oid: string;
  label: string;
  /** Unix seconds. */
  at: number;
  automatic: boolean;
  /** Files that differed from HEAD when it was taken. */
  files: number;
};

/** From the checkpoint to now. `created`: exists now, not in the checkpoint,
 *  so restoring removes it. `deleted`: in the checkpoint, gone now, so
 *  restoring brings it back. */
export type CheckpointChange = {
  path: string;
  status: "modified" | "created" | "deleted";
  binary: boolean;
  blocked: string | null;
};

export type CheckpointRestore = { restored: string[]; removed: string[]; before: Checkpoint };

const absolute = (root: string, path: string) => `${root.replace(/\/+$/, "")}/${path}`;

export const listCheckpoints = (root: string) => invoke<Checkpoint[]>("git_checkpoint_list", { cwd: root });

export const checkpointChanges = (root: string, id: string) =>
  invoke<CheckpointChange[]>("git_checkpoint_changes", { cwd: root, id });

export const deleteCheckpoint = (root: string, id: string) => invoke<void>("git_checkpoint_delete", { cwd: root, id });

export async function createCheckpoint(root: string, label: string, automatic = false): Promise<Checkpoint> {
  const checkpoint = await invoke<Checkpoint>("git_checkpoint_create", { cwd: root, label, automatic });
  if (!automatic) void recordTimelineEvent("git", `Checkpoint taken: ${checkpoint.label.slice(0, 80)}`, undefined, { workspaceRoot: root });
  return checkpoint;
}

/** An automatic checkpoint before Glyph changes several files at once. It is
 *  a safety net beside Undo, so a folder that is not a repository, or a
 *  refusal (too many untracked files), never blocks the change itself. */
export async function checkpointBefore(root: string, label: string): Promise<Checkpoint | null> {
  try { return await createCheckpoint(root, label, true); }
  catch { return null; }
}

/** Restore the chosen paths. `root` is the folder the checkpoint list came
 *  from; paths are relative to the repository's top level, as listed. */
export async function restoreCheckpoint(root: string, repoRoot: string, checkpoint: Checkpoint, paths: string[]): Promise<CheckpointRestore> {
  const result = await invoke<CheckpointRestore>("git_checkpoint_restore", { cwd: root, id: checkpoint.id, paths });
  for (const path of [...result.restored, ...result.removed]) onFileChanged(absolute(repoRoot, path));
  const count = result.restored.length + result.removed.length;
  void recordTimelineEvent("git", `Restored ${count} file${count === 1 ? "" : "s"} from checkpoint ${checkpoint.label.slice(0, 80)}`, undefined, { workspaceRoot: root });
  return result;
}
