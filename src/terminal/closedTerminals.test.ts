import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Pane } from "../terminalPanes";
import { leafIds } from "./paneUtils";
import {
  applyClosedTerminalRetention, endRetainedTerminals, getClosedTerminals, MAX_ENTRIES, MAX_LIVE,
  resetClosedTerminalsForTests, retainClosedTerminal, setClosedTerminalDisposer, takeClosedTerminal,
} from "./closedTerminals";

let nextId = 1;
const leaf = (cwd = "/work/relay"): Pane => ({ kind: "leaf", id: nextId++, initialCwd: cwd, historyKey: `k${nextId}` });
const split = (a: Pane, b: Pane): Pane => ({ kind: "split", id: nextId++, dir: "row", ratio: 0.4, a, b });
const tab = (root: Pane, title = "relay") => ({ title, root, focused: leafIds(root)[0] });

describe("closed terminals", () => {
  const disposed: number[] = [];
  beforeEach(() => { vi.useFakeTimers(); disposed.length = 0; setClosedTerminalDisposer((id) => disposed.push(id)); });
  afterEach(() => { resetClosedTerminalsForTests(); vi.useRealTimers(); });

  it("keeps a closed terminal's sessions running for the window, then ends them", () => {
    const root = split(leaf(), leaf("/work/relay/src"));
    const entry = retainClosedTerminal(tab(root), "30s", 0);
    expect(entry).toMatchObject({ live: true, panes: 2, cwd: "/work/relay", expiresAt: 30_000 });
    expect(disposed).toEqual([]);
    vi.advanceTimersByTime(30_000);
    expect(disposed).toEqual(leafIds(root));
    expect(getClosedTerminals()[0]).toMatchObject({ live: false, expiresAt: null });
  });

  it("with retention off, disposes now exactly as an immediate close did", () => {
    const root = leaf();
    expect(retainClosedTerminal(tab(root), "off").live).toBe(false);
    expect(disposed).toEqual(leafIds(root));
  });

  it("reopening a live entry returns the same leaves so running shells reattach", () => {
    const root = split({ ...leaf(), restored: true } as Pane, leaf());
    retainClosedTerminal(tab(root), "2m");
    const reopened = takeClosedTerminal()!;
    expect(reopened.live).toBe(true);
    expect(leafIds(reopened.root)).toEqual(leafIds(root));
    expect(reopened.root.kind === "split" && reopened.root.a.kind === "leaf" && reopened.root.a.restored).toBe(false);
    vi.advanceTimersByTime(600_000);
    expect(disposed).toEqual([]);
    expect(getClosedTerminals()).toHaveLength(0);
  });

  it("reconstructs an ended entry as fresh leaves in the same folders and shape", () => {
    const root = split(leaf("/a"), leaf("/b"));
    retainClosedTerminal(tab(root), "off");
    const reopened = takeClosedTerminal()!;
    expect(reopened.live).toBe(false);
    expect(leafIds(reopened.root).some((id) => leafIds(root).includes(id))).toBe(false);
    const r = reopened.root;
    expect(r.kind === "split" && r.ratio).toBe(0.4);
    expect(r.kind === "split" && r.a.kind === "leaf" && [r.a.initialCwd, r.a.restored, r.a.historyKey !== "k2"]).toEqual(["/a", true, true]);
  });

  it("bounds running background sessions and remembered entries", () => {
    const roots = Array.from({ length: MAX_ENTRIES + 2 }, () => leaf());
    roots.forEach((root) => retainClosedTerminal(tab(root), "10m"));
    expect(getClosedTerminals().filter((entry) => entry.live)).toHaveLength(MAX_LIVE);
    expect(getClosedTerminals()).toHaveLength(MAX_ENTRIES);
    // Every session that is no longer live was disposed exactly once.
    expect(new Set(disposed).size).toBe(disposed.length);
    expect(disposed).toHaveLength(roots.length - MAX_LIVE);
  });

  it("ends retained sessions explicitly and when retention is shortened", () => {
    const a = leaf(); const b = leaf();
    retainClosedTerminal(tab(a), "10m", Date.now());
    expect(endRetainedTerminals()).toBe(1);
    expect(disposed).toEqual(leafIds(a));
    retainClosedTerminal(tab(b), "10m", Date.now());
    applyClosedTerminalRetention("off");
    expect(disposed).toEqual([...leafIds(a), ...leafIds(b)]);
    expect(getClosedTerminals().every((entry) => !entry.live)).toBe(true);
  });
});
