import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getPrefs,
  hydratePrefsFromNative,
  preferencesForNativeConfig,
  PREFS_STORAGE_KEY,
  resolveAiConversationFontSize,
  setPrefs,
  validatePreferences,
  type Prefs,
} from "./preferences";
import { persistNativeConfigSection } from "./nativeConfig";

vi.mock("./nativeConfig", () => ({ persistNativeConfigSection: vi.fn(), subscribeNativeConfigDocument: vi.fn(() => () => {}) }));

describe("resolveAiConversationFontSize", () => {
  it("follows terminal text at one pixel smaller", () => {
    expect(resolveAiConversationFontSize({ terminalFontSize: 14, aiFontSizeMode: "terminal", aiMiniFontSize: 9 })).toBe(13);
  });

  it("keeps followed text within the readable 12–15px range", () => {
    expect(resolveAiConversationFontSize({ terminalFontSize: 11, aiFontSizeMode: "terminal", aiMiniFontSize: 9 })).toBe(12);
    expect(resolveAiConversationFontSize({ terminalFontSize: 18, aiFontSizeMode: "terminal", aiMiniFontSize: 9 })).toBe(15);
  });

  it("uses and bounds the independent custom size", () => {
    expect(resolveAiConversationFontSize({ terminalFontSize: 14, aiFontSizeMode: "custom", aiMiniFontSize: 16 })).toBe(16);
    expect(resolveAiConversationFontSize({ terminalFontSize: 14, aiFontSizeMode: "custom", aiMiniFontSize: 30 })).toBe(18);
  });
});

describe("preference validation", () => {
  it.each([null, false, 2, "settings", [], [null]])("recovers a malformed root %j", (value) => {
    expect(validatePreferences(value)).toMatchObject({ terminalFontSize: 14, theme: "dark", background: { opacity: 100 } });
  });

  it("recovers individual fields without dropping unrelated preferences", () => {
    const result = validatePreferences({
      terminalFontSize: "90", terminalScrollback: -1, zoomLevel: Infinity,
      editorMinimap: "false", theme: "solarized", fontFamily: "missing",
      userName: "Alex", editorFontSize: 16, terminalWelcomeEnabled: false,
      aiContextBudgetKb: 999, aiPanelDock: "top", aiMiniFontSize: NaN,
    });
    expect(result).toMatchObject({
      terminalFontSize: 14, terminalScrollback: 10_000, zoomLevel: 1,
      editorMinimap: false, theme: "dark", fontFamily: "iosevka", userName: "Alex",
      editorFontSize: 16, terminalWelcomeEnabled: false, aiContextBudgetKb: 32,
      aiPanelDock: "right", aiMiniFontSize: 12,
    });
  });

  it("validates nested background fields and preserves brightness migration", () => {
    expect(validatePreferences({ background: { enabled: true, path: "/fixture/image.png", dir: [], opacity: 70, blur: "2", fit: "invalid", dim: 20 } }).background)
      .toEqual({ enabled: true, path: "/fixture/image.png", dir: "", opacity: 56, blur: 0, fit: "cover" });
    expect(validatePreferences({ background: null }).background.opacity).toBe(100);
    expect(validatePreferences({ background: { opacity: 80, dim: Infinity } }).background.opacity).toBe(80);
  });

  it("discards invalid list entries individually and removes unknown/retired keys", () => {
    const validAgent = { id: "reviewer", name: "Reviewer", icon: "R", systemPrompt: "Review carefully." };
    const result = validatePreferences({
      aiAgents: [null, {}, validAgent, validAgent, { ...validAgent, id: "../unsafe" }],
      activeAgentId: "missing",
      aiPromptTemplates: [null, { id: "explain", label: "Explain", icon: "?", prompt: "Explain this." }, { id: "bad", prompt: 22 }],
      workflowSuggestionDismissals: [null, "a", 1, "b"],
      unknown: true, aiTtsVoice: "retired", customCSS: ".test { color: red; }",
    });
    expect(result.aiAgents).toEqual([validAgent]);
    expect(result.activeAgentId).toBe("reviewer");
    expect(result.aiPromptTemplates).toHaveLength(1);
    expect(result.workflowSuggestionDismissals).toEqual(["a", "b"]);
    expect(result).not.toHaveProperty("unknown");
    expect(result).not.toHaveProperty("aiTtsVoice");
    expect(result.customCSS).toBe(".test { color: red; }");
  });

  it("validates colors, optional values, enum choices and finite numeric bounds", () => {
    expect(validatePreferences({ accentColor: "url(script)", aiTabColor: "border-l-amber-500", setupAssistantDismissed: "yes", panelGaps: 1000, aiComposerSideWidth: 100_000 }))
      .toMatchObject({ accentColor: "#11c700", aiTabColor: "border-l-amber-500", setupAssistantDismissed: false, panelGaps: 0, aiComposerSideWidth: 380 });
    expect(validatePreferences({ terminalScrollback: 0, editorTabSize: 3, zoomLevel: 1.2, aiContextBudgetKb: 64 }))
      .toMatchObject({ terminalScrollback: 0, editorTabSize: 3, zoomLevel: 1.2, aiContextBudgetKb: 64 });
    expect(validatePreferences({ accentColor: "#AbC", aiComposerBgColor: "#123" }))
      .toMatchObject({ accentColor: "#AAbbCC", aiComposerBgColor: "#112233" });
  });

  it("returns independent nested defaults and keeps AI font migration", () => {
    const first = validatePreferences({});
    first.background.opacity = 10;
    first.aiAgents[0].name = "Changed";
    expect(validatePreferences({}).background.opacity).toBe(100);
    expect(validatePreferences({}).aiAgents[0].name).toBe("Architect");
    expect(validatePreferences({ aiMiniFontSize: 11 }).aiFontSizeMode).toBe("terminal");
    expect(validatePreferences({ aiMiniFontSize: 15 }).aiFontSizeMode).toBe("custom");
  });
});

describe("default appearance for new and existing profiles", () => {
  it("starts a new profile in Carbon and writes it to the first config", () => {
    expect(validatePreferences({}).darkTheme).toBe("carbon");
    expect(validatePreferences({ aiAgents: [] }).darkTheme).toBe("carbon");
    // main.tsx creates a new profile's config.toml from exactly this.
    expect(preferencesForNativeConfig(validatePreferences({})).darkTheme).toBe("carbon");
  });

  it("keeps Carbon for a profile saved without a dark surface", () => {
    expect(validatePreferences({ userName: "Alex" }).darkTheme).toBe("carbon");
    expect(validatePreferences({ hasSeenWelcome: true }).darkTheme).toBe("carbon");
    expect(validatePreferences({ theme: "light" })).toMatchObject({ theme: "light", darkTheme: "carbon" });
  });

  it.each(["pitch-black", "carbon"] as const)("keeps an explicit %s on new and existing profiles", (darkTheme) => {
    expect(validatePreferences({ darkTheme }).darkTheme).toBe(darkTheme);
    expect(validatePreferences({ darkTheme, userName: "Alex", theme: "light" }).darkTheme).toBe(darkTheme);
  });
});

describe("Precision appearance compatibility", () => {
  it.each([undefined, null, "dark", "oled", 1, false, {}])("defaults missing or invalid dark surface %j to carbon", (darkTheme) => {
    expect(validatePreferences({ darkTheme, theme: "light", accentColor: "#445566", fontFamily: "fira" }))
      .toMatchObject({ darkTheme: "carbon", theme: "light", accentColor: "#445566", fontFamily: "fira" });
  });

  it("migrates only the retired dark surface when hydrating a native profile", () => {
    const original = getPrefs();
    const saved = validatePreferences({
      ...original, theme: "light", darkTheme: "carbon", accentColor: "#4567ab", fontFamily: "fira",
      terminalFontSize: 17, terminalCursorStyle: "bar", interfaceDensity: "compact", aiMiniOpacity: 63,
      background: { ...original.background, enabled: true, opacity: 61, path: "/fixture/wall.png" },
    });
    try {
      hydratePrefsFromNative({ ...saved, darkTheme: "graphite" }, saved.aiAgents);
      expect(getPrefs()).toEqual(saved);
      expect(preferencesForNativeConfig().darkTheme).toBe("carbon");
    } finally {
      hydratePrefsFromNative(original, original.aiAgents);
    }
  });

  it("retains the dark variant through light mode and native configuration hydration", () => {
    const original = getPrefs();
    vi.mocked(persistNativeConfigSection).mockClear();
    try {
      hydratePrefsFromNative({ ...original, theme: "dark", darkTheme: "pitch-black" }, original.aiAgents);
      expect(preferencesForNativeConfig()).toMatchObject({ theme: "dark", darkTheme: "pitch-black" });
      expect(persistNativeConfigSection).not.toHaveBeenCalled();
      setPrefs({ theme: "light" });
      expect(getPrefs()).toMatchObject({ theme: "light", darkTheme: "pitch-black" });
      setPrefs({ theme: "dark" });
      expect(getPrefs()).toMatchObject({ theme: "dark", darkTheme: "pitch-black" });
      setPrefs({ darkTheme: "carbon" });
      expect(preferencesForNativeConfig().darkTheme).toBe("carbon");
    } finally {
      hydratePrefsFromNative(original, original.aiAgents);
    }
  });

  it("defaults to Iosevka at 14px without overriding saved terminal typography", () => {
    expect(validatePreferences({})).toMatchObject({ fontFamily: "iosevka", terminalFontSize: 14, terminalLineHeight: 1.6 });
    const previous = { fontFamily: "system", terminalFontSize: 13 };
    expect(validatePreferences(previous)).toMatchObject(previous);
    expect(validatePreferences({ fontFamily: "fira", terminalLineHeight: 1.25 })).toMatchObject({ fontFamily: "fira", terminalLineHeight: 1.25 });
    for (const value of [0, 3, NaN, Infinity, "1.5"]) expect(validatePreferences({ terminalLineHeight: value }).terminalLineHeight).toBe(1.6);
  });

  it("defaults to flush panes without legacy panel decoration", () => {
    expect(validatePreferences({})).toMatchObject({
      frostedGlass: false, panelGaps: 0, panelGapStyle: "none", panelShadows: false,
      activePanelGlow: false, neonBorderGlow: false,
      animationsEnabled: true, background: { enabled: false },
      aiMiniOpacity: 100, aiMiniBgDim: 0, aiMiniBgBlur: 0, aiComposerBgStyle: "default",
    });
  });

  it("retains saved panel values and personal appearance without migrating or writing", () => {
    const original = getPrefs();
    const saved = {
      frostedGlass: true, panelGaps: 11, panelGapStyle: "dots" as const, panelShadows: true,
      activePanelGlow: true, neonBorderGlow: true, accentColor: "#aa44cc", fontFamily: "fira" as const,
      aiMiniOpacity: 35, aiMiniBgBlur: 14, aiMiniBgDim: 50, aiComposerBgStyle: "solid" as const, aiComposerBgColor: "#223344",
      background: { ...original.background, enabled: true, path: "/fixture/wallpaper.png", opacity: 35 },
    };
    vi.mocked(persistNativeConfigSection).mockClear();
    try {
      expect(validatePreferences(saved)).toMatchObject(saved);
      hydratePrefsFromNative(saved, original.aiAgents);
      expect(getPrefs()).toMatchObject(saved);
      expect(preferencesForNativeConfig()).toMatchObject(saved);
      expect(persistNativeConfigSection).not.toHaveBeenCalled();
    } finally {
      hydratePrefsFromNative(original, original.aiAgents);
    }
  });
});

describe("hidden files preference", () => {
  const originalPrefs = getPrefs();
  let storage: Map<string, string>;

  beforeEach(() => {
    storage = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    vi.mocked(persistNativeConfigSection).mockClear();
  });

  afterEach(() => {
    hydratePrefsFromNative(originalPrefs, originalPrefs.aiAgents);
    vi.unstubAllGlobals();
  });

  it("shows hidden files when a new or existing configuration has no saved choice", async () => {
    expect(validatePreferences({}).showHidden).toBe(true);
    hydratePrefsFromNative({ terminalFontSize: 15 }, originalPrefs.aiAgents);
    expect(getPrefs()).toMatchObject({ showHidden: true, terminalFontSize: 15 });
    expect(persistNativeConfigSection).not.toHaveBeenCalled();
    storage.set(PREFS_STORAGE_KEY, JSON.stringify({ terminalFontSize: 14 }));
    vi.resetModules();
    const reloaded = await import("./preferences");
    expect(reloaded.getPrefs()).toMatchObject({ showHidden: true, terminalFontSize: 14 });
  });

  it.each([true, false])("preserves a saved native and browser choice of %s", async (showHidden) => {
    expect(validatePreferences({ showHidden }).showHidden).toBe(showHidden);
    hydratePrefsFromNative({ showHidden }, originalPrefs.aiAgents);
    expect(getPrefs().showHidden).toBe(showHidden);
    expect(preferencesForNativeConfig().showHidden).toBe(showHidden);
    expect(persistNativeConfigSection).not.toHaveBeenCalled();
    vi.resetModules();
    const reloaded = await import("./preferences");
    expect(reloaded.getPrefs().showHidden).toBe(showHidden);
  });

  it("persists an opt-out and keeps it through unrelated preference edits", async () => {
    hydratePrefsFromNative({}, originalPrefs.aiAgents);
    setPrefs({ showHidden: false });
    expect(persistNativeConfigSection).toHaveBeenCalledWith(
      "preferences", expect.objectContaining({ showHidden: false }), expect.objectContaining({ showHidden: true }),
    );
    setPrefs({ terminalFontSize: 16 });
    expect(getPrefs()).toMatchObject({ showHidden: false, terminalFontSize: 16 });
    expect(JSON.parse(storage.get(PREFS_STORAGE_KEY)!)).toMatchObject({ showHidden: false, terminalFontSize: 16 });
    vi.resetModules();
    const reloaded = await import("./preferences");
    expect(reloaded.getPrefs().showHidden).toBe(false);
  });
});

describe("saved terminal history preferences", () => {
  it("defaults to opt-out and seven-day retention, with more in-memory scrollback", () => {
    expect(validatePreferences({})).toMatchObject({ terminalRestoreScrollback: false, terminalScrollbackRetentionDays: 7, terminalScrollback: 10_000 });
  });

  it.each([0, 1000, 5000, 50_000])("retains the user's explicit scrollback value %s", (terminalScrollback) => {
    expect(validatePreferences({ terminalScrollback }).terminalScrollback).toBe(terminalScrollback);
  });

  it("does not couple output recording to session restoration", () => {
    expect(validatePreferences({ terminalRestoreScrollback: true, sessionRestoreEnabled: false }))
      .toMatchObject({ terminalRestoreScrollback: true, sessionRestoreEnabled: false });
    expect(validatePreferences({ terminalRestoreScrollback: false, sessionRestoreEnabled: true }))
      .toMatchObject({ terminalRestoreScrollback: false, sessionRestoreEnabled: true });
  });

  it.each([[0, 1], [-100, 1], [1, 1], [7, 7], [14.9, 14], [30, 30], [1000, 30]])("clamps retention %s to %s days", (value, expected) => {
    expect(validatePreferences({ terminalScrollbackRetentionDays: value }).terminalScrollbackRetentionDays).toBe(expected);
  });

  it.each([null, "30", true, {}, NaN, Infinity, -Infinity])("uses safe defaults for invalid consent/retention %j", (value) => {
    expect(validatePreferences({ terminalRestoreScrollback: value, terminalScrollbackRetentionDays: value }))
      .toMatchObject({ terminalRestoreScrollback: typeof value === "boolean" ? value : false, terminalScrollbackRetentionDays: 7 });
  });

  it("round-trips the preferences through native config without enabling session restore", () => {
    const original = getPrefs();
    try {
      hydratePrefsFromNative({ terminalRestoreScrollback: true, terminalScrollbackRetentionDays: 30, terminalScrollback: 1000, sessionRestoreEnabled: false }, original.aiAgents);
      const persisted = preferencesForNativeConfig();
      expect(persisted).toMatchObject({ terminalRestoreScrollback: true, terminalScrollbackRetentionDays: 30, terminalScrollback: 1000, sessionRestoreEnabled: false });
      hydratePrefsFromNative(persisted, original.aiAgents);
      expect(getPrefs()).toMatchObject(persisted);
    } finally {
      hydratePrefsFromNative(original, original.aiAgents);
    }
  });
});

describe("terminal welcome preference", () => {
  const originalPrefs = getPrefs();
  let storage: Map<string, string>;

  beforeEach(() => {
    storage = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    hydratePrefsFromNative({}, originalPrefs.aiAgents);
    vi.mocked(persistNativeConfigSection).mockClear();
  });

  afterEach(() => {
    hydratePrefsFromNative(originalPrefs, originalPrefs.aiAgents);
    vi.unstubAllGlobals();
  });

  it("defaults on for new and existing configurations without the setting", async () => {
    expect(getPrefs().terminalWelcomeEnabled).toBe(true);
    expect(preferencesForNativeConfig().terminalWelcomeEnabled).toBe(true);
    storage.set(PREFS_STORAGE_KEY, JSON.stringify({ terminalFontSize: 14 }));
    vi.resetModules();
    const reloaded = await import("./preferences");
    expect(reloaded.getPrefs().terminalWelcomeEnabled).toBe(true);
    expect(reloaded.getPrefs().terminalFontSize).toBe(14);
  });

  it("persists disabling to native config and the browser fallback, including reload", async () => {
    setPrefs({ terminalWelcomeEnabled: false });
    expect(getPrefs().terminalWelcomeEnabled).toBe(false);
    expect(JSON.parse(storage.get(PREFS_STORAGE_KEY)!).terminalWelcomeEnabled).toBe(false);
    expect(persistNativeConfigSection).toHaveBeenCalledWith(
      "preferences",
      expect.objectContaining({ terminalWelcomeEnabled: false }),
      expect.objectContaining({ terminalWelcomeEnabled: true }),
    );
    const nativePreferences = preferencesForNativeConfig();
    hydratePrefsFromNative(nativePreferences, originalPrefs.aiAgents);
    expect(getPrefs().terminalWelcomeEnabled).toBe(false);
    vi.resetModules();
    const reloaded = await import("./preferences");
    expect(reloaded.getPrefs().terminalWelcomeEnabled).toBe(false);
  });

  it("can re-enable the welcome after disabling it", () => {
    hydratePrefsFromNative({ terminalWelcomeEnabled: false }, originalPrefs.aiAgents);
    setPrefs({ terminalWelcomeEnabled: true });
    expect(getPrefs().terminalWelcomeEnabled).toBe(true);
    expect(preferencesForNativeConfig().terminalWelcomeEnabled).toBe(true);
  });

  it.each([undefined, null, "false", 0, {}, []])("defaults safely for invalid stored value %j", (value) => {
    hydratePrefsFromNative(
      { terminalWelcomeEnabled: value } as unknown as Partial<Prefs>,
      originalPrefs.aiAgents,
    );
    expect(getPrefs().terminalWelcomeEnabled).toBe(true);
  });
});

describe("startup welcome preference", () => {
  const originalPrefs = getPrefs();
  let storage: Map<string, string>;

  beforeEach(() => {
    storage = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    hydratePrefsFromNative({}, originalPrefs.aiAgents);
    vi.mocked(persistNativeConfigSection).mockClear();
  });

  afterEach(() => {
    hydratePrefsFromNative(originalPrefs, originalPrefs.aiAgents);
    vi.unstubAllGlobals();
  });

  it("defaults on for a new installation", () => {
    expect(getPrefs().showWelcomeOnStartup).toBe(true);
    expect(preferencesForNativeConfig().showWelcomeOnStartup).toBe(true);
    expect(getPrefs().hasSeenWelcome).toBe(false);
  });

  it("enables startup welcome when migrating an existing native configuration", () => {
    hydratePrefsFromNative({
      hasSeenWelcome: true,
      sessionRestoreEnabled: false,
      terminalWelcomeEnabled: false,
      userName: "Alex",
    }, originalPrefs.aiAgents);
    expect(getPrefs()).toMatchObject({
      showWelcomeOnStartup: true,
      hasSeenWelcome: true,
      sessionRestoreEnabled: false,
      terminalWelcomeEnabled: false,
      userName: "Alex",
    });
    expect(persistNativeConfigSection).not.toHaveBeenCalled();
  });

  it("enables startup welcome when migrating the browser fallback", async () => {
    storage.set(PREFS_STORAGE_KEY, JSON.stringify({ hasSeenWelcome: true, terminalWelcomeEnabled: false }));
    vi.resetModules();
    const reloaded = await import("./preferences");
    expect(reloaded.getPrefs()).toMatchObject({
      showWelcomeOnStartup: true,
      hasSeenWelcome: true,
      terminalWelcomeEnabled: false,
    });
  });

  it("persists an opt-out to native config and the browser fallback, including reload", async () => {
    setPrefs({ showWelcomeOnStartup: false });
    expect(getPrefs().showWelcomeOnStartup).toBe(false);
    expect(JSON.parse(storage.get(PREFS_STORAGE_KEY)!).showWelcomeOnStartup).toBe(false);
    expect(persistNativeConfigSection).toHaveBeenCalledWith(
      "preferences",
      expect.objectContaining({ showWelcomeOnStartup: false }),
      expect.objectContaining({ showWelcomeOnStartup: true }),
    );
    hydratePrefsFromNative(preferencesForNativeConfig(), originalPrefs.aiAgents);
    expect(getPrefs().showWelcomeOnStartup).toBe(false);
    vi.resetModules();
    const reloaded = await import("./preferences");
    expect(reloaded.getPrefs().showWelcomeOnStartup).toBe(false);
  });

  it("can be re-enabled without changing onboarding, session restore, or terminal greeting", () => {
    hydratePrefsFromNative({
      showWelcomeOnStartup: false,
      hasSeenWelcome: true,
      sessionRestoreEnabled: false,
      terminalWelcomeEnabled: false,
    }, originalPrefs.aiAgents);
    setPrefs({ showWelcomeOnStartup: true });
    expect(getPrefs()).toMatchObject({
      showWelcomeOnStartup: true,
      hasSeenWelcome: true,
      sessionRestoreEnabled: false,
      terminalWelcomeEnabled: false,
    });
  });

  it.each([undefined, null, "false", 0, {}, []])("defaults safely for invalid native value %j", (value) => {
    hydratePrefsFromNative(
      { showWelcomeOnStartup: value } as unknown as Partial<Prefs>,
      originalPrefs.aiAgents,
    );
    expect(getPrefs().showWelcomeOnStartup).toBe(true);
  });

  it.each([null, "false", 0, {}, []])("defaults safely for invalid browser value %j", async (value) => {
    storage.set(PREFS_STORAGE_KEY, JSON.stringify({ showWelcomeOnStartup: value, hasSeenWelcome: true }));
    vi.resetModules();
    const reloaded = await import("./preferences");
    expect(reloaded.getPrefs().showWelcomeOnStartup).toBe(true);
    expect(reloaded.getPrefs().hasSeenWelcome).toBe(true);
  });
});

describe("Phase 08 appearance and welcome preferences", () => {
  it("gives new profiles the first-pane welcome and keeps existing behaviour", () => {
    expect(validatePreferences({}).terminalWelcomeScope).toBe("first");
    expect(validatePreferences({ aiAgents: [] }).terminalWelcomeScope).toBe("first");
    expect(validatePreferences({ userName: "Alex" }).terminalWelcomeScope).toBe("every");
    expect(validatePreferences({ terminalWelcomeEnabled: true }).terminalWelcomeScope).toBe("every");
    expect(validatePreferences({ terminalWelcomeEnabled: false }).terminalWelcomeScope).toBe("off");
    expect(validatePreferences({ terminalWelcomeScope: "first", terminalWelcomeEnabled: true })).toMatchObject({ terminalWelcomeScope: "first", terminalWelcomeEnabled: true });
  });

  it("keeps the legacy boolean in agreement and lets a later legacy change win", () => {
    expect(validatePreferences({ terminalWelcomeScope: "off" }).terminalWelcomeEnabled).toBe(false);
    expect(validatePreferences({ terminalWelcomeScope: "every", terminalWelcomeEnabled: false }).terminalWelcomeScope).toBe("off");
    expect(validatePreferences({ terminalWelcomeScope: "off", terminalWelcomeEnabled: true }).terminalWelcomeScope).toBe("every");
  });

  it("validates new appearance keys and falls back to defaults", () => {
    const valid = validatePreferences({ terminalLetterSpacing: 1.5, terminalPaddingMode: "custom", terminalPadding: 8, terminalCursorColor: "#abc", interfaceFont: "inter", interfaceDensity: "compact" });
    expect(valid).toMatchObject({ terminalLetterSpacing: 1.5, terminalPaddingMode: "custom", terminalPadding: 8, terminalCursorColor: "#aabbcc", interfaceFont: "inter", interfaceDensity: "compact" });
    const invalid = validatePreferences({ terminalLetterSpacing: 9, terminalPaddingMode: "wide", terminalPadding: 3.5, terminalCursorColor: "red", interfaceFont: "comic", interfaceDensity: "tiny" });
    expect(invalid).toMatchObject({ terminalLetterSpacing: 0, terminalPaddingMode: "auto", terminalPadding: 16, terminalCursorColor: "", interfaceFont: "theme", interfaceDensity: "comfortable" });
  });

  it("keeps the icon preference in the same profile as density: Semantic by default, Monochrome when chosen", () => {
    expect(validatePreferences({}).interfaceIcons).toBe("semantic");
    expect(validatePreferences({ interfaceIcons: "mono" }).interfaceIcons).toBe("mono");
    // An unknown or retired value returns to the default without touching density.
    expect(validatePreferences({ interfaceIcons: "rainbow", interfaceDensity: "compact" })).toMatchObject({ interfaceIcons: "semantic", interfaceDensity: "compact" });
    // It persists through the same write as every other preference.
    setPrefs({ interfaceIcons: "mono" });
    expect(getPrefs().interfaceIcons).toBe("mono");
    expect(vi.mocked(persistNativeConfigSection)).toHaveBeenLastCalledWith("preferences", expect.objectContaining({ interfaceIcons: "mono" }), expect.anything());
    setPrefs({ interfaceIcons: "semantic" });
  });
});

describe("Phase 08B side-by-side width mode", () => {
  it("keeps a width the user dragged to, and uses Auto otherwise", () => {
    expect(validatePreferences({ aiComposerSideWidth: 520 }).aiComposerSideWidthMode).toBe("manual");
    expect(validatePreferences({ aiComposerSideWidth: 380 }).aiComposerSideWidthMode).toBe("auto");
    expect(validatePreferences({}).aiComposerSideWidthMode).toBe("auto");
    expect(validatePreferences({ aiComposerSideWidth: 520, aiComposerSideWidthMode: "auto" }).aiComposerSideWidthMode).toBe("auto");
    expect(validatePreferences({ aiComposerSideWidthMode: "wide" }).aiComposerSideWidthMode).toBe("auto");
  });
});

describe("Phase 08B CORE dock side", () => {
  it("docks Ask Glyph on the right for new profiles and keeps a stored side", () => {
    expect(validatePreferences({}).aiPanelDock).toBe("right");
    expect(validatePreferences({ aiPanelDock: "left" }).aiPanelDock).toBe("left");
    expect(validatePreferences({ aiPanelDock: "right" }).aiPanelDock).toBe("right");
  });
});

describe("Production Guard assignments", () => {
  it("validates stored assignments on load: invalid entries go, a repeated target keeps its strictest level", () => {
    const result = validatePreferences({ productionGuardAssignments: [
      { kind: "workspace", value: "/srv/app/", level: "trusted" },
      { kind: "workspace", value: "/srv/app", level: "protected" },
      { kind: "workspace", value: "relative/folder", level: "trusted" },
      { kind: "unknown-kind", value: "x", level: "trusted" },
      { kind: "kubernetes-context", value: "staging", level: "lenient" },
    ] });
    expect(result.productionGuardAssignments).toEqual([{ kind: "workspace", value: "/srv/app", level: "protected" }]);
    expect(validatePreferences({ productionGuardAssignments: "not a list" }).productionGuardAssignments).toEqual([]);
    expect(validatePreferences({}).productionGuardAssignments).toEqual([]);
  });
});
