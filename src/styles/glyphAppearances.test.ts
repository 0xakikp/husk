// Theme identity parity: Carbon, Graphite, AMOLED (Pitch Black) and Light each
// resolve the full Glyph material set used by the CORE shell and Ask Glyph,
// with readable text for every pairing those surfaces actually render.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const glyph = strip(readFileSync(new URL("./glyph.css", import.meta.url), "utf8"));
const app = strip(readFileSync(new URL("../App.css", import.meta.url), "utf8"));
const carbon = strip(readFileSync(new URL("./carbonTheme.css", import.meta.url), "utf8"));

const read = (block: string) => Object.fromEntries(Array.from(block.matchAll(/(--[\w-]+):\s*([^;]+);/g), m => [m[1], m[2].trim()]));
function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`missing ${selector}`);
  return read(css.slice(start, css.indexOf("}", start)));
}

const APPEARANCES = ["carbon", "graphite", "pitch-black", "light"] as const;
type Appearance = (typeof APPEARANCES)[number];
const base = block(glyph, "[data-glyph]");
const chromeAccent = (appearance: Appearance) =>
  appearance === "carbon" ? block(carbon, ':root[data-theme="dark"][data-dark-theme="carbon"]')["--chrome-accent"]
  : appearance === "light" ? block(app, ':root[data-theme="light"]')["--chrome-accent"]
  : block(app, ":root")["--chrome-accent"];

function tokens(appearance: Appearance, accent: string): Record<string, string> {
  const own = appearance === "carbon" ? {} : block(glyph, `[data-glyph="${appearance}"]`);
  return { ...base, ...own, "--accent": accent, "--chrome-accent": chromeAccent(appearance) };
}

const hex = (value: string) => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => "#" + rgb.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
function resolve(value: string, set: Record<string, string>): string {
  value = value.trim();
  const reference = value.match(/^var\((--[\w-]+)\)$/);
  if (reference) {
    if (!(reference[1] in set)) throw new Error(`missing ${reference[1]}`);
    return resolve(set[reference[1]], set);
  }
  const mix = value.match(/^color-mix\(in srgb, (.+?) (\d+)%, (.+)\)$/);
  if (mix) {
    const a = hex(resolve(mix[1], set));
    const b = hex(resolve(mix[3], set));
    const p = Number(mix[2]) / 100;
    return toHex(a.map((v, i) => v * p + b[i] * (1 - p)));
  }
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`unresolvable ${value}`);
  return value.toLowerCase();
}
function luminance(value: string): number {
  const [r, g, b] = hex(value).map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const MATERIALS = ["--glyph-canvas", "--glyph-surface", "--glyph-raised", "--glyph-text", "--glyph-secondary", "--glyph-accent", "--glyph-ink", "--glyph-line"];
const SEMANTIC = Object.keys(base).filter(name => name.startsWith("--glyph-") && !MATERIALS.includes(name) && !/ui|literal|row|pad|header|footer|tab|node|press|change|panel$|arrival|ease|capsule-(size|inset)/.test(name.slice(8)));
// Text the CORE surfaces actually render, and the surface beneath it.
const TEXT_PAIRS: Array<[string, string]> = [
  ["--glyph-text", "--glyph-canvas"], ["--glyph-text", "--glyph-surface"], ["--glyph-text", "--glyph-raised"],
  ["--glyph-text", "--glyph-ask-panel"], ["--glyph-text", "--glyph-field"], ["--glyph-text", "--glyph-ask-code"],
  ["--glyph-secondary", "--glyph-surface"], ["--glyph-secondary", "--glyph-raised"], ["--glyph-secondary", "--glyph-ask-panel"], ["--glyph-secondary", "--glyph-field"],
  ["--glyph-placeholder", "--glyph-field"], ["--glyph-placeholder", "--glyph-raised"],
  ["--glyph-island-selected-ink", "--glyph-island-selected"],
  ["--glyph-secondary", "--glyph-island-panel"], ["--glyph-secondary", "--glyph-island-nav"],
  ["--glyph-chip-text", "--glyph-chip"],
  ["--glyph-text", "--glyph-capsule"], ["--glyph-secondary", "--glyph-capsule"],
  ["--glyph-accent", "--glyph-ask-panel"], ["--glyph-accent", "--glyph-selection"],
  ["--glyph-ink", "--glyph-accent"], ["--glyph-ink", "--glyph-accent-hover"],
  ["--glyph-warn", "--glyph-ask-panel"], ["--glyph-warn", "--glyph-warn-surface"],
];
// The default accent plus extremes a person might choose.
const ACCENTS = ["#11c700", "#ffffff", "#000000", "#ff3b30", "#3b82f6", "#f5c518"];

describe("Glyph appearance identity", () => {
  it("gives every appearance the complete material and semantic token set", () => {
    expect(SEMANTIC.length).toBeGreaterThanOrEqual(14);
    for (const appearance of APPEARANCES) {
      const set = tokens(appearance, ACCENTS[0]);
      for (const name of [...MATERIALS, ...SEMANTIC]) expect(set[name], `${appearance} ${name}`).toBeDefined();
      if (appearance !== "carbon") {
        const own = block(glyph, `[data-glyph="${appearance}"]`);
        for (const name of MATERIALS) expect(own[name], `${appearance} overrides ${name}`).toBeDefined();
      }
    }
  });

  it.each(APPEARANCES)("keeps %s text at WCAG AA for every rendered pairing and accent", appearance => {
    for (const accent of ACCENTS) {
      const set = tokens(appearance, accent);
      for (const [fg, bg] of TEXT_PAIRS) {
        if (set[fg] === "none" || set[bg] === "none") continue;
        expect(contrast(resolve(set[fg], set), resolve(set[bg], set)), `${appearance} ${accent}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("keeps AMOLED truly black while lifting controls, and Light a paper appearance rather than an inversion", () => {
    const amoled = tokens("pitch-black", ACCENTS[0]);
    for (const name of ["--glyph-canvas", "--glyph-surface", "--glyph-ask-panel"]) expect(resolve(amoled[name], amoled)).toBe("#000000");
    for (const name of ["--glyph-raised", "--glyph-field", "--glyph-chip"]) expect(luminance(resolve(amoled[name], amoled))).toBeGreaterThan(0);
    expect(amoled["--glyph-field-edge"]).toMatch(/^inset 0 0 0 1px #/);
    expect(amoled["--glyph-panel-edge"]).toMatch(/^0 0 0 1px #/);

    const light = tokens("light", ACCENTS[0]);
    const carbonSet = tokens("carbon", ACCENTS[0]);
    expect(luminance(resolve(light["--glyph-canvas"], light))).toBeGreaterThan(0.9);
    expect(resolve(light["--glyph-ask-panel"], light)).toBe("#ffffff");
    // Not an inversion: the reading surface is the lightest tone, not the canvas's mirror.
    const inverted = toHex(hex(resolve(carbonSet["--glyph-ask-panel"], carbonSet)).map(v => 255 - v));
    expect(resolve(light["--glyph-ask-panel"], light)).not.toBe(inverted);
    // White ink on a deep accent, where dark appearances use dark ink on a pale accent.
    expect(luminance(resolve(light["--glyph-ink"], light))).toBe(1);
    expect(luminance(resolve(carbonSet["--glyph-ink"], carbonSet))).toBeLessThan(0.05);
  });

  it("lifts the Focus Capsule off the canvas in every appearance, in the header's height", () => {
    for (const appearance of APPEARANCES) {
      const set = tokens(appearance, ACCENTS[0]);
      // Opaque: resolve() reads only solid colours, so a translucent fill throws.
      const fill = resolve(set["--glyph-capsule"], set);
      // A shadow barely shows on a dark canvas, so there the tone carries the lift.
      if (appearance !== "light") expect(contrast(fill, resolve(set["--glyph-canvas"], set)), appearance).toBeGreaterThanOrEqual(1.3);
      // A contact shadow, and an ambient one with a wide, soft blur.
      const layers = set["--glyph-capsule-lift"].split(/,(?![^(]*\))/);
      expect(layers, appearance).toHaveLength(2);
      expect(Number(/^\s*0 \d+px (\d+)px/.exec(layers[1])?.[1]), appearance).toBeGreaterThanOrEqual(24);
    }
    const compact = block(glyph, '[data-glyph][data-density="compact"]');
    for (const set of [base, { ...base, ...compact }]) {
      const px = (name: string) => Number(/^(\d+)px$/.exec(set[name])?.[1]);
      expect(px("--glyph-capsule-size") + 2 * px("--glyph-capsule-inset")).toBe(px("--glyph-header"));
      expect(px("--glyph-capsule-size")).toBeGreaterThanOrEqual(30);
    }
  });

  it("stands a docked panel's identity capsule off every panel surface it sits on, without the lift", () => {
    // The legacy surface tokens each appearance sets (App.css :root and Light,
    // Carbon's and Pitch Black's theme blocks), under the Glyph materials.
    const themes = strip(readFileSync(new URL("./appearanceThemes.css", import.meta.url), "utf8"));
    const precision = strip(readFileSync(new URL("../shell/Precision.css", import.meta.url), "utf8"));
    const legacy: Record<Appearance, Record<string, string>> = {
      carbon: { ...block(app, ":root"), ...block(carbon, ':root[data-theme="dark"][data-dark-theme="carbon"]') },
      graphite: block(app, ":root"),
      "pitch-black": { ...block(app, ":root"), ...block(themes, ':root[data-theme="dark"][data-dark-theme="pitch-black"]') },
      light: { ...block(app, ":root"), ...block(app, ':root[data-theme="light"]') },
    };
    // The surface under each docked header, read from the panel's own rule.
    const ground = (path: string, pattern: RegExp) => {
      const text = strip(readFileSync(new URL(path, import.meta.url), "utf8"));
      const token = pattern.exec(text)?.[1];
      expect(token, `${path} ${pattern}`).toBeDefined();
      return token!;
    };
    const surfaces = {
      sidebar: ground("../shell/SidebarHost.css", /\n\.precision-sidebar-panel \{[^}]*background: var\((--glyph-island-panel)\b/),
      "contextual panel": ground("../outline/SessionOutline.css", /\n\.session-outline \{[^}]*background: var\((--glyph-island-panel)\b/),
      "bottom dock": ground("../shell/WorkspaceDock.css", /(?:^|\n)\.workspace-dock \{[^}]*background: var\((--glyph-island-panel)\)/),
      "Ask dock": ground("../terminal/GlyphAskCarbon.css", /:root\[data-glyph\] \.composer-panel \{[^}]*background: var\((--glyph-ask-panel)\)/),
      "Ask tab": ground("../terminal/GlyphAskCarbon.css", /:root\[data-glyph\] \.composer-full \{[^}]*background: var\((--glyph-canvas)\)/),
    };
    const shell = block(precision, ".precision-workspace");
    expect(shell["--shell-capsule"]).toBe("var(--glyph-capsule)");
    const paper = block(precision, ':root[data-glyph="light"] .precision-workspace');
    for (const appearance of APPEARANCES) {
      const set = { ...legacy[appearance], ...tokens(appearance, ACCENTS[0]), ...shell, ...(appearance === "light" ? paper : {}) };
      const capsule = resolve(set["--shell-capsule"], set);
      for (const [panel, token] of Object.entries(surfaces)) {
        expect(contrast(capsule, resolve(set[token], set)), `${appearance}: the capsule on the ${panel} (${token})`).toBeGreaterThanOrEqual(1.15);
      }
      // Its title in full ink, as everywhere.
      expect(contrast(resolve(set["--glyph-text"], set), capsule), appearance).toBeGreaterThanOrEqual(4.5);
    }
    // On paper the Focus Capsule's white would all but vanish on the chrome
    // without its lift, so the docked capsule is a tint, never white.
    const light = { ...legacy.light, ...tokens("light", ACCENTS[0]) };
    expect(contrast(resolve(light["--glyph-capsule"], light), resolve(light["--chrome-surface"], light))).toBeLessThan(1.15);
  });

  it("lets the personal accent reach accent-derived tokens outside Carbon", () => {
    for (const appearance of ["graphite", "pitch-black", "light"] as const) {
      const green = tokens(appearance, "#11c700");
      const blue = tokens(appearance, "#3b82f6");
      expect(resolve(green["--glyph-accent"], green)).not.toBe(resolve(blue["--glyph-accent"], blue));
      expect(resolve(green["--glyph-selection"], green)).not.toBe(resolve(blue["--glyph-selection"], blue));
    }
  });
});
