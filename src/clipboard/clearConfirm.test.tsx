// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));

let root: Root; let host: HTMLDivElement;
const button = (text: string) => [...host.querySelectorAll("button")].find(b => b.textContent?.trim() === text)!;

async function mountPanel() {
  vi.resetModules();
  const store = await import("./store");
  const clear = vi.fn(async () => {});
  store.setClipVaultBackendForTests({
    status: async () => ({ available: true, reason: null, exists: false }),
    read: async () => null, write: async () => {}, clear,
  });
  await store.hydrateClipVault();
  store.pushClip("git status");
  await store.settleClipVault();
  const { ClipboardPanel } = await import("./ClipboardPanel");
  const onClose = vi.fn();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ClipboardPanel onClose={onClose} />));
  return { store, clear, onClose };
}

beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); localStorage.clear(); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("asks before clearing from the clipboard panel, like Settings", async () => {
  const { store, clear } = await mountPanel();
  await act(async () => button("Clear all…").click());
  expect(store.getClips()).toHaveLength(1);
  expect(host.querySelector('[role="alertdialog"]')!.textContent).toContain("This cannot be undone");
  await act(async () => button("Cancel").click());
  expect(store.getClips()).toHaveLength(1);
  await act(async () => button("Clear all…").click());
  await act(async () => button("Clear history").click());
  expect(store.getClips()).toHaveLength(0);
  expect(clear).toHaveBeenCalledTimes(1);
});

it("Escape backs out of the confirmation before closing the panel", async () => {
  const { store, onClose } = await mountPanel();
  await act(async () => button("Clear all…").click());
  await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
  expect(host.querySelector('[role="alertdialog"]')).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(store.getClips()).toHaveLength(1);
  await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
  expect(onClose).toHaveBeenCalledTimes(1);
});
