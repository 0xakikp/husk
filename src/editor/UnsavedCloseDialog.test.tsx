// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ state: "clean" as string, unsaved: null as null | string, save: vi.fn(async () => {}), toast: vi.fn() }));
vi.mock("./dirtyStore", () => ({ getFileState: () => mock.state }));
vi.mock("./unsavedFiles", () => ({ unsavedStateOf: () => mock.unsaved, saveEditorFile: mock.save }));
vi.mock("../toast", () => ({ toast: mock.toast }));

import { UnsavedCloseDialog } from "./UnsavedCloseDialog";
import { confirmUnsavedClose, readyToClose } from "./closeGuard";

let host: HTMLDivElement; let root: Root;
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks(); mock.state = "clean"; mock.unsaved = null;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<UnsavedCloseDialog />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === text)!;
const file = { path: "/w/src/router.ts", name: "router.ts", remoteHost: null };

describe("closing a file tab with unsaved text", () => {
  it("closes a clean tab without asking or loading the editor helpers", async () => {
    expect(await readyToClose(file)).toBe(true);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    // Marked unsaved but nothing to lose (a placeholder for a file that could not be opened).
    mock.state = "new";
    expect(await readyToClose(file)).toBe(true);
    expect(mock.save).not.toHaveBeenCalled();
  });

  it("asks first, with Save focused; Save writes before closing", async () => {
    mock.state = "modified"; mock.unsaved = "modified";
    let decision!: Promise<boolean>;
    await act(async () => { decision = readyToClose(file); });
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain("Save changes to router.ts?");
    expect(dialog.textContent).toContain("Changed since it was last saved. If you don't save, the changes are lost.");
    expect(document.activeElement?.textContent).toBe("Save");
    await act(async () => button("Save").click());
    expect(await decision).toBe(true);
    expect(mock.save).toHaveBeenCalledWith("/w/src/router.ts", null);
  });

  it("keeps the tab when the save fails, and lets Don't save and Cancel decide", async () => {
    mock.state = "deleted"; mock.unsaved = "deleted";
    mock.save.mockRejectedValueOnce(new Error("Permission denied"));
    let decision!: Promise<boolean>;
    await act(async () => { decision = readyToClose(file); });
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain("Deleted on disk. Its text is only in this editor.");
    await act(async () => button("Save").click());
    expect(await decision).toBe(false);
    expect(mock.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Failed to save file", message: "Error: Permission denied" }));

    await act(async () => { decision = readyToClose(file); });
    await act(async () => button("Don't save").click());
    expect(await decision).toBe(true);

    await act(async () => { decision = readyToClose(file); });
    await act(async () => button("Cancel").click());
    expect(await decision).toBe(false);
    expect(mock.save).toHaveBeenCalledTimes(1);
  });

  it("cancels a second question while one is open, and Escape cancels", async () => {
    let first!: Promise<string>;
    await act(async () => { first = confirmUnsavedClose([{ path: "/w/a", name: "a", state: "modified" }]); });
    expect(await confirmUnsavedClose([{ path: "/w/b", name: "b", state: "modified" }])).toBe("cancel");
    await act(async () => { document.querySelector('[role="alertdialog"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(await first).toBe("cancel");
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });
});
