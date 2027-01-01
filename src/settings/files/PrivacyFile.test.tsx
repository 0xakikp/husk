// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  prefs: { clipboardHistory: "saved", terminalRestoreScrollback: false, terminalScrollbackRetentionDays: 7 } as Record<string, unknown>,
  vault: { phase: "ready" } as { phase: string; reason?: string },
  saved: 0,
}));
vi.mock("../preferences", () => ({ usePrefs: () => fx.prefs }));
vi.mock("../nativeConfig", () => ({ useNativeConfigStatus: () => ({ path: null }) }));
vi.mock("../crashReporting", () => ({ useSentryEnabled: () => false }));
vi.mock("../../clipboard/store", () => ({ useClipVault: () => fx.vault, useClipHistory: () => [], savedClipCount: () => fx.saved }));
vi.mock("./CrashFile", () => ({ CrashFile: () => null }));
vi.mock("./TerminalHistorySettings", () => ({ TerminalHistorySettings: () => null }));
vi.mock("./ClipboardPrivacySettings", () => ({ ClipboardPrivacySettings: () => null }));
import { PrivacyGlance } from "./PrivacyFile";

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  fx.prefs = { clipboardHistory: "saved", terminalRestoreScrollback: false, terminalScrollbackRetentionDays: 7 };
  fx.vault = { phase: "ready" };
  fx.saved = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const render = async () => { await act(async () => root.render(<PrivacyGlance />)); };

it("reports what the clipboard really keeps, and why, when saved history cannot open", async () => {
  fx.saved = 3;
  await render();
  expect(host.textContent).toContain("Saved, encrypted");
  expect(host.textContent).toContain("3 items saved");

  fx.vault = { phase: "unavailable", reason: "the keychain refused" };
  fx.saved = 0;
  await render();
  expect(host.textContent).toContain("This launch only");
  expect(host.textContent).toContain("Saved history is unavailable; nothing is written unencrypted.");
  expect(host.textContent).not.toContain("Saved, encrypted");

  fx.prefs = { ...fx.prefs, clipboardHistory: "off" };
  await render();
  expect(host.textContent).toContain("Off");
  expect(host.textContent).not.toContain("Saved history is unavailable");
});
