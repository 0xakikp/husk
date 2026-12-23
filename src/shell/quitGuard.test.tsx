// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const editors = vi.hoisted(() => ({ paths: [] as Array<{ path: string; state: "modified" | "new" | "deleted" }>, lose: new Map<string, "modified" | "new" | "deleted" | null>(), loaded: false }));
vi.mock("../editor/dirtyStore", () => ({ unsavedPaths: () => editors.paths }));
vi.mock("../editor/unsavedFiles", () => { editors.loaded = true; return { unsavedStateOf: (path: string) => editors.lose.get(path) ?? null }; });
import { classifyQuitWork, requestQuitConfirmation, unsavedEditorWork } from "./quitGuard";
import { QuitConfirmDialog } from "./QuitConfirmDialog";

const term = (over: Partial<Parameters<typeof classifyQuitWork>[0][number]> = {}) =>
  ({ leafId: 1, label: "pnpm build", executable: "pnpm", startedAt: 1, remote: false, host: null, ...over });

describe("quit protection", () => {
  it("lists nothing when idle, so quitting never prompts", async () => {
    expect(classifyQuitWork([], [{ handle: 1, command: "done", exited: true, started_at_ms: 1 }], 0)).toEqual([]);
    await expect(requestQuitConfirmation([])).resolves.toBe(true);
  });

  it("distinguishes local work, agents, jobs, AI replies and remote work", () => {
    const items = classifyQuitWork([
      term(),
      term({ leafId: 2, label: "claude", executable: "claude" }),
      term({ leafId: 3, label: "ssh build-01", executable: "ssh", remote: true, host: "build-01" }),
      term({ leafId: 4, label: "make deploy", executable: "make", remote: true, host: "build-01" }),
    ], [{ handle: 9, command: "npm run dev", exited: false, started_at_ms: 2 }], 1, new Set([2]));
    expect(items.map((item) => [item.id, item.kind])).toEqual([
      ["term-1", "command"], ["term-2", "agent"], ["term-3", "remote-connection"], ["term-4", "remote-command"], ["job-9", "job"], ["ai", "ai"],
    ]);
    expect(items[1].retained).toBe(true);
    expect(items[2].effect).toContain("build-01");
    expect(items[2].effect).toContain("tmux");
    expect(items[3].effect).toContain("may stop unless it is detached");
    expect(items[0].effect).toBe("Runs on this computer. Quitting ends it.");
  });
});

describe("unsaved editor files on quit", () => {
  it("lists files whose text quitting would lose, without loading the editor when none are marked", async () => {
    editors.paths = []; editors.loaded = false;
    expect(await unsavedEditorWork()).toEqual([]);
    expect(editors.loaded).toBe(false);
    editors.paths = [{ path: "/w/src/router.ts", state: "modified" }, { path: "/w/missing.ts", state: "new" }, { path: "/w/gone.md", state: "deleted" }];
    editors.lose = new Map([["/w/src/router.ts", "modified"], ["/w/missing.ts", null], ["/w/gone.md", "deleted"]]);
    expect((await unsavedEditorWork()).map((item) => [item.kind, item.title, item.effect])).toEqual([
      ["unsaved", "src/router.ts", "Its unsaved changes are lost."],
      ["unsaved", "w/gone.md", "Deleted on disk; the text in the editor is lost."],
    ]);
  });
});

describe("QuitConfirmDialog", () => {
  let root: Root; let host: HTMLDivElement;
  beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ""; });

  it("defaults to keep working and resolves only on an explicit choice", async () => {
    await act(async () => root.render(<QuitConfirmDialog />));
    let result: boolean | undefined;
    await act(async () => { void requestQuitConfirmation(classifyQuitWork([term()], [], 0)).then((value) => { result = value; }); });
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain("On this computer");
    expect(dialog.textContent).toContain("pnpm build");
    const keep = Array.from(dialog.querySelectorAll("button")).find((button) => button.textContent === "Keep working")!;
    expect(document.activeElement).toBe(keep);
    await act(async () => keep.click());
    expect(result).toBe(false);
    await act(async () => { void requestQuitConfirmation(classifyQuitWork([term()], [], 0)).then((value) => { result = value; }); });
    const quit = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((button) => button.textContent === "Quit anyway") as HTMLButtonElement;
    await act(async () => quit.click());
    expect(result).toBe(true);
  });

  it("says when only unsaved files would be lost", async () => {
    await act(async () => root.render(<QuitConfirmDialog />));
    await act(async () => { void requestQuitConfirmation([{ id: "unsaved-/w/src/a.ts", kind: "unsaved", title: "src/a.ts", effect: "Its unsaved changes are lost." }]); });
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.querySelector("h2")?.textContent).toBe("Quit Glyph without saving?");
    expect(dialog.textContent).toContain("1 file has unsaved changes. Keep working to save them first.");
    expect(dialog.querySelector('[aria-label="Unsaved files"] li')?.textContent).toBe("src/a.tsIts unsaved changes are lost.");
    const keep = Array.from(dialog.querySelectorAll("button")).find((button) => button.textContent === "Keep working")!;
    await act(async () => keep.click());
  });
});
