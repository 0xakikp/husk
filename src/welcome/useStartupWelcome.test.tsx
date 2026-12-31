// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getPrefs, hydratePrefsFromNative, setPrefs, usePrefs } from "../settings/preferences";
import { useStartupWelcome } from "./useStartupWelcome";

vi.mock("../settings/nativeConfig", () => ({ persistNativeConfigSection: vi.fn(), subscribeNativeConfigDocument: vi.fn(() => () => {}) }));

const originalPrefs = getPrefs();
let root: Root, host: HTMLDivElement, welcome: ReturnType<typeof useStartupWelcome>;
function Probe() {
  usePrefs(); // App also rerenders when any setting changes.
  welcome = useStartupWelcome();
  return null;
}
async function render(key = "launch") {
  await act(async () => root.render(<StrictMode><Probe key={key} /></StrictMode>));
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  hydratePrefsFromNative({}, originalPrefs.aiAgents);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  hydratePrefsFromNative(originalPrefs, originalPrefs.aiAgents);
});

it("walks a new profile through first-run setup once, whatever its startup view says", async () => {
  setPrefs({ startupView: "workspace" });
  await render();
  expect(welcome.isOpen).toBe(true);
  expect(welcome.startsAtHome).toBe(false);
  await act(async () => welcome.dismiss());
  expect(getPrefs()).toMatchObject({ hasSeenWelcome: true, onboardingCompleted: true, startupView: "workspace" });
  expect(welcome.isOpen).toBe(false);
  await render("next launch");
  expect(welcome.isOpen).toBe(false);
});

it("never sends an upgraded profile through the walkthrough", async () => {
  hydratePrefsFromNative({ hasSeenWelcome: true, terminalFontSize: 15 }, originalPrefs.aiAgents);
  await render();
  expect(welcome.isOpen).toBe(false);
  // Its welcome on every launch became Home.
  expect(welcome.startsAtHome).toBe(true);
  expect(getPrefs()).toMatchObject({ onboardingCompleted: true, startupView: "home", terminalFontSize: 15 });
});

it("opens Home at every launch for the Home startup view without changing it", async () => {
  setPrefs({ onboardingCompleted: true, startupView: "home" });
  await render();
  expect(welcome.isOpen).toBe(false);
  expect(welcome.startsAtHome).toBe(true);
  await render("next launch");
  expect(welcome.startsAtHome).toBe(true);
  expect(getPrefs().startupView).toBe("home");
});

it("resumes an unfinished walkthrough at the next launch after it was set aside", async () => {
  setPrefs({ onboardingStep: 3 });
  await render();
  expect(welcome.isOpen).toBe(true);
  await act(async () => welcome.pause());
  expect(welcome.isOpen).toBe(false);
  expect(getPrefs()).toMatchObject({ onboardingCompleted: false, onboardingStep: 3 });
  await render("next launch");
  expect(welcome.isOpen).toBe(true);
});

it("does not reopen on wake, focus, rerenders, or unrelated preference updates", async () => {
  await render();
  await act(async () => welcome.dismiss());
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("pageshow"));
    document.dispatchEvent(new Event("visibilitychange"));
    setPrefs({ userName: "Alex", terminalWelcomeEnabled: false });
  });
  await render();
  expect(welcome.isOpen).toBe(false);
});

it("honors another startup view, and a change only takes effect on the next launch", async () => {
  setPrefs({ onboardingCompleted: true, startupView: "terminal" });
  await render();
  expect(welcome.startsAtHome).toBe(false);
  await act(async () => setPrefs({ startupView: "home" }));
  expect(welcome.startsAtHome).toBe(false);
  await render("next launch");
  expect(welcome.startsAtHome).toBe(true);
  await act(async () => setPrefs({ startupView: "workspace" }));
  expect(welcome.startsAtHome).toBe(true);
  await render("third launch");
  expect(welcome.startsAtHome).toBe(false);
});

it("can show the walkthrough again on request without changing startup", async () => {
  setPrefs({ onboardingCompleted: true, startupView: "workspace" });
  await render();
  await act(async () => welcome.show());
  expect(welcome.isOpen).toBe(true);
  expect(getPrefs()).toMatchObject({ startupView: "workspace", onboardingCompleted: true });
  await act(async () => welcome.dismiss());
  expect(welcome.isOpen).toBe(false);
  expect(getPrefs().startupView).toBe("workspace");
});
