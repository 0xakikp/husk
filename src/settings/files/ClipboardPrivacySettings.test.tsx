// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";

const KEY = "husk:clipboard-history";
const FAKE_TOKEN = "ghp_" + "C".repeat(36);
let root: Root;
let host: HTMLDivElement;

async function mount(saved: unknown[]) {
  localStorage.setItem(KEY, JSON.stringify(saved));
  const { vi } = await import("vitest");
  vi.resetModules();
  const { ClipboardPrivacySettings } = await import("./ClipboardPrivacySettings");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ClipboardPrivacySettings />));
}
const button = (text: string) => [...host.querySelectorAll("button")].find(b => b.textContent === text)!;

beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); localStorage.clear(); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("shows saved secrets masked, and removes only after the user asks", async () => {
  await mount([{ id: "a", text: "npm test", createdAt: 2 }, { id: "b", text: `export TOKEN=${FAKE_TOKEN}`, createdAt: 1 }]);
  expect(host.textContent).toContain("1 stored item looks like a key, token or password");
  expect(host.textContent).not.toContain(FAKE_TOKEN);
  await act(async () => button("Review").click());
  const listed = host.querySelector('[aria-label="Clipboard items that look sensitive"]')!;
  expect(listed.textContent).toContain("expo••••••••");
  expect(listed.textContent).not.toContain(FAKE_TOKEN);
  // Nothing has been removed by opening the review.
  expect(JSON.parse(localStorage.getItem(KEY)!)).toHaveLength(2);
  await act(async () => button("Remove all listed").click());
  expect(JSON.parse(localStorage.getItem(KEY)!).map((c: { id: string }) => c.id)).toEqual(["a"]);
  expect(host.textContent).toContain("Removed 1 item.");
});

it("clears history only after confirmation", async () => {
  await mount([{ id: "a", text: "npm test", createdAt: 2 }]);
  expect(host.textContent).toContain("1 item saved on this device.");
  await act(async () => button("Clear clipboard history").click());
  expect(localStorage.getItem(KEY)).not.toBeNull();
  await act(async () => button("Confirm clear history").click());
  expect(localStorage.getItem(KEY)).toBeNull();
});

it("says why saved history is unavailable, keeps older items, and offers a retry", async () => {
  localStorage.setItem(KEY, JSON.stringify([{ id: "a", text: "npm test", createdAt: 2 }]));
  const { vi } = await import("vitest");
  vi.resetModules();
  const store = await import("../../clipboard/store");
  const status = vi.fn(async () => ({ available: false, reason: "The keychain did not allow access.", exists: false }));
  store.setClipVaultBackendForTests({ status, read: vi.fn(), write: vi.fn(), clear: vi.fn() });
  await store.hydrateClipVault();
  const { ClipboardPrivacySettings } = await import("./ClipboardPrivacySettings");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ClipboardPrivacySettings />));
  expect(host.textContent).toContain("Saved history is not available: The keychain did not allow access.");
  expect(host.textContent).toContain("Nothing is written to disk unencrypted");
  expect(host.textContent).toContain("1 item saved by an earlier version is still unencrypted");
  expect(JSON.parse(localStorage.getItem(KEY)!)).toHaveLength(1);
  await act(async () => button("Try again").click());
  expect(status).toHaveBeenCalledTimes(2);
});

it("does not report an unreadable encrypted file as empty", async () => {
  const { vi } = await import("vitest");
  vi.resetModules();
  const store = await import("../../clipboard/store");
  const status = vi.fn(async () => ({ available: false, reason: "The key is missing.", exists: true }));
  store.setClipVaultBackendForTests({ status, read: vi.fn(), write: vi.fn(), clear: vi.fn() });
  await store.hydrateClipVault();
  const { ClipboardPrivacySettings } = await import("./ClipboardPrivacySettings");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ClipboardPrivacySettings />));
  expect(host.textContent).toContain("Encrypted history on this device cannot be opened right now");
  expect(host.textContent).not.toContain("0 items saved");
  expect(button("Clear clipboard history").disabled).toBe(false);
});
