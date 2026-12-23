import { onFileChanged } from "../editor/fileChanges";
import { readDir } from "../fs";
import { recordTimelineEvent } from "../timeline/store";
import { createCheckpoint } from "./checkpoints";
import { literalGitPaths, runGit, runGitOutput } from "./client";

/** The stopped Git operation that owns a repository's conflicts
 *  (PHASE10B §5). `am` is a patch series from `git am`, left to the terminal. */
export type ConflictOperation = "merge" | "rebase" | "cherry-pick" | "revert" | "am";
export type ConflictSide = "ours" | "theirs";

export const OPERATION_NAME: Record<ConflictOperation, string> = {
  merge: "merge", rebase: "rebase", "cherry-pick": "cherry-pick", revert: "revert", am: "patch series",
};

const ABORT: Record<Exclude<ConflictOperation, "am">, string[]> = {
  merge: ["merge", "--abort"], rebase: ["rebase", "--abort"], "cherry-pick": ["cherry-pick", "--abort"], revert: ["revert", "--abort"],
};

const mutation = { mutation: true, timeout: 120 };
const absolute = (root: string, path: string) => `${root.replace(/[\\/]+$/, "")}/${path}`;

async function entriesOf(folder: string) {
  try { return await readDir(folder); } catch { return null; }
}

/** What `git status` itself reads: a rebase's state folder first (a rebase
 *  that stops on a merge also writes MERGE_HEAD, and only `git rebase --abort`
 *  ends it), then the pseudo-refs. `rebase-apply` holding an `applying` file
 *  is `git am`. Null when nothing is in progress, as after a conflicting stash
 *  apply, which has nothing to abort. */
export async function conflictOperation(root: string): Promise<ConflictOperation | null> {
  const gitDir = (await runGit(["rev-parse", "--absolute-git-dir"], root)).replace(/\r?\n$/, "");
  if (!/^(?:\/|[A-Za-z]:[\\/])/.test(gitDir) || /[\u0000-\u001f]/.test(gitDir)) throw new Error("Git did not return the repository's folder.");
  if (await entriesOf(`${gitDir}/rebase-merge`)) return "rebase";
  const apply = await entriesOf(`${gitDir}/rebase-apply`);
  if (apply) return apply.some((entry) => entry.name === "applying") ? "am" : "rebase";
  for (const [ref, operation] of [["MERGE_HEAD", "merge"], ["CHERRY_PICK_HEAD", "cherry-pick"], ["REVERT_HEAD", "revert"]] as const) {
    const found = await runGitOutput(["rev-parse", "-q", "--verify", `${ref}^{commit}`], root, { acceptedExitCodes: [1] });
    if (found.exit_code === 0) return operation;
  }
  return null;
}

/** A checkpoint of the working tree as it is now, resolutions so far
 *  included. Both actions below discard work, so unlike the checkpoint before
 *  an AI edit set, failing to take one stops them. */
async function checkpointFirst(root: string, label: string) {
  try { await createCheckpoint(root, label, true); }
  catch (cause) {
    const reason = (cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "").trim();
    throw new Error(`Glyph could not take a checkpoint first, so nothing was changed.${reason ? ` ${reason}` : ""}`);
  }
}

/** Replace the working file with one side of its conflict, as
 *  `git checkout --ours|--theirs` writes it: filters, line endings and the
 *  executable bit included. The index keeps the conflict, so marking the file
 *  resolved stays the person's next step. Refused unless the file still has
 *  that side, as the regular-file blob that was shown: without its conflict,
 *  `git checkout --ours` would quietly put back the staged version instead. */
export async function takeConflictSide(path: string, side: ConflictSide, shownOid: string, root: string): Promise<void> {
  literalGitPaths([path]);
  const entries = (await runGit(["ls-files", "--unmerged", "-z", "--", path], root)).split("\0").filter(Boolean);
  if (!entries.length) throw new Error("This file no longer has a conflict. Refresh Git status.");
  const stage = side === "ours" ? "2" : "3";
  const match = entries.map((entry) => /^(\d{6}) ([0-9a-f]{40}|[0-9a-f]{64}) ([123])\t([\s\S]+)$/.exec(entry)).find((found) => found?.[3] === stage && found[4] === path);
  if (!match || match[2] !== shownOid) throw new Error("This side of the conflict changed since it was shown. Review the refreshed versions.");
  if (match[1] !== "100644" && match[1] !== "100755") throw new Error("This side is a symlink or submodule. Resolve it in the terminal.");
  await checkpointFirst(root, `Before using ${side} for ${path}`);
  await runGit(["checkout", side === "ours" ? "--ours" : "--theirs", "--", path], root, mutation);
  onFileChanged(absolute(root, path));
  void recordTimelineEvent("git", `Conflict in ${path}: used ${side}`.slice(0, 160), undefined, { workspaceRoot: root });
}

/** Abort the stopped operation, after a checkpoint. The operation is read
 *  again first, so one other than the person saw is never aborted. */
export async function abortOperation(root: string, expected: ConflictOperation): Promise<void> {
  if (expected === "am") throw new Error("Continue or abort the patch series in the terminal (git am --abort).");
  const now = await conflictOperation(root);
  if (now !== expected) {
    throw new Error(now ? `A ${OPERATION_NAME[now]} is in progress now, not a ${OPERATION_NAME[expected]}. Review the refreshed status.` : "Nothing is in progress any more. Review the refreshed status.");
  }
  await checkpointFirst(root, `Before aborting the ${OPERATION_NAME[expected]}`);
  await runGit(ABORT[expected], root, mutation);
  void recordTimelineEvent("git", `Aborted the ${OPERATION_NAME[expected]}`, undefined, { workspaceRoot: root });
}
