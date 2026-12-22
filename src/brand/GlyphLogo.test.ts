import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { GLYPH_SYMBOL_PATHS, GLYPH_WORDMARK_PATHS } from "./GlyphLogo";

const master = (name: string) => readFileSync(new URL(`../../design/glyph/master/${name}`, import.meta.url), "utf8");
const paths = (svg: string) => Array.from(svg.matchAll(/\sd="([^"]+)"/g), (m) => m[1]);

it("uses the Direction F master vectors verbatim, not a typeset substitute", () => {
  expect(paths(master("symbol.svg"))).toEqual([...GLYPH_SYMBOL_PATHS]);
  expect(paths(master("wordmark.svg"))).toEqual([...GLYPH_WORDMARK_PATHS]);
  expect(paths(master("dark.svg"))).toEqual([...GLYPH_SYMBOL_PATHS, ...GLYPH_WORDMARK_PATHS]);
  expect(master("dark.svg")).toContain('translate(117 12)');
});
