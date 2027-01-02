// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./nativeConfig", () => ({ persistNativeConfigSection: vi.fn(), subscribeNativeConfigDocument: () => () => {} }));
import { getPrefs, hydratePrefsFromNative, setPrefs } from "./preferences";
import { allPresets, applyAppearancePreset, hydrateAppearancePresetsFromNative, APPEARANCE_PRESETS_STORAGE_KEY, getCustomPresets, saveCurrentAsPreset, type AppearancePreset } from "./appearancePresets";

const original = getPrefs();
const legacyPanel = {
  frostedGlass: true, panelGaps: 11, panelGapStyle: "dots" as const,
  panelShadows: true, activePanelGlow: true, neonBorderGlow: true,
};
beforeEach(() => {
  localStorage.clear();
  hydratePrefsFromNative({
    ...original, ...legacyPanel, accentColor: "#b455cc", fontFamily: "fira", theme: "light",
    background: { enabled: true, path: "/fixture/personal.png", dir: "/fixture/wallpapers", opacity: 61, blur: 1, fit: "contain" },
  }, original.aiAgents);
});
afterEach(() => hydratePrefsFromNative(original, original.aiAgents));

it("describes supported looks without offering retired panel treatments", () => {
  const presets = allPresets();
  expect(presets.find(preset => preset.id === "husk")?.name).toBe("Precision");
  for (const preset of presets) {
    expect(preset.description).not.toMatch(/frosted panels|glow|gaps/);
    for (const key of Object.keys(legacyPanel)) expect(preset.prefs).not.toHaveProperty(key);
  }
});

it("keeps the selected image, folder, font and accent when applying Kath", () => {
  const preset = allPresets().find(item => item.id === "kath")!;
  applyAppearancePreset(preset);
  expect(getPrefs()).toMatchObject({
    ...legacyPanel, accentColor: "#b455cc", fontFamily: "fira", theme: "light",
    background: { ...preset.background, path: "/fixture/personal.png", dir: "/fixture/wallpapers", fit: "contain" },
  });
});

it("makes Precision a complete opt-in look while retaining personal wallpaper paths", () => {
  setPrefs({ darkTheme: "pitch-black", terminalTheme: "ocean" });
  applyAppearancePreset(allPresets().find(item => item.id === "husk")!);
  expect(getPrefs()).toMatchObject({
    ...legacyPanel, theme: "dark", darkTheme: "carbon", accentColor: "#95c4a5", fontFamily: "system",
    terminalFontSize: 13, terminalLineHeight: 1.6, terminalTheme: "ocean", terminalCursorStyle: "block", terminalBoldFont: false,
    aiMiniOpacity: 100, aiMiniBgDim: 0, aiMiniBgBlur: 0, aiComposerBgStyle: "default",
    background: { enabled: false, path: "/fixture/personal.png", dir: "/fixture/wallpapers", fit: "contain" },
  });
});

it("applies Pitch Black without replacing accents, fonts, terminal palettes or saved image files", () => {
  setPrefs({ terminalTheme: "ocean", terminalFontSize: 16, terminalLineHeight: 1.25, aiMiniOpacity: 35, aiMiniBgBlur: 8, aiMiniBgDim: 20, aiComposerBgStyle: "solid", aiComposerBgColor: "#223344" });
  const background = getPrefs().background;
  applyAppearancePreset(allPresets().find(item => item.id === "pitch-black")!);
  expect(getPrefs()).toMatchObject({
    ...legacyPanel, theme: "dark", darkTheme: "pitch-black", accentColor: "#b455cc", fontFamily: "fira",
    terminalTheme: "ocean", terminalFontSize: 16, terminalLineHeight: 1.25,
    editorWallpaperOpacity: 0, aiMiniOpacity: 100, aiMiniBgBlur: 0, aiMiniBgDim: 0,
    aiComposerBgStyle: "default", aiComposerBgColor: "#223344",
    background: { ...background, enabled: false },
  });
});

it("round-trips the remembered Pitch Black surface in custom presets, including while in light mode", () => {
  setPrefs({ darkTheme: "pitch-black" });
  const saved = saveCurrentAsPreset("Night setup")!;
  expect(saved.prefs).toMatchObject({ theme: "light", darkTheme: "pitch-black" });
  setPrefs({ theme: "dark", darkTheme: "carbon" });
  applyAppearancePreset(getCustomPresets().find(item => item.id === saved.id)!);
  expect(getPrefs()).toMatchObject({ theme: "light", darkTheme: "pitch-black" });
  setPrefs({ theme: "dark" });
  expect(getPrefs().darkTheme).toBe("pitch-black");
});

it("applies supported saved custom settings without overwriting legacy panel choices", () => {
  const preset: AppearancePreset = {
    id: "custom:old-look", name: "Old look", description: "Saved before Precision", custom: true,
    prefs: { panelGaps: 4, panelGapStyle: "grid", frostedGlass: false, panelShadows: false, activePanelGlow: false, neonBorderGlow: false, aiMiniBgBlur: 5, accentColor: "#4455aa", theme: "dark" },
    background: { enabled: true, opacity: 25, blur: 2 },
  };
  localStorage.setItem(APPEARANCE_PRESETS_STORAGE_KEY, JSON.stringify([preset]));
  applyAppearancePreset(getCustomPresets()[0]);
  expect(getPrefs()).toMatchObject({ ...legacyPanel, accentColor: "#4455aa", theme: "dark", aiMiniBgBlur: 5 });
  expect(getCustomPresets()).toEqual([preset]);
});

it("preserves device-specific wallpaper paths even in older manually edited presets", () => {
  applyAppearancePreset({
    id: "custom:path", name: "Old", description: "", prefs: {},
    background: { path: "/other-machine/picture.png", dir: "/other-machine/wallpapers", enabled: false },
  } as unknown as AppearancePreset);
  expect(getPrefs().background).toMatchObject({ path: "/fixture/personal.png", dir: "/fixture/wallpapers", enabled: false });
});

it("captures current supported settings but not legacy panel effects or local image paths", () => {
  const preset = saveCurrentAsPreset("Personal");
  expect(preset?.prefs).toMatchObject({ accentColor: "#b455cc", theme: "light", aiMiniBgBlur: original.aiMiniBgBlur });
  for (const key of Object.keys(legacyPanel)) expect(preset?.prefs).not.toHaveProperty(key);
  expect(preset?.background).toEqual({ enabled: true, opacity: 61, blur: 1 });
  expect(preset?.background).not.toHaveProperty("path");
  expect(preset?.background).not.toHaveProperty("dir");
  expect(getCustomPresets()).toEqual([preset]);
});

it("reads legacy local and native presets without filling omitted appearance keys", () => {
  const old = { id: "custom:legacy", name: "Legacy", prefs: { darkTheme: "graphite", aiMiniOpacity: 61 } };
  const sparse = { id: "custom:sparse", name: "Font only", prefs: { terminalFontSize: 17 } };
  const expected = [{ ...old, prefs: { ...old.prefs, darkTheme: "carbon" } }, sparse];
  localStorage.setItem(APPEARANCE_PRESETS_STORAGE_KEY, JSON.stringify([old, sparse]));
  expect(getCustomPresets()).toEqual(expected);
  hydrateAppearancePresetsFromNative({ items: [old, sparse] });
  expect(JSON.parse(localStorage.getItem(APPEARANCE_PRESETS_STORAGE_KEY)!)).toEqual(expected);
});
