import { useEffect, useState } from "react";
import { repositorySnapshot, type RepositorySnapshot } from "../git/client";
import { headLabel } from "../git/repositoryWording";

/* Changed files for the Session outline: what Git reports for the repository
   the focused pane's shell is in, nothing more. They describe the working tree
   as it is now, so they are listed for the repository, never under the
   command that may or may not have changed them. Remote shells are not read:
   their files are on another machine. Reads go through Glyph's own status
   read (no hooks, no fsmonitor, no optional locks). */

/* The Working set's codes (workspace/workingSet.ts): U untracked, ! conflicted. */
const GIT_CODE: Record<string, string> = { M: "M", A: "A", D: "D", R: "R", C: "C", T: "T", "?": "U", U: "!" };
const GIT_LABEL: Record<string, string> = { M: "Modified", A: "Added", D: "Deleted", R: "Renamed", C: "Copied", T: "Type changed", "?": "Untracked", U: "Conflicted" };

export const CHANGES_REFRESH_MS = 30_000;

export type OutlineChangedFile = Readonly<{ path: string; absolute: string; code: string; label: string }>;
export type OutlineChanges = Readonly<{ key: string; repoRoot: string; head: string; files: readonly OutlineChangedFile[] }>;
export type OutlineChangesState =
  | { state: "unavailable"; reason: "remote" | "unknown" | "no-folder" }
  | { state: "loading" }
  | { state: "not-repository" }
  | { state: "error" }
  | { state: "ready"; changes: OutlineChanges };

export function changedFilesFrom(snapshot: Pick<RepositorySnapshot, "repoRoot" | "files">): OutlineChangedFile[] {
  const root = snapshot.repoRoot.replace(/[\\/]+$/, "");
  return snapshot.files
    .map((file) => {
      // Conflicts first, then the work tree's state over the index's, as the explorer shows.
      const raw = file.conflicted ? "U" : file.work !== " " && file.work !== "!" ? file.work : file.index;
      return Object.freeze({ path: file.path, absolute: `${root}/${file.path}`, code: GIT_CODE[raw] ?? "•", label: GIT_LABEL[raw] ?? "Changed" });
    })
    .sort((left, right) => left.path.localeCompare(right.path));
}

export function useOutlineChanges(input: {
  leafId: number;
  scopeKey: string | null;
  scope: "local" | "remote" | "unknown" | null;
  cwd: string | null;
  /** A command is running: its files may be mid-change, so wait for it. */
  busy: boolean;
  /** The last completion: each finished command is a reason to read again. */
  completedAt: number | null;
  /** Shown beside the terminal: hidden outlines read nothing. */
  active: boolean;
}): OutlineChangesState {
  const { leafId, scopeKey, scope, cwd, busy, completedAt, active } = input;
  const key = scope === "local" && cwd ? `${leafId}:${scopeKey ?? ""}:${cwd}` : null;
  const [result, setResult] = useState<{ key: string; value: OutlineChangesState } | null>(null);

  useEffect(() => {
    if (!active || !key || !cwd || busy) return;
    let cancelled = false;
    let reading = false;
    const read = async () => {
      if (reading || document.visibilityState === "hidden") return;
      reading = true;
      try {
        const snapshot = await repositorySnapshot(cwd);
        if (cancelled) return;
        setResult({ key, value: snapshot
          ? { state: "ready", changes: Object.freeze({ key, repoRoot: snapshot.repoRoot, head: headLabel(snapshot), files: Object.freeze(changedFilesFrom(snapshot)) }) }
          : { state: "not-repository" } });
      } catch {
        if (!cancelled) setResult({ key, value: { state: "error" } });
      } finally { reading = false; }
    };
    void read();
    const interval = window.setInterval(() => void read(), CHANGES_REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void read(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.clearInterval(interval); document.removeEventListener("visibilitychange", onVisible); };
  }, [key, cwd, busy, completedAt, active]);

  if (scope === "remote") return { state: "unavailable", reason: "remote" };
  if (scope !== "local") return { state: "unavailable", reason: "unknown" };
  if (!cwd || !key) return { state: "unavailable", reason: "no-folder" };
  // A result read for another pane, folder or shell never shows here.
  return result?.key === key ? result.value : { state: "loading" };
}
