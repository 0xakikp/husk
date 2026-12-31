import { useEffect, useMemo, useState } from "react";
import { getSessionStatus, subscribeSessionStatus } from "../terminal/registry";
import { getTerminalStatus, subscribeTerminalStatus } from "../terminal/statusBarState";
import { leafIds } from "../terminal/paneUtils";
import { branchState, isRepo, status as gitStatus, type BranchState, type GitFile } from "../git/client";
import { listTimelineWorkspaces, type TimelineWorkspace } from "../timeline/store";
import type { TermTab } from "../useTerminalTabs";
import { describePane, type PaneSession } from "./homeModel";

/** Every pane of every terminal tab, kept current as shells start, run
 *  commands and exit. Reads in-memory observations only; nothing is sent to
 *  a shell. */
export function usePaneSessions(tabs: readonly TermTab[]): PaneSession[] {
  const leaves = useMemo(() => tabs.flatMap((tab) => leafIds(tab.root).map((leafId) => ({ tab, leafId }))), [tabs]);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((value) => value + 1);
    const stops = leaves.flatMap(({ leafId }) => [subscribeTerminalStatus(leafId, bump), subscribeSessionStatus(leafId, bump)]);
    return () => { for (const stop of stops) stop(); };
  }, [leaves]);
  return useMemo(
    () => leaves.map(({ tab, leafId }) => describePane(tab, leafId, getTerminalStatus(leafId), getSessionStatus(leafId))),
    // `version` re-reads the observations after a change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [leaves, version],
  );
}

export type WorkspaceGit =
  | { state: "none" | "loading" | "not-repo" | "unavailable" }
  | { state: "repo"; head: BranchState; files: GitFile[] };

/** The workspace's branch and changed files, read once when Home opens or
 *  the workspace changes: the same local reads as the status bar, no
 *  polling and no fetch. */
export function useWorkspaceGit(root: string): WorkspaceGit {
  const [read, setRead] = useState<{ root: string; value: WorkspaceGit } | null>(null);
  useEffect(() => {
    if (!root) return;
    let live = true;
    void (async () => {
      try {
        if (!await isRepo(root)) { if (live) setRead({ root, value: { state: "not-repo" } }); return; }
        const [head, files] = await Promise.all([branchState(root), gitStatus(root)]);
        if (live) setRead({ root, value: { state: "repo", head, files } });
      } catch {
        if (live) setRead({ root, value: { state: "unavailable" } });
      }
    })();
    return () => { live = false; };
  }, [root]);
  if (!root) return { state: "none" };
  return read?.root === root ? read.value : { state: "loading" };
}

/** Workspaces the local timeline has events for, newest first. */
export function useTimelineWorkspaces(): readonly TimelineWorkspace[] {
  const [buckets, setBuckets] = useState<readonly TimelineWorkspace[]>([]);
  useEffect(() => {
    let live = true;
    listTimelineWorkspaces().then((value) => { if (live) setBuckets(Array.isArray(value) ? value : []); }, () => { if (live) setBuckets([]); });
    return () => { live = false; };
  }, []);
  return buckets;
}

/** A clock for the greeting and relative times, ticking each minute. */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
