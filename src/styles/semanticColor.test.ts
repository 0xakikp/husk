import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The semantic colour system in glyph.css: identity hues for icons, a neutral
// slate, and the rule that colour marks identity or state, never decoration.
const css = readFileSync(new URL("./glyph.css", import.meta.url), "utf8");
const HUES = ["glyph", "files", "scm", "connect", "flow", "notes"] as const;
const THEMES = ["carbon", "graphite", "pitch-black", "light"] as const;

function block(selector: string, containing?: string): string {
  const escaped = selector.replace(/[[\]()."=]/g, "\\$&");
  const blocks = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))].map((match) => match[1]);
  const found = containing ? blocks.find((body) => body.includes(containing)) : blocks[0];
  if (!found) throw new Error(`no ${selector} block${containing ? ` with ${containing}` : ""}`);
  return found;
}
const value = (body: string, name: string) => body.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim();

type Rgb = [number, number, number];
const hex = (text: string): Rgb => {
  const match = text.match(/^#([0-9a-f]{6})$/i);
  if (!match) throw new Error(`not a hex colour: ${text}`);
  return [0, 2, 4].map((i) => parseInt(match[1].slice(i, i + 2), 16)) as Rgb;
};
const channel = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: Rgb, b: Rgb) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

const themeBody = (theme: (typeof THEMES)[number]) => theme === "carbon" ? block("[data-glyph]") : block(`[data-glyph="${theme}"]`);
function material(theme: (typeof THEMES)[number], name: string): Rgb {
  return hex(value(themeBody(theme), name) ?? value(themeBody("carbon"), name)!);
}
/** Resolve a token the way the engine does for the forms glyph.css uses. */
function resolve(theme: (typeof THEMES)[number], token: string): Rgb {
  const semantic = theme === "light" ? block('[data-glyph="light"]', "--glyph-hue-files") : block("[data-glyph]", "--glyph-hue-files");
  const raw = value(semantic, token) ?? value(block("[data-glyph]", "--glyph-hue-files"), token)!;
  const mixed = raw.match(/^color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, var\(--(glyph-text|glyph-secondary)\)\)$/i);
  if (!mixed) return hex(raw);
  const [base, share, other] = [hex(mixed[1]), Number(mixed[2]) / 100, material(theme, mixed[3])];
  return base.map((v, i) => Math.round(v * share + other[i] * (1 - share))) as Rgb;
}

describe("semantic colour tokens", () => {
  it("defines every identity hue for the dark appearances and for Light, plus the neutral slate", () => {
    const dark = block("[data-glyph]", "--glyph-hue-files");
    const light = block('[data-glyph="light"]', "--glyph-hue-files");
    for (const hue of HUES) {
      expect(value(dark, `glyph-hue-${hue}`), hue).toMatch(/^color-mix\(in srgb, #[0-9a-f]{6} \d+%, var\(--glyph-text\)\)$/);
      expect(value(light, `glyph-hue-${hue}`), hue).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(value(dark, "glyph-icon-neutral")).toBeTruthy();
    expect(value(light, "glyph-icon-neutral")).toMatch(/^#[0-9a-f]{6}$/);
    // Folders are structure, not a feature: a soft silver on the dark appearances, a slate on Light.
    expect(value(dark, "glyph-icon-folder")).toMatch(/^color-mix\(in srgb, #[0-9a-f]{6} \d+%, var\(--glyph-secondary\)\)$/);
    expect(value(light, "glyph-icon-folder")).toMatch(/^#[0-9a-f]{6}$/);
  });

  it.each(THEMES)("keeps every identity hue and the slate at 4.5:1 or more on %s's canvas, surface and raised tones", (theme) => {
    for (const token of [...HUES.map((hue) => `glyph-hue-${hue}`), "glyph-icon-neutral", "glyph-icon-folder"]) {
      const colour = resolve(theme, token);
      for (const ground of ["glyph-canvas", "glyph-surface", "glyph-raised"]) {
        expect(contrast(colour, material(theme, ground)), `${theme} ${token} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("keeps the identity hues apart from each other in every appearance", () => {
    for (const theme of THEMES) {
      const colours = HUES.map((hue) => resolve(theme, `glyph-hue-${hue}`));
      for (let i = 0; i < colours.length; i++) for (let j = i + 1; j < colours.length; j++) {
        expect(Math.hypot(...colours[i].map((v, k) => v - colours[j][k])), `${theme} ${HUES[i]}/${HUES[j]}`).toBeGreaterThan(24);
      }
    }
  });

  it("turns every identity hue into the neutral slate in Monochrome, and leaves status colours alone", () => {
    const mono = block('html[data-glyph][data-icons="mono"]');
    for (const hue of HUES) expect(value(mono, `glyph-hue-${hue}`)).toBe("var(--glyph-icon-neutral)");
    expect(mono).not.toMatch(/--glyph-status-|--glyph-git-|--status-/);
  });

  it("names status colours separately from identity, through the existing state tokens", () => {
    const dark = block("[data-glyph]", "--glyph-hue-files");
    expect(value(dark, "glyph-status-success")).toBe("var(--status-success)");
    expect(value(dark, "glyph-status-warning")).toBe("var(--glyph-warn)");
    expect(value(dark, "glyph-status-danger")).toBe("var(--status-error)");
  });
});

describe("semantic colour usage", () => {
  const root = new URL("..", import.meta.url).pathname;
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(css|tsx?)$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path);
    }
  };
  walk(root);

  it("uses identity hues only for icon colour, fill or stroke: never a background, border, shadow or glow", () => {
    const offenders: string[] = [];
    for (const path of files) {
      if (path.endsWith("/styles/glyph.css")) continue;
      const text = readFileSync(path, "utf8");
      for (const match of text.matchAll(/(^|[;{\s])([a-z-]+)\s*:\s*[^;{}]*--glyph-hue-/g)) {
        if (!["color", "fill", "stroke"].includes(match[2]) && !match[2].startsWith("--")) offenders.push(`${path}: ${match[2]}`);
      }
      for (const match of text.matchAll(/\b(bg|border|shadow|ring|outline|from|via|to|decoration)-\[[^\]]*--glyph-hue-/g)) offenders.push(`${path}: ${match[1]}-[…]`);
      for (const match of text.matchAll(/\b(background\w*|border\w*|boxShadow|outline\w*|filter)\s*:\s*[^,}\n]*--glyph-hue-/g)) offenders.push(`${path}: ${match[1]}`);
    }
    expect(offenders).toEqual([]);
  });

  it("draws folder glyphs in the neutral folder silver, never the Files hue", () => {
    // Every innermost rule whose selector names a folder (the tree, the Working
    // Set, SFTP, Home, pickers) must not colour it with --glyph-hue-files; the
    // hue stays on the Files destination (rail, panel header, tabs, capsule).
    const offenders: string[] = [];
    for (const path of files.filter((file) => file.endsWith(".css"))) {
      const text = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const match of text.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        if (/folder/i.test(match[1]) && /--glyph-hue-files/.test(match[2])) offenders.push(`${path}: ${match[1].trim().slice(0, 80)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("leaves terminal colours, syntax highlighting and editor themes out of the system", () => {
    const touched = files.filter((path) => /terminalTheme|syntax|monaco|Terminal\.tsx$/i.test(path))
      .filter((path) => readFileSync(path, "utf8").includes("--glyph-hue-"));
    expect(touched).toEqual([]);
  });
});
