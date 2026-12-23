import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import cssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker";
import htmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";
import type { Prefs } from "../settings/preferences";

// Bundle Monaco's web workers locally (no CDN) so it works offline in Tauri.
self.MonacoEnvironment = {
  getWorker(_id, label) {
    switch (label) {
      case "json":
        return new jsonWorker();
      case "css":
      case "scss":
      case "less":
        return new cssWorker();
      case "html":
      case "handlebars":
      case "razor":
        return new htmlWorker();
      case "typescript":
      case "javascript":
        return new tsWorker();
      default:
        return new editorWorker();
    }
  },
};

// Monaco requires literal colours rather than CSS variables. Keep these small
// surface palettes aligned with App.css and appearanceThemes.css (tested).
const surfaces = {
  graphite: { name: "husk-graphite", background: "#101317", elevated: "#202730", foreground: "#e6eaf0", faint: "#7f8b99", border: "#262e37", scrollbar: "#343e49", selection: "#2a4560", cursor: "#a6cdeb" },
  carbon: { name: "glyph-carbon", background: "#101213", elevated: "#282c2d", foreground: "#e6e8e6", faint: "#8f9997", border: "#2a2e2f", scrollbar: "#393e3e", selection: "#304038", cursor: "#b4dbbe" },
  "pitch-black": { name: "husk-black", background: "#000000", elevated: "#0e1013", foreground: "#cdd2d8", faint: "#858d98", border: "#20242a", scrollbar: "#343b43", selection: "#1f2d3a", cursor: "#dfe3e8" },
  light: { name: "husk-light", background: "#fafbfc", elevated: "#ffffff", foreground: "#1b2530", faint: "#737f8c", border: "#dce2e8", scrollbar: "#c3ccd5", selection: "#cfe0d5", cursor: "#26523c" },
} as const;

function defineEditorTheme(appearance: keyof typeof surfaces, wallpaperOpacity = 0): string {
  const palette = surfaces[appearance];
  const opacity = Number.isFinite(wallpaperOpacity) ? wallpaperOpacity : 0;
  const alpha = Math.max(0, Math.min(255, Math.round((1 - opacity / 100) * 255)));
  const bg = `${palette.background}${alpha.toString(16).padStart(2, "0")}`;
  const dark = appearance !== "light";
  monaco.editor.defineTheme(palette.name, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": bg,
      "editor.foreground": palette.foreground,
      // Each appearance selects and draws its cursor in its own family:
      // Carbon green-grey, Graphite steel blue, AMOLED cool ink on black,
      // Light a green-tinted paper (matching the terminal selection).
      "editor.selectionBackground": palette.selection,
      "editor.inactiveSelectionBackground": `${palette.selection}99`,
      ...(dark ? { "editor.selectionForeground": "#ffffff" } : {}),
      "editorCursor.foreground": palette.cursor,
      "editorLineNumber.activeForeground": palette.foreground,
      // Monaco inherits a full-width rectangle around the current line. Keep
      // the cursor/selection and line-highlight preference, without that frame.
      "editor.lineHighlightBorder": "#00000000",
      "editorGutter.background": bg,
      "editorLineNumber.background": bg,
      "editorLineNumber.foreground": palette.faint,
      "minimap.background": bg,
      "editorStickyScroll.background": bg,
      "editorStickyScrollHover.background": palette.elevated,
      "breadcrumb.background": bg,
      "editorWidget.background": palette.elevated,
      "editorWidget.border": palette.border,
      "editorWidget.foreground": palette.foreground,
      "editorSuggestWidget.background": palette.elevated,
      "editorSuggestWidget.border": palette.border,
      "editorSuggestWidget.foreground": palette.foreground,
      "editorHoverWidget.background": palette.elevated,
      "editorHoverWidget.border": palette.border,
      "editorHoverWidget.foreground": palette.foreground,
      "menu.background": palette.elevated,
      "menu.foreground": palette.foreground,
      "menu.border": palette.border,
      "editorOverviewRuler.background": bg,
      "scrollbarSlider.background": `${palette.scrollbar}80`,
    },
  });
  return palette.name;
}

/** Wallpaper visibility affects only the dark canvas, never editor widgets. */
export function defineHuskTheme(wallpaperOpacity = 0, darkTheme: Prefs["darkTheme"] = "graphite"): string {
  const surface = darkTheme === "pitch-black" || darkTheme === "carbon" ? darkTheme : "graphite";
  return defineEditorTheme(surface, wallpaperOpacity);
}

/** All Monaco surfaces share one theme service, including Notes and diffs. */
export function huskEditorTheme(prefs: Pick<Prefs, "theme" | "darkTheme" | "editorWallpaperOpacity">): string {
  return prefs.theme === "light" ? "husk-light" : defineHuskTheme(prefs.editorWallpaperOpacity, prefs.darkTheme);
}

defineHuskTheme(0, "graphite");
defineHuskTheme(0, "pitch-black");
defineHuskTheme(0, "carbon");
defineEditorTheme("light");

export { monaco };
