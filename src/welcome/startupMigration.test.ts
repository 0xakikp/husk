import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../settings/nativeConfig", () => ({ persistNativeConfigSection: vi.fn(), subscribeNativeConfigDocument: vi.fn(() => () => {}) }));

import { getPrefs, hydratePrefsFromNative, setPrefs, validatePreferences } from "../settings/preferences";

const originalPrefs = getPrefs();
const agents = originalPrefs.aiAgents;

beforeEach(() => { hydratePrefsFromNative({}, agents); });
afterEach(() => { hydratePrefsFromNative(originalPrefs, agents); });

describe("startup view", () => {
  it("opens a new profile at Home after its walkthrough", () => {
    expect(validatePreferences({})).toMatchObject({
      startupView: "home", showWelcomeOnStartup: true, onboardingCompleted: false, onboardingStep: 0,
    });
  });

  it("keeps what an existing profile did: its welcome on every launch became Home", () => {
    expect(validatePreferences({ hasSeenWelcome: true, showWelcomeOnStartup: true, sessionRestoreEnabled: true }))
      .toMatchObject({ startupView: "home", showWelcomeOnStartup: true, sessionRestoreEnabled: true });
    // Older profiles that never stored the flag saw the welcome too.
    expect(validatePreferences({ terminalFontSize: 15 })).toMatchObject({ startupView: "home", showWelcomeOnStartup: true });
  });

  it("keeps a profile without a startup welcome opening straight into its workspace", () => {
    for (const sessionRestoreEnabled of [true, false]) {
      expect(validatePreferences({ hasSeenWelcome: true, showWelcomeOnStartup: false, sessionRestoreEnabled }))
        .toMatchObject({ startupView: "workspace", showWelcomeOnStartup: false, sessionRestoreEnabled });
    }
  });

  it("keeps the legacy flag in step with the view, both ways", () => {
    setPrefs({ startupView: "terminal" });
    expect(getPrefs()).toMatchObject({ startupView: "terminal", showWelcomeOnStartup: false });
    setPrefs({ startupView: "home" });
    expect(getPrefs()).toMatchObject({ startupView: "home", showWelcomeOnStartup: true });
    // A legacy caller (or an older build) turning the welcome off.
    setPrefs({ showWelcomeOnStartup: false });
    expect(getPrefs()).toMatchObject({ startupView: "workspace", showWelcomeOnStartup: false });
    setPrefs({ showWelcomeOnStartup: true });
    expect(getPrefs()).toMatchObject({ startupView: "home", showWelcomeOnStartup: true });
  });

  it("lets a flag an older build changed later win over the stored view", () => {
    hydratePrefsFromNative({ startupView: "terminal", showWelcomeOnStartup: true }, agents);
    expect(getPrefs().startupView).toBe("home");
    hydratePrefsFromNative({ startupView: "home", showWelcomeOnStartup: false }, agents);
    expect(getPrefs().startupView).toBe("workspace");
    hydratePrefsFromNative({ startupView: "terminal", showWelcomeOnStartup: false }, agents);
    expect(getPrefs().startupView).toBe("terminal");
  });

  it("recovers an unknown view the way it would migrate", () => {
    expect(validatePreferences({ startupView: "dashboard", showWelcomeOnStartup: false }).startupView).toBe("workspace");
    expect(validatePreferences({ startupView: 3 }).startupView).toBe("home");
  });
});

describe("first-run walkthrough", () => {
  it("counts every profile saved before it existed as finished", () => {
    expect(validatePreferences({ hasSeenWelcome: false, userName: "Alex" }).onboardingCompleted).toBe(true);
    expect(validatePreferences({ hasSeenWelcome: true }).onboardingCompleted).toBe(true);
    // Agent files alone are not a saved profile.
    expect(validatePreferences({ aiAgents: agents }).onboardingCompleted).toBe(false);
  });

  it("keeps an unfinished walkthrough unfinished once this build has saved it", () => {
    setPrefs({ onboardingStep: 2 });
    const saved = JSON.parse(JSON.stringify(getPrefs()));
    expect(saved).toMatchObject({ onboardingCompleted: false, onboardingStep: 2 });
    expect(validatePreferences(saved)).toMatchObject({ onboardingCompleted: false, onboardingStep: 2 });
  });

  it("keeps the stage in range and whole", () => {
    expect(validatePreferences({ onboardingStep: 6 }).onboardingStep).toBe(6);
    expect(validatePreferences({ onboardingStep: 7 }).onboardingStep).toBe(0);
    expect(validatePreferences({ onboardingStep: 2.5 }).onboardingStep).toBe(0);
    expect(validatePreferences({ onboardingStep: "3" }).onboardingStep).toBe(0);
  });
});
