// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("../toast", () => ({ toast: vi.fn() }));

let root: Root; let host: HTMLDivElement;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); localStorage.clear(); });
afterEach(() => { host.remove(); document.body.innerHTML = ""; });

it("returns focus to the field it was opened from, so ⌘V pastes the chosen entry there", async () => {
  vi.resetModules();
  const store = await import("./store");
  store.setClipVaultBackendForTests({
    status: async () => ({ available: true, reason: null, exists: false }),
    read: async () => null, write: async () => {}, clear: async () => {},
  });
  await store.hydrateClipVault();
  store.pushClip("npm test");
  await store.settleClipVault();
  const { ClipboardPanel } = await import("./ClipboardPanel");
  const field = document.createElement("textarea"); field.setAttribute("aria-label", "Message Ask Glyph");
  document.body.append(field); field.focus();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ClipboardPanel onClose={() => {}} />));
  expect(document.activeElement).not.toBe(field);
  await act(async () => root.unmount());
  expect(document.activeElement).toBe(field);
});
