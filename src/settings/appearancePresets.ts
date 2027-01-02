import { getPrefs, setPrefs, type Prefs } from "./preferences";
import { persistNativeConfigSection } from "./nativeConfig";

/** Appearance keys accepted in saved presets, including legacy compatibility
 * values. Only APPEARANCE_KEYS below are applied by the Precision workspace. */
type AppearancePrefs = Pick<
  Prefs,
  | "theme"
  | "darkTheme"
  | "accentColor"
  | "fontFamily"
  | "terminalFontSize"
  | "terminalLineHeight"
  | "terminalTheme"
  | "terminalCursorStyle"
  | "terminalBoldFont"
  | "animationsEnabled"
  | "frostedGlass"
  | "neonBorderGlow"
  | "panelGaps"
  | "panelGapStyle"
  | "panelShadows"
  | "activePanelGlow"
  | "editorWallpaperOpacity"
  | "aiMiniOpacity"
  | "aiFontSizeMode"
  | "aiMiniFontSize"
  | "aiMiniBgBlur"
  | "aiMiniBgDim"
  | "aiComposerBgStyle"
  | "aiComposerBgColor"
>;

export type AppearancePreset = {
  id: string;
  name: string;
  description: string;
  prefs: Partial<AppearancePrefs>;
  /** Wallpaper knobs, never device-specific image/folder paths. */
  background?: Partial<Omit<Prefs["background"], "path" | "dir">>;
  custom?: boolean;
};

const BUILTIN: AppearancePreset[] = [
  {
    id: "husk",
    name: "Precision",
    description: "Carbon surfaces, sage accents, system mono, spacious terminal rows",
    prefs: {
      theme: "dark",
      darkTheme: "carbon",
      accentColor: "#95c4a5",
      fontFamily: "system",
      terminalFontSize: 13,
      terminalLineHeight: 1.6,
      terminalCursorStyle: "block",
      terminalBoldFont: false,
      animationsEnabled: true,
      editorWallpaperOpacity: 0,
      aiMiniOpacity: 100,
      aiMiniBgBlur: 0,
      aiMiniBgDim: 0,
      aiComposerBgStyle: "default",
    },
    background: { enabled: false, opacity: 100, blur: 0 },
  },
  {
    id: "carbon",
    name: "Carbon",
    description: "Glyph's carbon surfaces and Geist interface — keeps your accent, fonts and terminal colours",
    prefs: {
      theme: "dark",
      darkTheme: "carbon",
      editorWallpaperOpacity: 0,
      aiMiniOpacity: 100,
      aiMiniBgBlur: 0,
      aiMiniBgDim: 0,
      aiComposerBgStyle: "default",
    },
    background: { enabled: false },
  },
  {
    id: "pitch-black",
    name: "Pitch Black",
    description: "black surfaces and coloured file icons — keeps your accent, fonts and terminal colours",
    prefs: {
      theme: "dark",
      darkTheme: "pitch-black",
      editorWallpaperOpacity: 0,
      aiMiniOpacity: 100,
      aiMiniBgBlur: 0,
      aiMiniBgDim: 0,
      aiComposerBgStyle: "default",
    },
    background: { enabled: false },
  },
  {
    id: "kath",
    name: "Kath",
    description: "atmospheric wallpaper with a softly blurred AI composer",
    prefs: {
      animationsEnabled: true,
      editorWallpaperOpacity: 18,
      aiMiniOpacity: 38,
      aiMiniBgBlur: 12,
      aiMiniBgDim: 62,
      aiComposerBgStyle: "default",
    },
    background: { enabled: true, opacity: 27, blur: 2 },
  },
];

/**
 * Apply a preset.
 *
 * setPrefs is a SHALLOW merge, so assigning `background` wholesale would discard
 * the sibling keys in it — including `path`, the user's chosen wallpaper image. A
 * preset ships settings, not an image, so the current background is spread first
 * and only the knobs the preset names are overwritten.
 */
export function applyAppearancePreset(preset: AppearancePreset): void {
  // Older custom presets may include retired panel effects. Leave those saved
  // values intact, but only apply settings still supported by this workspace.
  const patch: Partial<Prefs> = {};
  const prefs = preset.prefs ?? {};
  for (const key of APPEARANCE_KEYS) {
    if (key === "terminalTheme" && (prefs.theme !== "dark" || prefs.darkTheme !== "pitch-black")) continue;
    if (Object.prototype.hasOwnProperty.call(prefs, key)) {
      (patch as Record<string, unknown>)[key] = prefs[key];
    }
  }
  if (preset.background) {
    const background = getPrefs().background;
    patch.background = { ...background, ...preset.background, path: background.path, dir: background.dir };
  }
  setPrefs(patch);
}

/* ── Custom presets ────────────────────────────────────────────────────────
   Kept in their own localStorage key rather than inside Prefs, so capturing a
   preset never becomes part of the value a preset can set. */

export const APPEARANCE_PRESETS_STORAGE_KEY = "husk.appearance.presets";

const APPEARANCE_KEYS: (keyof AppearancePrefs)[] = [
  "theme",
  "darkTheme",
  "accentColor",
  "fontFamily",
  "terminalFontSize",
  "terminalLineHeight",
  "terminalTheme",
  "terminalCursorStyle",
  "terminalBoldFont",
  "animationsEnabled",
  "editorWallpaperOpacity",
  "aiMiniOpacity",
  "aiFontSizeMode",
  "aiMiniFontSize",
  "aiMiniBgBlur",
  "aiMiniBgDim",
  "aiComposerBgStyle",
  "aiComposerBgColor",
];

function migratePreset(preset: AppearancePreset): AppearancePreset {
  // Presets are partial. Preserve every other saved key, including omitted ones.
  const savedTheme: unknown = preset?.prefs?.darkTheme;
  if (savedTheme === "graphite") {
    return { ...preset, prefs: { ...preset.prefs, darkTheme: "carbon" } };
  }
  return preset;
}

export function getCustomPresets(): AppearancePreset[] {
  try {
    const raw = localStorage.getItem(APPEARANCE_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AppearancePreset[]).map(migratePreset) : [];
  } catch {
    return [];
  }
}

function writeCustomPresets(list: AppearancePreset[]): void {
  try {
    localStorage.setItem(APPEARANCE_PRESETS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // storage unavailable — nothing useful to do
  }
  persistNativeConfigSection("appearance_presets", { items: list });
}

export function hydrateAppearancePresetsFromNative(value: unknown): void {
  const items = value && typeof value === "object" && Array.isArray((value as { items?: unknown }).items)
    ? (value as { items: AppearancePreset[] }).items
    : [];
  try {
    localStorage.setItem(APPEARANCE_PRESETS_STORAGE_KEY, JSON.stringify(items.map(migratePreset)));
  } catch {
    // The native config remains the durable source.
  }
}

/** Snapshot the current appearance under a name. Overwrites a same-named preset. */
export function saveCurrentAsPreset(name: string): AppearancePreset | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const p = getPrefs();
  const prefs: Partial<AppearancePrefs> = {};
  for (const k of APPEARANCE_KEYS) {
    (prefs as Record<string, unknown>)[k] = p[k];
  }
  const preset: AppearancePreset = {
    id: `custom:${trimmed.toLowerCase().replace(/\s+/g, "-")}`,
    name: trimmed,
    description: "your saved appearance",
    prefs,
    // Wallpaper knobs travel, the image path does not: it is specific to this
    // machine, and applyAppearancePreset preserves whatever path is set.
    background: {
      enabled: p.background.enabled,
      opacity: p.background.opacity,
      blur: p.background.blur,
    },
    custom: true,
  };
  const next = [...getCustomPresets().filter((x) => x.id !== preset.id), preset];
  writeCustomPresets(next);
  return preset;
}

export function deleteCustomPreset(id: string): void {
  writeCustomPresets(getCustomPresets().filter((p) => p.id !== id));
}

export function allPresets(): AppearancePreset[] {
  return [...BUILTIN, ...getCustomPresets()];
}
