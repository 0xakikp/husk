// Test helper: resolves Carbon tokens through glyph.css primitives.
import { readFileSync } from "node:fs";

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
export const carbonCss = strip(readFileSync(new URL("./carbonTheme.css", import.meta.url), "utf8"));
const glyph = strip(readFileSync(new URL("./glyph.css", import.meta.url), "utf8"));
const glyphRoot = glyph.slice(glyph.indexOf("[data-glyph] {"), glyph.indexOf("}"));
const read = (css: string) => Object.fromEntries(Array.from(css.matchAll(/(--[\w-]+):\s*([^;]+);/g), m => [m[1], m[2].trim()]));
export const carbonTokens: Record<string, string> = { ...read(glyphRoot), ...read(carbonCss) };

export function resolveCarbon(token: string): string {
  const value = carbonTokens[token];
  if (value === undefined) throw new Error(`missing ${token}`);
  return value.startsWith("var(") ? resolveCarbon(value.slice(4, -1)) : value;
}
