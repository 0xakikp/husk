import { validatePreferences, type Prefs } from "../preferences";

/** Every preference the Appearance Studio edits. Anything else (Ask Glyph,
 * presets, custom CSS, wallpaper folder) keeps its own immediate controls. */
export const STUDIO_KEYS = [
  "theme", "darkTheme", "accentColor", "terminalTheme",
  "interfaceFont", "interfaceDensity", "interfaceIcons", "animationsEnabled",
  "fontFamily", "terminalFontSize", "terminalLineHeight", "terminalLetterSpacing", "terminalBoldFont",
  "terminalPaddingMode", "terminalPadding",
  "terminalCursorStyle", "cursorBlink", "terminalCursorColor",
  "background", "editorWallpaperOpacity",
] as const satisfies readonly (keyof Prefs)[];
export type StudioKey = typeof STUDIO_KEYS[number];
export type StudioDraft = Partial<Pick<Prefs, StudioKey>>;

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Saved preferences with the draft on top, validated exactly as storage
 * would validate them, so the preview never shows a value Apply would reject. */
export function studioPreview(saved: Prefs, draft: StudioDraft): Prefs {
  if (!Object.keys(draft).length) return saved;
  return validatePreferences({ ...saved, ...draft });
}

/** Only the keys whose validated value differs from what is saved. Apply
 * writes this once; an empty object means there is nothing to apply. */
export function studioChanges(saved: Prefs, draft: StudioDraft): StudioDraft {
  const preview = studioPreview(saved, draft);
  const changes: StudioDraft = {};
  for (const key of STUDIO_KEYS) {
    if (key in draft && !same(preview[key], saved[key])) (changes as Record<string, unknown>)[key] = preview[key];
  }
  return changes;
}

/** A draft that returns every Studio setting to its default. Wallpaper image
 * paths are kept so a reset never forgets a chosen file; only its effects and
 * enabled state return to defaults. */
export function studioDefaults(saved: Prefs): StudioDraft {
  const defaults = validatePreferences({});
  const draft: StudioDraft = {};
  for (const key of STUDIO_KEYS) (draft as Record<string, unknown>)[key] = defaults[key];
  draft.background = { ...defaults.background, path: saved.background.path, dir: saved.background.dir };
  return draft;
}
