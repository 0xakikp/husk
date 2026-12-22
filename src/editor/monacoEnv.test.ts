import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const theme = vi.hoisted(() => ({ define: vi.fn() }));
vi.mock("monaco-editor", () => ({ editor: { defineTheme: theme.define } }));
vi.mock("monaco-editor/esm/vs/editor/editor.worker?worker", () => ({ default: class {} }));
vi.mock("monaco-editor/esm/vs/language/json/json.worker?worker", () => ({ default: class {} }));
vi.mock("monaco-editor/esm/vs/language/css/css.worker?worker", () => ({ default: class {} }));
vi.mock("monaco-editor/esm/vs/language/html/html.worker?worker", () => ({ default: class {} }));
vi.mock("monaco-editor/esm/vs/language/typescript/ts.worker?worker", () => ({ default: class {} }));

beforeEach(() => {
  vi.resetModules();
  theme.define.mockClear();
  vi.stubGlobal("self", {});
});
afterEach(() => { vi.unstubAllGlobals(); });

it("removes the current-line rectangle in all appearances without changing cursor or selection styles", async () => {
  await import("./monacoEnv");
  for (const [name, base] of [["husk-graphite", "vs-dark"], ["husk-black", "vs-dark"], ["husk-light", "vs"]]) {
    const entry = theme.define.mock.calls.find(([key]) => key === name)?.[1];
    expect(entry).toMatchObject({ base, inherit: true, colors: { "editor.lineHighlightBorder": "#00000000" } });
    expect(entry.colors).not.toHaveProperty("editorCursor.foreground");
    expect(entry.colors).not.toHaveProperty("editorLineNumber.activeForeground");
  }
  const dark = theme.define.mock.calls.find(([key]) => key === "husk-black")![1];
  expect(dark.colors["editor.selectionBackground"]).toBe("#264f7880");
});

it("uses the selected dark canvas for wallpaper opacity without tinting floating widgets", async () => {
  const { defineHuskTheme } = await import("./monacoEnv");
  defineHuskTheme(50);
  expect(theme.define).toHaveBeenLastCalledWith("husk-graphite", expect.objectContaining({
    colors: expect.objectContaining({ "editor.background": "#10131780", "editor.lineHighlightBorder": "#00000000", "editorWidget.background": "#202730" }),
  }));
  defineHuskTheme(50, "pitch-black");
  expect(theme.define).toHaveBeenLastCalledWith("husk-black", expect.objectContaining({
    colors: expect.objectContaining({ "editor.background": "#00000080", "editorWidget.background": "#0e1013" }),
  }));
});

it("matches the app surfaces in Graphite, Pitch Black, and Light instead of forcing every dark editor black", async () => {
  await import("./monacoEnv");
  const appCss = readFileSync(new URL("../App.css", import.meta.url), "utf8");
  const pitchCss = readFileSync(new URL("../styles/appearanceThemes.css", import.meta.url), "utf8");
  const sources = {
    "husk-graphite": appCss.split(':root[data-theme="light"]')[0],
    "husk-light": appCss.split(':root[data-theme="light"]')[1].split("}")[0],
    "husk-black": pitchCss.split("}")[0],
  };
  for (const [name, css] of Object.entries(sources)) {
    const colors = theme.define.mock.calls.find(([key]) => key === name)![1].colors;
    const background = colors["editor.background"].slice(0, 7);
    expect(css).toContain(`--bg: ${background};`);
    expect(css).toContain(`--bg-elev: ${colors["editorWidget.background"]};`);
    expect(css).toContain(`--text: ${colors["editor.foreground"]};`);
    expect(css).toContain(`--text-faint: ${colors["editorLineNumber.foreground"]};`);
    expect(css).toContain(`--border: ${colors["editorWidget.border"]};`);
    for (const key of ["editorGutter.background", "editorLineNumber.background", "minimap.background", "editorStickyScroll.background", "editorOverviewRuler.background"]) {
      expect(colors[key]).toBe(`${background}ff`);
    }
    expect(colors["menu.background"]).toBe(colors["editorWidget.background"]);
  }
});

it("matches the Carbon surfaces resolved from the Glyph primitives", async () => {
  await import("./monacoEnv");
  const { resolveCarbon } = await import("../styles/carbonTokens.fixture");
  const colors = theme.define.mock.calls.find(([key]) => key === "glyph-carbon")![1].colors;
  expect(colors["editor.background"]).toBe(`${resolveCarbon("--bg")}ff`);
  expect(colors["editorWidget.background"]).toBe(resolveCarbon("--bg-elev"));
  expect(colors["editor.foreground"]).toBe(resolveCarbon("--text"));
  expect(colors["editorLineNumber.foreground"]).toBe(resolveCarbon("--text-faint"));
  expect(colors["editorWidget.border"]).toBe(resolveCarbon("--border"));
  expect(colors["scrollbarSlider.background"]).toBe(`${resolveCarbon("--border-2")}80`);
});

it("selects the appearance from preferences, including theme changes and older missing dark-theme settings", async () => {
  const { huskEditorTheme } = await import("./monacoEnv");
  expect(huskEditorTheme({ theme: "dark", darkTheme: "graphite", editorWallpaperOpacity: 0 })).toBe("husk-graphite");
  expect(huskEditorTheme({ theme: "dark", darkTheme: "pitch-black", editorWallpaperOpacity: 0 })).toBe("husk-black");
  expect(huskEditorTheme({ theme: "dark", darkTheme: "carbon", editorWallpaperOpacity: 0 })).toBe("glyph-carbon");
  expect(huskEditorTheme({ theme: "light", darkTheme: "carbon", editorWallpaperOpacity: 0 })).toBe("husk-light");
  expect(huskEditorTheme({ theme: "light", darkTheme: "pitch-black", editorWallpaperOpacity: 50 })).toBe("husk-light");
  expect(huskEditorTheme({ theme: "dark", darkTheme: undefined, editorWallpaperOpacity: 0 } as unknown as Parameters<typeof huskEditorTheme>[0])).toBe("husk-graphite");
});

it("keeps opacity inputs finite and bounded", async () => {
  const { defineHuskTheme } = await import("./monacoEnv");
  for (const [value, expected] of [[-20, "ff"], [120, "00"], [NaN, "ff"], [Infinity, "ff"]] as const) {
    defineHuskTheme(value);
    expect(theme.define.mock.lastCall?.[1].colors["editor.background"]).toBe(`#101317${expected}`);
  }
});
