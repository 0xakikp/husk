// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { classifyQuitWork, requestQuitConfirmation } from "./quitGuard";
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
});
