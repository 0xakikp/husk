import { expect, it } from "vitest";
import { validatePreferences } from "../preferences";
import { STUDIO_KEYS, studioChanges, studioDefaults, studioPreview } from "./studioDraft";

const saved = validatePreferences({ theme: "dark", darkTheme: "graphite", accentColor: "#11c700", terminalFontSize: 14 });

it("returns saved preferences untouched for an empty draft", () => {
  expect(studioPreview(saved, {})).toBe(saved);
  expect(studioChanges(saved, {})).toEqual({});
});

it("validates the preview exactly like storage and reports only real changes", () => {
  const draft = { terminalFontSize: 99, terminalLetterSpacing: 2, darkTheme: "graphite" as const, terminalCursorColor: "#abc" };
  const preview = studioPreview(saved, draft);
  expect(preview.terminalFontSize).toBe(validatePreferences({ ...saved, terminalFontSize: 99 }).terminalFontSize);
  expect(preview.terminalCursorColor).toBe("#aabbcc");
  // An out-of-range size is rejected back to the saved 14px: not a change.
  expect(preview.terminalFontSize).toBe(14);
  expect(studioChanges(saved, draft)).toEqual({ terminalLetterSpacing: 2, terminalCursorColor: "#aabbcc" });
});

it("resets every Studio key to defaults but keeps the wallpaper file and folder", () => {
  const custom = validatePreferences({ ...saved, background: { ...saved.background, enabled: true, path: "/fixture/a.png", dir: "/fixture", opacity: 40 } });
  const draft = studioDefaults(custom);
  expect(Object.keys(draft).sort()).toEqual([...STUDIO_KEYS].sort());
  expect(draft.background).toMatchObject({ enabled: false, path: "/fixture/a.png", dir: "/fixture" });
  expect(draft.background!.opacity).toBe(validatePreferences({}).background.opacity);
});
