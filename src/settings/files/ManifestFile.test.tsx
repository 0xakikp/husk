// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ openUrl: vi.fn(), check: vi.fn(), openArea: vi.fn() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => Promise.resolve("9.9.9-test") }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: mocks.openUrl }));
vi.mock("../../updater", () => ({ checkForUpdates: mocks.check }));
vi.mock("../nativeConfig", () => ({ useNativeConfigStatus: () => ({ ready: true, path: "~/.husk/config.toml", error: null }) }));
vi.mock("../DiagnosticsButton", () => ({ DiagnosticsButton: () => null }));
vi.mock("../settingsNavigation", () => ({ openSettingsArea: mocks.openArea }));
vi.mock("../config/controls", () => ({ ConfigEditor: ({ children }: { children: React.ReactNode }) => children }));

import { ManifestFile } from "./ManifestFile";

let host: HTMLDivElement; let root: Root;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.clearAllMocks(); });
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith(text))!;

it("shows the approved identity, the real version and no legacy mark", async () => {
  await act(async () => root.render(<ManifestFile />));
  expect(host.querySelector("h2")?.textContent).toBe("Your terminal. Reimagined.");
  expect(host.textContent).toContain("A terminal-native workspace for building software, understanding systems and working with intelligence.");
  expect(host.textContent).toContain("Version 9.9.9-test");
  expect(host.querySelector('img[src="/logo.png"]')).toBeNull();
  expect(host.querySelector("svg")).not.toBeNull();
});

it("uses the existing updater and only links that exist", async () => {
  await act(async () => root.render(<ManifestFile />));
  await act(async () => button("Check for updates").click());
  expect(mocks.check).toHaveBeenCalledWith(true);
  for (const [label, url] of [["What's new", "/releases"], ["License", "/blob/main/LICENSE"], ["Report an issue", "/issues/new"], ["Documentation", "#readme"]] as const) {
    await act(async () => button(label).click());
    expect(mocks.openUrl).toHaveBeenLastCalledWith(`https://github.com/0xakikp/glyph${url}`);
  }
});

it("lists only shortcuts the app binds", async () => {
  await act(async () => root.render(<ManifestFile />));
  const keys = [...host.querySelectorAll(".about-shortcuts kbd")].map((k) => k.textContent);
  expect(keys.map((k) => k?.replace(/^(⌘|Ctrl)/, ""))).toEqual(["K", "⇧L", "⇧V", "T"].map((k) => (keys[0]?.startsWith("Ctrl") ? k.replace("⇧", "Shift+") : k)));
  expect(host.textContent).not.toMatch(/(⌘|Ctrl),/);
});
