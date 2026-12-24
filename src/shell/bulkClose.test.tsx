// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bulkCloseTargets, closeFilesInBulk, closeTerminalsInBulk, planTerminalClose, requestCloseConfirmation, type CloseQuestion } from "./bulkClose";
import { CloseTabsDialog } from "./CloseTabsDialog";
import type { ObservedTerminalWork } from "./quitGuard";

const work = (leafId: number, over: Partial<ObservedTerminalWork> = {}): ObservedTerminalWork =>
  ({ leafId, label: "pnpm build", executable: "pnpm", startedAt: 1, remote: false, host: null, ...over });
const tab = (id: number, title = `Terminal ${id}`, leaves = [id]) => ({ id, title, leaves });

describe("bulk close targets", () => {
  it("takes the other tabs, or those to the right, never pinned ones", () => {
    const tabs = [{ id: 1, pinned: true }, { id: 2 }, { id: 3 }, { id: 4, pinned: true }, { id: 5 }];
    expect(bulkCloseTargets(tabs, 2, "others").map((t) => t.id)).toEqual([2, 5]);
    expect(bulkCloseTargets(tabs, 2, "right").map((t) => t.id)).toEqual([5]);
    expect(bulkCloseTargets(tabs, 0, "right").map((t) => t.id)).toEqual([2, 3, 5]);
    expect(bulkCloseTargets(tabs, 4, "right")).toEqual([]);
    expect(bulkCloseTargets(tabs, -1, "others")).toEqual([]);
    expect(bulkCloseTargets(tabs, 5, "others")).toEqual([]);
  });
});

describe("planning a terminal close", () => {
  it("with retention off, ends everything, says how for each kind of work, and closes idle tabs first", () => {
    const plan = planTerminalClose({
      tabs: [tab(1, "build"), tab(2, "idle"), tab(3, "prod", [3, 4])],
      work: [
        work(1),
        work(3, { label: "ssh prod", executable: "ssh", remote: true, host: "prod" }),
        work(4, { label: "make deploy", executable: "make", remote: true, host: "prod" }),
        work(9, { label: "claude", executable: "claude" }),
      ],
      retention: "off", maxLive: 3, retained: [],
    });
    expect(plan.order).toEqual([2, 1, 3]);
    expect(plan.kept).toBe(0);
    expect(plan.ended).toBe(3);
    expect(plan.items.map((item) => [item.id, item.kind, item.tab, item.title, item.effect])).toEqual([
      ["term-1", "command", "build", "pnpm build", "Closing ends it."],
      ["term-3", "remote-connection", "prod", "ssh prod", "Closing ends this connection to prod. Work on that host stops unless it runs in tmux, screen or nohup."],
      ["term-4", "remote-command", "prod", "make deploy", "Runs on prod. Closing ends the connection, so it may stop unless it is detached."],
    ]);
  });

  it("names an agent as one, and keeps shells running for the window while they fit", () => {
    const plan = planTerminalClose({
      tabs: [tab(1, "agent"), tab(2, "prod")],
      work: [work(1, { label: "claude", executable: "claude" }), work(2, { label: "ssh prod", executable: "ssh", remote: true, host: "prod" })],
      retention: "2m", maxLive: 3, retained: [],
    });
    expect(plan.kept).toBe(2);
    expect(plan.ended).toBe(0);
    expect(plan.items.map((item) => [item.kind, item.effect])).toEqual([
      ["agent", "Keeps running unseen for 2 minutes after closing. Reopen the tab with Cmd/Ctrl+Shift+T to return to it; after that it ends."],
      ["remote-connection", "The connection to prod stays open for 2 minutes after closing. Reopen the tab with Cmd/Ctrl+Shift+T to return to it; after that it closes."],
    ]);
  });

  it("keeps the busy tabs among the newest closes, ends the rest past the limit, and warns about shells closed earlier", () => {
    const plan = planTerminalClose({
      tabs: [tab(1), tab(2), tab(3), tab(4), tab(5, "idle")],
      work: [work(1), work(2), work(3), work(4), work(20, { label: "tail -f log" }), work(30, { label: "npm test" })],
      retention: "10m", maxLive: 3,
      // Newest first: 10 stays among the three newest only if fewer than three close now.
      retained: [tab(10, "older"), tab(20, "logs"), tab(30, "tests")],
    });
    expect(plan.order).toEqual([5, 1, 2, 3, 4]);
    expect(plan.kept).toBe(3);
    expect(plan.ended).toBe(2);
    const limit = "Glyph keeps only 3 closed terminals running, so closing";
    expect(plan.items.map((item) => [item.id, item.closedEarlier ?? false, item.effect])).toEqual([
      ["term-1", false, `${limit} ends it.`],
      ["term-2", false, expect.stringContaining("Keeps running unseen for 10 minutes")],
      ["term-3", false, expect.stringContaining("Keeps running unseen for 10 minutes")],
      ["term-4", false, expect.stringContaining("Keeps running unseen for 10 minutes")],
      ["term-20", true, `Closed earlier and still running. ${limit} these tabs ends it.`],
      ["term-30", true, `Closed earlier and still running. ${limit} these tabs ends it.`],
    ]);
    // Two closes leave room for the newest shell closed earlier; the others end.
    const small = planTerminalClose({ tabs: [tab(1), tab(2)], work: [work(1), work(10), work(20)], retention: "30s", maxLive: 3, retained: [tab(10), tab(20), tab(30)] });
    expect(small.items.filter((item) => item.closedEarlier).map((item) => item.id)).toEqual(["term-20"]);
    // With retention off nothing is kept, so shells closed earlier keep their place.
    const off = planTerminalClose({ tabs: [tab(1), tab(2)], work: [work(20)], retention: "off", maxLive: 3, retained: [tab(10), tab(20)] });
    expect(off.items).toEqual([]);
  });
});

describe("closing terminals in bulk", () => {
  const deps = (over: Partial<Parameters<typeof closeTerminalsInBulk>[1]> = {}) => ({
    work: () => [] as ObservedTerminalWork[], retained: () => [], retention: "2m" as const, maxLive: 3,
    confirm: vi.fn(async () => true), close: vi.fn(), ...over,
  });

  it("closes idle tabs without asking, in plan order", async () => {
    const d = deps();
    await expect(closeTerminalsInBulk([tab(1), tab(2)], d)).resolves.toBe(true);
    expect(d.confirm).not.toHaveBeenCalled();
    expect(d.close).toHaveBeenCalledExactlyOnceWith([1, 2]);
    const none = deps();
    await expect(closeTerminalsInBulk([], none)).resolves.toBe(false);
    expect(none.close).not.toHaveBeenCalled();
  });

  it("asks once about running work and closes nothing unless the person chooses to", async () => {
    const keep = deps({ work: () => [work(1)], confirm: vi.fn(async () => false) });
    await expect(closeTerminalsInBulk([tab(1), tab(2)], keep)).resolves.toBe(false);
    expect(keep.close).not.toHaveBeenCalled();
    expect(keep.confirm).toHaveBeenCalledExactlyOnceWith({ count: 2, items: [expect.objectContaining({ id: "term-1" })], kept: 2, ended: 0, window: "2 minutes" });
    const close = deps({ work: () => [work(1)], retention: "off" });
    await expect(closeTerminalsInBulk([tab(1), tab(2)], close)).resolves.toBe(true);
    expect(close.confirm).toHaveBeenCalledWith(expect.objectContaining({ kept: 0, ended: 2, window: null }));
    expect(close.close).toHaveBeenCalledExactlyOnceWith([2, 1]);
  });
});

describe("closing files in bulk", () => {
  const files = [{ path: "/w/a.ts", name: "a.ts" }, { path: "/w/b.ts", name: "b.ts", remoteHost: "prod" }, { path: "/w/c.ts", name: "c.ts" }];
  type File = Readonly<{ path: string; name: string; remoteHost?: string | null }>;
  const deps = (choice: "save" | "discard" | "cancel", over: { unsaved?: (path: string) => "modified" | "new" | null; save?: (file: File) => Promise<void> } = {}) => ({
    unsaved: over.unsaved ?? ((path: string) => path === "/w/a.ts" ? "modified" as const : path === "/w/b.ts" ? "new" as const : null),
    confirm: vi.fn(async () => choice),
    save: vi.fn<(file: File) => Promise<void>>(over.save ?? (async () => {})),
    remove: vi.fn<(path: string) => void>(),
    failed: vi.fn<(file: File, error: unknown) => void>(),
  });

  it("closes clean files without asking", async () => {
    const d = deps("cancel", { unsaved: () => null });
    await expect(closeFilesInBulk(files, d)).resolves.toBe(3);
    expect(d.confirm).not.toHaveBeenCalled();
    expect(d.remove.mock.calls.map(([path]) => path)).toEqual(["/w/a.ts", "/w/b.ts", "/w/c.ts"]);
  });

  it("asks one question about every unsaved file, and Cancel closes none", async () => {
    const d = deps("cancel");
    await expect(closeFilesInBulk(files, d)).resolves.toBe(0);
    expect(d.confirm).toHaveBeenCalledExactlyOnceWith([{ path: "/w/a.ts", name: "a.ts", state: "modified" }, { path: "/w/b.ts", name: "b.ts", state: "new" }]);
    expect(d.remove).not.toHaveBeenCalled();
    expect(d.save).not.toHaveBeenCalled();
  });

  it("Don't save closes them all; Save saves each first and keeps open any that fails", async () => {
    const discard = deps("discard");
    await expect(closeFilesInBulk(files, discard)).resolves.toBe(3);
    expect(discard.save).not.toHaveBeenCalled();
    const error = new Error("disk full");
    const save = deps("save", { save: async (file) => { if (file.path === "/w/b.ts") throw error; } });
    await expect(closeFilesInBulk(files, save)).resolves.toBe(2);
    expect(save.save.mock.calls.map(([file]) => file)).toEqual([files[0], files[1]]);
    expect(save.failed).toHaveBeenCalledExactlyOnceWith(files[1], error);
    expect(save.remove.mock.calls.map(([path]) => path)).toEqual(["/w/a.ts", "/w/c.ts"]);
  });
});

describe("CloseTabsDialog", () => {
  let root: Root; let host: HTMLDivElement;
  beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ""; });
  const ask = async (question: CloseQuestion) => {
    const answer: { value?: boolean } = {};
    await act(async () => { void requestCloseConfirmation(question).then((value) => { answer.value = value; }); });
    return answer;
  };
  const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((b) => b.textContent === label)!;

  it("answers at once when nothing runs, and refuses a second question while one is open", async () => {
    await expect(requestCloseConfirmation({ count: 2, items: [], kept: 2, ended: 0, window: "2 minutes" })).resolves.toBe(true);
    await act(async () => root.render(<CloseTabsDialog />));
    const plan = planTerminalClose({ tabs: [tab(1, "build"), tab(2)], work: [work(1)], retention: "2m", maxLive: 3, retained: [] });
    const first = await ask({ count: 2, items: plan.items, kept: plan.kept, ended: plan.ended, window: "2 minutes" });
    await expect(requestCloseConfirmation({ count: 1, items: plan.items, kept: 1, ended: 0, window: null })).resolves.toBe(false);
    await act(async () => button("Keep tabs open").click());
    expect(first.value).toBe(false);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it("states what closing does, defaults to keeping the tabs, and closes only on the explicit choice", async () => {
    await act(async () => root.render(<CloseTabsDialog />));
    const plan = planTerminalClose({
      tabs: [tab(1, "build"), tab(2, "prod"), tab(3), tab(4), tab(5)],
      work: [work(1), work(2, { label: "ssh prod", executable: "ssh", remote: true, host: "prod" }), work(20, { label: "npm test" })],
      retention: "2m", maxLive: 3, retained: [tab(20, "tests")],
    });
    const answer = await ask({ count: 5, items: plan.items, kept: plan.kept, ended: plan.ended, window: "2 minutes" });
    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(dialog.querySelector("h2")!.textContent).toBe("Close 5 terminals while work is running?");
    expect(dialog.querySelector("p")!.textContent).toBe("1 command and 1 remote connection are still running in them. Glyph keeps 3 closed terminals running for 2 minutes; the shells of the other 2 end now. 1 command in terminals closed earlier would end too.");
    expect(Array.from(dialog.querySelectorAll("section")).map((section) => [section.getAttribute("aria-label"), section.querySelectorAll("li").length]))
      .toEqual([["On this computer", 1], ["Connected to remote hosts", 1], ["Closed earlier, still running", 1]]);
    expect(dialog.querySelector('[data-kind="remote-connection"]')!.textContent).toContain("Remote connection · prod");
    expect(document.activeElement).toBe(button("Keep tabs open"));
    await act(async () => button("Close 5 terminals").click());
    expect(answer.value).toBe(true);
  });

  it("words one terminal, retention off and Escape plainly", async () => {
    await act(async () => root.render(<CloseTabsDialog />));
    const items = planTerminalClose({ tabs: [tab(1, "build")], work: [work(1)], retention: "2m", maxLive: 3, retained: [] }).items;
    const kept = await ask({ count: 1, items, kept: 1, ended: 0, window: "2 minutes" });
    const text = () => document.querySelector('[role="alertdialog"] p')!.textContent;
    expect(document.querySelector('[role="alertdialog"] h2')!.textContent).toBe("Close 1 terminal while work is running?");
    expect(text()).toBe("1 command is still running in it. Its shell keeps running for 2 minutes after closing; Cmd/Ctrl+Shift+T reopens it.");
    await act(async () => document.querySelector('[role="alertdialog"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(kept.value).toBe(false);
    const ended = await ask({ count: 3, items, kept: 0, ended: 3, window: null });
    expect(text()).toBe("1 command is still running in them. Closing ends their shells.");
    await act(async () => button("Keep tabs open").click());
    expect(ended.value).toBe(false);
  });
});

describe("CloseTabsDialog wording by kind", () => {
  let root: Root; let host: HTMLDivElement;
  beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ""; });

  it("names what runs, agents first, and joins the kinds plainly", async () => {
    await act(async () => root.render(<CloseTabsDialog />));
    const plan = planTerminalClose({
      tabs: [tab(1), tab(2), tab(3), tab(4, "logs")],
      work: [work(1, { label: "claude", executable: "claude" }), work(2), work(3), work(4, { label: "tail -f", executable: "tail", remote: true, host: "prod" })],
      retention: "off", maxLive: 3, retained: [],
    });
    let answer: boolean | undefined;
    await act(async () => { void requestCloseConfirmation({ count: 4, items: plan.items, kept: 0, ended: 4, window: null }).then((value) => { answer = value; }); });
    expect(document.querySelector('[role="alertdialog"] p')!.textContent)
      .toBe("1 coding agent, 2 commands and 1 remote command are still running in them. Closing ends their shells.");
    const keep = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((b) => b.textContent === "Keep tabs open")!;
    await act(async () => keep.click());
    expect(answer).toBe(false);
  });
});
