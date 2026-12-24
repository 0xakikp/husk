/* Branches Glyph has already read, by repository folder: the status bar's
   read of the workspace, and Source Control's read of the repository it
   shows. The Tab Navigator searches and shows these, and never runs Git
   itself: a repository's own config can name programs Git starts. */

const heads = new Map<string, string>();

function normalized(folder: string): string {
  return folder.replace(/[\\/]+$/, "");
}

/** Record what was read for `root`; null when it is not, or no longer, a repository. */
export function noteObservedHead(root: string, label: string | null): void {
  const key = normalized(root);
  if (!key) return;
  if (label) heads.set(key, label);
  else heads.delete(key);
}

/** The deepest repository read so far that holds `path`, with its branch. */
export function observedHeadFor(path: string): { root: string; label: string } | null {
  const target = normalized(path);
  let best: { root: string; label: string } | null = null;
  for (const [root, label] of heads) {
    const inside = target === root || target.startsWith(`${root}/`) || target.startsWith(`${root}\\`);
    if (inside && (!best || root.length > best.root.length)) best = { root, label };
  }
  return best;
}

export function resetObservedHeads(): void {
  heads.clear();
}
