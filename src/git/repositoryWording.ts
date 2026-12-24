/* One wording for repository state wherever Glyph shows it (roadmap §5b):
   the status bar and its menu, the terminal's Git strip, Source Control and
   its workflows, the editor's footer, and Ask Glyph's project context.

   - The branch is its name. Without one, HEAD is "Detached at 1a2b3c4d"
     (8 characters, as Glyph's other Git views). A branch without commits is
     "main · no commits yet".
   - A change is one file with staged or unstaged work: "1 change",
     "12 changes", "No changes".
   - The upstream is "origin/main · ↑1 ↓0": commits ahead and behind as of
     the last fetch, never a remote Glyph asked. Missing from that fetch:
     "origin/main · unavailable". None: "No upstream"; no remote at all:
     "Local only · no remote". */

export type HeadState = { branch: string; detached: boolean; unborn?: boolean };
export type UpstreamState = { upstream: string | null; upstreamGone: boolean; ahead: number; behind: number };

export const HASH_LENGTH = 8;
export const NO_COMMITS_YET = "no commits yet";
export const shortHash = (oid: string) => oid.slice(0, HASH_LENGTH);

export function headLabel(head: HeadState): string {
  if (head.detached) return `Detached at ${shortHash(head.branch)}`;
  return head.unborn ? `${head.branch} · ${NO_COMMITS_YET}` : head.branch;
}

export function changesLabel(count: number): string {
  return count === 0 ? "No changes" : `${count} ${count === 1 ? "change" : "changes"}`;
}

export function upstreamLabel(state: UpstreamState & { hasRemote?: boolean }): string {
  if (state.upstream && state.upstreamGone) return `${state.upstream} · unavailable`;
  if (state.upstream) return `${state.upstream} · ↑${state.ahead} ↓${state.behind}`;
  return state.hasRemote === false ? "Local only · no remote" : "No upstream";
}

/** The upstream where its name is shown beside it: "↑1 ↓0",
 *  "Upstream unavailable" or "No upstream". */
export function syncLabel(state: UpstreamState): string {
  if (state.upstream && state.upstreamGone) return "Upstream unavailable";
  return state.upstream ? `↑${state.ahead} ↓${state.behind}` : "No upstream";
}

/** The upstream for a tooltip, saying where the counts come from. */
export function upstreamDetail(state: UpstreamState): string {
  const label = upstreamLabel(state);
  return state.upstream && !state.upstreamGone ? `${label} as of the last fetch` : label;
}

/** Shown beside the folder when it is a linked worktree. */
export const LINKED_WORKTREE = "Linked worktree";

/** The folder whose history a linked worktree shares: the main worktree, or
 *  a bare repository when the shared Git directory is not a `.git` folder. */
export function sharedHistoryPath(commonDir: string): string {
  return commonDir.replace(/[\\/]\.git$/, "") || commonDir;
}
