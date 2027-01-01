# Glyph · Direction F finishes (exploration)

Three finishes of the approved Direction F app icon, explored before the production icon changed. **Porcelain was approved as the 1.0.0 application icon.** It is exported to `icons/` and staged in `src-tauri/icons` (see [the Direction F notes](../README.md)). The earlier approved Obsidian stays in `master/obsidian.svg` and as the first row of the Dock sheets.

| Finish | Plate | Symbol |
|---|---|---|
| Porcelain | pure white, a hairline edge and a soft lift | near-black |
| Obsidian · refined | the approved black, a top sheen and a light rim that holds its edge on dark Docks | warm white |
| Titanium | brushed neutral metal with one soft highlight | graphite |

All three keep the approved symbol paths, the 834 px plate at 95 px with 190 px corners, the symbol transform, and the ≤32 px variant with wider gaps (`*-small.svg`). Every render has a transparent corner, and its face width (centre-line pixels with alpha ≥ 128) is within 2 px of production at every app size.

**Actual Dock sizes.** `dock-light@2x.png` and `dock-dark@2x.png` are drawn at 2 pixels per point. Open them in Preview at Actual Size (⌘0) on a Retina display and each icon shows at its real Dock size: 16, 32, 48, 64 and 128 pt, plus 16 px and 32 px at 1x for a standard-density display. The approved Obsidian is the first row for comparison.

**Rebuild:** `node finishes.cjs <node_modules with @resvg/resvg-js 2.6.2 and pngjs 7> ../master <out dir>`.

**Adoption (done for Porcelain):** `export.cjs` reads `porcelain.svg` and `porcelain-small.svg` from here, writes them to `master/porcelain.svg` and `master/small.svg`, checks every platform canvas against production, and writes `icons/` and `public/`. Those are staged over `src-tauri/icons` and `public/logo.png`. Bundle identifiers, icon file names and dimensions are unchanged.
