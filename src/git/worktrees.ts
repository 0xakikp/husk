import { repositorySnapshot, runGit } from "./client";
import { checkBranchName, listBranches } from "./workspaceActions";
import { getUnsavedPathWithin } from "../editor/dirtyStore";
import { recordTimelineEvent } from "../timeline/store";

/** A worktree as `git worktree list --porcelain -z` reports it (PHASE10B §4). */
export type WorktreeEntry = {
  path: string;
  /** null before the first commit. */
  head: string | null;
  /** Short branch name; null when detached. */
  branch: string | null;
  detached: boolean;
  bare: boolean;
  /** Why it is locked ("" without a reason); null when it is not. */
  locked: string | null;
  /** Why Git would prune it, usually that its folder is gone; null otherwise. */
  prunable: string | null;
  /** The repository's main worktree, which Git lists first. */
  main: boolean;
  /** The worktree Glyph is showing. */
  current: boolean;
};

/** Ignored files Git deletes with a worktree, without asking. */
export type WorktreeRemoval = { ignored: string[]; more: boolean };

const mutation = { mutation: true, timeout: 120 };
const oidPattern = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const FOLDER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SHOWN_IGNORED = 20;
const absolute = (path: string) => path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);

export function parseWorktrees(text: string, currentRoot: string): WorktreeEntry[] {
  if (!text) return [];
  if (!text.endsWith("\0\0")) throw new Error("Git returned an incomplete worktree list. Refresh before continuing.");
  return text.slice(0, -2).split("\0\0").map((record, index) => {
    const entry: WorktreeEntry = { path: "", head: null, branch: null, detached: false, bare: false, locked: null, prunable: null, main: index === 0, current: false };
    for (const field of record.split("\0")) {
      const space = field.indexOf(" ");
      const key = space < 0 ? field : field.slice(0, space);
      const value = space < 0 ? "" : field.slice(space + 1);
      if (key === "worktree") entry.path = value;
      else if (key === "HEAD") {
        if (!oidPattern.test(value)) throw new Error("Git returned an invalid worktree.");
        entry.head = /^0+$/.test(value) ? null : value;
      } else if (key === "branch") {
        if (!value.startsWith("refs/heads/")) throw new Error("Git returned an invalid worktree.");
        entry.branch = value.slice("refs/heads/".length);
      } else if (key === "detached") entry.detached = true;
      else if (key === "bare") entry.bare = true;
      else if (key === "locked") entry.locked = value;
      else if (key === "prunable") entry.prunable = value;
      // Attributes from newer Git versions are ignored.
    }
    if (!absolute(entry.path)) throw new Error("Git returned an invalid worktree.");
    entry.current = entry.path === currentRoot;
    return entry;
  });
}

export async function listWorktrees(cwd: string): Promise<WorktreeEntry[]> {
  const repo = await repositorySnapshot(cwd);
  if (!repo) throw new Error("The repository is no longer available.");
  let out: string;
  try { out = await runGit(["worktree", "list", "--porcelain", "-z"], cwd); }
  catch (error) {
    if (/unknown switch|usage:/i.test(error instanceof Error ? error.message : "")) throw new Error("Listing worktrees needs Git 2.36 or later.");
    throw error;
  }
  return parseWorktrees(out, repo.repoRoot);
}

/** Where Glyph puts a new worktree: beside the main worktree, in
 *  `<name>.worktrees/<folder>`, so it is never inside a working tree. */
export function worktreeLocation(mainPath: string, folder: string): string {
  const root = mainPath.replace(/[\\/]+$/, "");
  const cut = Math.max(root.lastIndexOf("/"), root.lastIndexOf("\\"));
  return `${root.slice(0, cut)}/${root.slice(cut + 1)}.worktrees/${folder}`;
}

/** A folder name for a branch: feature/login → feature-login. */
export function suggestWorktreeFolder(branch: string): string {
  const slug = branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-._]+/, "").replace(/[-._]+$/, "").slice(0, 64);
  return FOLDER.test(slug) ? slug : "worktree";
}

export type NewWorktree = { folder: string; branch: string; createBranch: boolean; startRef?: string };

export async function addWorktree(options: NewWorktree, cwd: string): Promise<WorktreeEntry> {
  if (!FOLDER.test(options.folder)) throw new Error("Name the folder with letters, digits, dots, dashes or underscores, starting with a letter or digit.");
  const repo = await repositorySnapshot(cwd);
  if (!repo) throw new Error("The repository is no longer available.");
  if (repo.unborn) throw new Error("Create the first commit before adding a worktree.");
  const before = await listWorktrees(cwd);
  if (!before.length) throw new Error("Git did not list this repository's worktrees.");
  const path = worktreeLocation(before[0].path, options.folder);
  if (before.some((entry) => entry.path === path)) throw new Error("A worktree already uses this folder.");
  const branches = await listBranches(cwd);
  if (options.createBranch) {
    await checkBranchName(options.branch, cwd);
    if (branches.some((entry) => entry.ref === `refs/heads/${options.branch}`)) throw new Error("A local branch with this name already exists. Choose it as an existing branch instead.");
    if (options.startRef && !branches.some((entry) => entry.ref === options.startRef)) throw new Error("The starting branch changed. Refresh and choose it again.");
    await runGit(["worktree", "add", "-b", options.branch, "--", path, options.startRef ?? "HEAD"], cwd, mutation);
  } else {
    const branch = branches.find((entry) => entry.kind === "local" && entry.ref === `refs/heads/${options.branch}`);
    if (!branch) throw new Error("This local branch no longer exists. Refresh the branch list.");
    if (branch.worktreePath) throw new Error(`This branch is already checked out in ${branch.worktreePath}.`);
    await runGit(["worktree", "add", "--", path, branch.name], cwd, mutation);
  }
  const added = (await listWorktrees(cwd)).find((entry) => entry.path === path);
  if (!added) throw new Error("Git did not list the new worktree. Refresh the list.");
  void recordTimelineEvent("git", `Worktree added: ${options.folder} on ${options.branch}`.slice(0, 160), undefined, { workspaceRoot: repo.repoRoot });
  return added;
}

async function removable(path: string, cwd: string): Promise<WorktreeEntry> {
  const target = (await listWorktrees(cwd)).find((entry) => entry.path === path);
  if (!target) throw new Error("This worktree is no longer listed. Refresh the list.");
  if (target.main) throw new Error("The main worktree cannot be removed.");
  if (target.current) throw new Error("Glyph is showing this worktree. Switch to another folder before removing it.");
  if (target.locked !== null) throw new Error(`This worktree is locked${target.locked ? ` (${target.locked})` : ""}. Unlock it with Git in the terminal first.`);
  if (target.prunable !== null) throw new Error("This worktree's folder is gone. Use Clean up instead.");
  if (getUnsavedPathWithin(path)) throw new Error("Save or close unsaved editor files in this worktree first.");
  return target;
}

/** What removing the worktree would delete beyond its tracked files: Git
 *  removes ignored files (build output, but also files such as `.env`) with
 *  the folder, even without --force. */
export async function inspectWorktreeRemoval(path: string, cwd: string): Promise<WorktreeRemoval> {
  await removable(path, cwd);
  const out = await runGit(["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"], path, { allowTruncated: true });
  const all = out.split("\0").filter(Boolean);
  return { ignored: all.slice(0, SHOWN_IGNORED), more: all.length > SHOWN_IGNORED || out.includes("… Git output truncated") };
}

/** Remove a linked worktree. Never --force: Git itself refuses one with
 *  changes or untracked files. `reviewed` is what the person was shown; if
 *  the ignored files changed since, nothing is removed. */
export async function removeWorktree(path: string, cwd: string, reviewed: WorktreeRemoval): Promise<void> {
  const now = await inspectWorktreeRemoval(path, cwd);
  if (now.more !== reviewed.more || now.ignored.join("\0") !== reviewed.ignored.join("\0")) throw new Error("The ignored files in this worktree changed. Review them again.");
  await runGit(["worktree", "remove", "--", path], cwd, mutation);
  void recordTimelineEvent("git", `Worktree removed: ${path.split("/").pop() ?? path}`.slice(0, 160), undefined, { workspaceRoot: cwd });
}

/** Forget worktrees whose folders are gone. Locked ones are kept, as Git does. */
export async function pruneWorktrees(cwd: string): Promise<number> {
  const stale = (await listWorktrees(cwd)).filter((entry) => entry.prunable !== null && entry.locked === null);
  if (!stale.length) return 0;
  await runGit(["worktree", "prune"], cwd, mutation);
  return stale.length;
}
