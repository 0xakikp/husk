import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = read("./SidebarHost.css");
/** The stylesheets of the motion pass: the rail, the shared tooltip and the sidebar. */
const sheets: Readonly<Record<string, string>> = {
  rail: read("../sidebar/SidebarRail.css"),
  tooltip: read("../components/ui/tooltip.css"),
  sidebar: css,
};

type Block = { prelude: string; declarations: [string, string][]; parents: string[] };
/** Every block with its own declarations and the preludes of the blocks
 *  around it (at-rules and nesting), outermost first. */
function blocks(text: string): Block[] {
  const out: Block[] = [];
  const stack: { prelude: string; own: string }[] = [{ prelude: "", own: "" }];
  let buffer = "";
  for (const character of text) {
    if (character === "{") {
      const cut = buffer.lastIndexOf(";") + 1;
      stack[stack.length - 1].own += buffer.slice(0, cut);
      stack.push({ prelude: buffer.slice(cut).trim(), own: "" });
      buffer = "";
    } else if (character === "}") {
      const frame = stack.pop()!;
      frame.own += buffer;
      buffer = "";
      const declarations = frame.own.split(";").map((part) => part.trim()).filter(Boolean)
        .map((part): [string, string] => [part.slice(0, part.indexOf(":")).trim(), part.slice(part.indexOf(":") + 1).trim()]);
      out.push({ prelude: frame.prelude, declarations, parents: stack.slice(1).map((entry) => entry.prelude) });
    } else buffer += character;
  }
  return out;
}
/** A shorthand's comma-separated layers, commas inside var() kept. */
const layers = (value: string) => value.split(/,(?![^(]*\))/).map((part) => part.trim());

it("animates the sidebar's paint only, never the width the terminal refits to", () => {
  expect(css).not.toMatch(/transition:[^;]*\b(?:width|min-width|max-width|flex|all)\b/);
  for (const [, frames] of css.matchAll(/@keyframes glyph-sidebar[\w-]*\s*\{([\s\S]*?\})\s*\}/g)) {
    expect(frames).not.toMatch(/\b(?:width|margin|left|flex)\s*:/);
  }
  for (const [, selector, block] of css.matchAll(/([^{}]+)\{([^{}]*animation[^{}]*)\}/g)) {
    expect(selector.trim(), selector).toMatch(/^:root\[data-glyph\]/);
    if (/animation:/.test(block)) expect(block).toMatch(/var\(--glyph-(?:panel|change)\)/);
  }
});

it("times every rail, tooltip and sidebar effect by the Glyph press, change and panel tokens alone", () => {
  const glyph = read("../styles/glyph.css");
  expect(glyph).toMatch(/--glyph-press: 120ms;\s*--glyph-change: 160ms;\s*--glyph-panel: 220ms;/);
  let timed = 0;
  for (const [name, text] of Object.entries(sheets)) {
    // No literal duration or delay anywhere, and never the one-time arrival.
    expect(text, name).not.toMatch(/(?<![\w-])\d*\.?\d+m?s\b/);
    expect(text, name).not.toMatch(/--glyph-arrival|-delay\s*:/);
    for (const block of blocks(text)) for (const [property, value] of block.declarations) {
      if (!/^(?:transition|animation)(?:-duration)?$/.test(property) || value === "none") continue;
      for (const layer of layers(value)) {
        const tokens = [...layer.matchAll(/var\((--[\w-]+)\)/g)].map((match) => match[1]);
        expect(tokens.filter((token) => /^--glyph-(?:press|change|panel)$/.test(token)), `${name} ${block.prelude}: ${layer}`).toHaveLength(1);
        expect(tokens.every((token) => /^--glyph-(?:press|change|panel|ease)$/.test(token)), `${name} ${block.prelude}: ${layer}`).toBe(true);
        timed++;
      }
    }
  }
  expect(timed).toBeGreaterThanOrEqual(12);
});

it("moves only transform, opacity and colours, and hovers only where there is a pointer", () => {
  let hovers = 0;
  for (const [name, text] of Object.entries(sheets)) {
    expect(text, name).not.toMatch(/will-change|infinite/);
    for (const block of blocks(text)) {
      const where = `${name}: ${[...block.parents, block.prelude].join(" › ")}`;
      for (const [property, value] of block.declarations) {
        if (property !== "transition" || value === "none") continue;
        for (const layer of layers(value)) expect(layer.split(/\s+/)[0], where).toMatch(/^(?:transform|opacity|color|background-color|border-color)$/);
      }
      if (block.parents.some((parent) => parent.startsWith("@keyframes"))) {
        for (const [property] of block.declarations) expect(property, where).toMatch(/^(?:opacity|transform)$/);
      }
      if (/:hover/.test(block.prelude)) {
        hovers++;
        expect(block.parents, where).toContain("@media (hover: hover)");
        for (const [property] of block.declarations) expect(property, where).toMatch(/^(?:transform|opacity|color|background-color)$/);
      }
    }
  }
  expect(hovers).toBeGreaterThanOrEqual(5);
});

it("makes every effect instant under reduced motion and motion off, still ending animations for presence", () => {
  const glyph = read("../styles/glyph.css");
  const motion = read("../styles/motion.css");
  for (const guard of [/@media \(prefers-reduced-motion: reduce\) \{\s*\[data-glyph\] \{([^}]*)\}/, /html\[data-glyph\]\[data-motion="off"\] \{([^}]*)\}/]) {
    const body = glyph.match(guard)?.[1];
    for (const token of ["press", "change", "panel"]) expect(body, String(guard)).toContain(`--glyph-${token}: 0.01ms;`);
  }
  // Shortened, never removed: the compact sheet and Radix's tooltip presence
  // wait for animationend before hiding or unmounting.
  expect(motion).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?animation-duration: 0\.01ms !important;/);
  expect(motion).toMatch(/html\[data-motion="off"\][^{]*\{[^}]*animation-duration: 0\.01ms !important;/);
  for (const [name, text] of Object.entries(sheets)) expect(text, name).not.toMatch(/animation(?:-name)?:\s*none/);
});

it("fades the seam's accent line in the press timing, its geometry the same in every state", () => {
  const line = css.match(/\.precision-sidebar-resize\.husk-resize-seam\.husk-resize-seam-vertical::after \{([^}]*)\}/)![1];
  expect(line).toContain("transition: background-color var(--glyph-press) var(--glyph-ease);");
  expect(line).toMatch(/width: 2px;[\s\S]*height: auto;[\s\S]*box-shadow: none;/);
  expect(css).toMatch(/\.husk-resize-seam-vertical:is\(:active, :focus-visible\)::after \{\s*background-color: var\(--chrome-accent, var\(--primary\)\);\s*\}/);
  // App.css's grip grows and glows under the pointer (0,2,1); the line outranks it.
  expect(read("../App.css")).toMatch(/\.husk-resize-seam-vertical:hover::after,\s*\.husk-resize-seam-vertical:active::after \{\s*height: 72px;/);
});

it("lets the compact sheet and its backdrop leave the way they came, in the panel timing", () => {
  expect(css).toMatch(/:root\[data-glyph\] \.precision-sidebar-region\.is-compact \.precision-sidebar-panel\[data-leaving\] \{\s*animation-name: glyph-sidebar-sheet-out;\s*animation-fill-mode: forwards;\s*\}/);
  expect(css).toContain("@keyframes glyph-sidebar-sheet-out { to { opacity: 0; transform: translateX(-12px); } }");
  expect(css).toMatch(/:root\[data-glyph\] \.precision-sidebar-backdrop \{\s*animation: husk-fade-in var\(--glyph-panel\) var\(--glyph-ease\);\s*\}/);
  expect(css).toMatch(/:root\[data-glyph\] \.precision-sidebar-backdrop\[data-leaving\] \{\s*animation-name: husk-fade-out;\s*animation-fill-mode: forwards;\s*\}/);
  expect(css).toContain(".precision-sidebar-backdrop[data-leaving] { pointer-events: none; }");
});

it("opens and closes the shared tooltip with a fade and a 2px offset in the press timing, without zoom", () => {
  const tooltip = readFileSync(new URL("../components/ui/tooltip.tsx", import.meta.url), "utf8");
  expect(tooltip).toContain('import "./tooltip.css"');
  expect(tooltip).not.toMatch(/zoom-|slide-in-|animate-in|animate-out|fade-in|fade-out|transform-origin/);
  // The provider's delay is unchanged.
  expect(tooltip).toContain("delayDuration = 0,");
  const tip = sheets.tooltip;
  expect(tip).toMatch(/\[data-state="delayed-open"\] \{\s*animation: glyph-tooltip-in var\(--glyph-press\) var\(--glyph-ease\);\s*\}/);
  expect(tip).toMatch(/\[data-state="closed"\] \{\s*animation: glyph-tooltip-out var\(--glyph-press\) var\(--glyph-ease\) forwards;\s*\}/);
  for (const [side, axis, offset] of [["top", "y", "2px"], ["bottom", "y", "-2px"], ["left", "x", "2px"], ["right", "x", "-2px"]]) {
    expect(tip).toContain(`[data-side="${side}"] { --tooltip-from-${axis}: ${offset}; }`);
  }
  expect(tip).not.toMatch(/scale|zoom/);
});
