import { useSyncExternalStore } from "react";
import { getWorkspaceRoot, useWorkspaceRoot } from "../workspace/store";

/* The repository Source Control opened from a workspace folder that holds
   several (PHASE10B §11). History, issues and reviews read this one, so
   they show the repository Source Control shows. The workspace stays the
   terminal's. Kept for the session, one per workspace folder. */

export type OpenedRepository = {
  /** Its top folder, as Git printed it. */
  root: string;
  /** The folder found in the workspace, and its path from there. */
  folder: string;
  relative: string;
};

const opened = new Map<string, OpenedRepository>();
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function openRepository(workspace: string, repository: OpenedRepository): void {
  const base = workspace.replace(/\/+$/, "");
  if (!base || !repository.folder.startsWith(`${base}/`)) throw new Error("Glyph opens only a repository inside the workspace folder.");
  opened.set(workspace, repository);
  emit();
}

export function closeRepository(workspace: string): void {
  if (opened.delete(workspace)) emit();
}

export function useOpenedRepository(workspace: string): OpenedRepository | null {
  return useSyncExternalStore(subscribe, () => opened.get(workspace) ?? null);
}

/** Where Git views read: the repository opened in Source Control, or else
 *  the workspace folder. */
export function getGitRoot(): string {
  const workspace = getWorkspaceRoot();
  return opened.get(workspace)?.root ?? workspace;
}

export function useGitRoot(): string {
  const workspace = useWorkspaceRoot();
  return useOpenedRepository(workspace)?.root ?? workspace;
}

/** For tests. */
export function resetOpenedRepositories(): void {
  opened.clear();
  emit();
}
