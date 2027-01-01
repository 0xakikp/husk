# Glyph · Direction F

[Preview at actual sizes](../review/phase05/index.html) · [Dock finishes](finishes/README.md) · [Raster comparison](sizes.tsv)

**Application icon (1.0.0): Porcelain.** The approved Direction F symbol in near-black on a pure white plate, with a hairline edge, a soft lift and the ≤32 px variant with opened counters. It replaces the earlier approved Obsidian plate, which stays in `master/obsidian.svg` as the Round 02 original. The in-app logo is separate: `src/brand/GlyphLogo.tsx` draws the symbol and wordmark in `currentColor`, so each theme sets its ink.

Rebuild via `node design/glyph/export.cjs` with @resvg/resvg-js 2.6.2 and pngjs 7 available to Node (for example through `NODE_PATH`). The approved [Round 02 F](../review/branding-02/f/) SVGs are authoritative for the symbol, wordmark and lockups: export refreshes the copies here. The app icon comes from `finishes/porcelain.svg` and `finishes/porcelain-small.svg`; edit a separate revision before re-exporting. The six explorations and earlier boards remain independent. No font dependency in the outlined wordmark.

| Directory | Deliverables |
|---|---|
| master | symbol.svg, wordmark.svg, lockup.svg (ink), dark.svg (for dark surfaces), toolbar.svg, trayTemplate.svg, porcelain.svg (the app icon), small.svg (its opened counters through 32px), obsidian.svg (the Round 02 plate), startup.svg and activity.svg |
| icons | icon.icns (macOS), icon.ico (Windows), icon.png 512, 32x32, 128x128 and 128x128@2x PNG; Square{30,44,71,89,107,142,150,284,310}x{same}Logo.png and StoreLogo.png 50 |
| public | logo.png (512, the app icon without extra Dock padding; the webview favicon), favicon.png (32), images/splash.png (512×410 RGB), transparent symbol-ink and symbol-paper PNGs, readme-ink and readme-paper lockups, repository.png (1280×640) |
| motion | startup.mp4 and activity.mp4 review recordings; use the corresponding vector master or still frame in UI, not video playback |

All 14 app PNG canvases keep production's dimensions and a transparent corner. Against the Obsidian icons they replace, the centre-line face differs by at most 2 px, because the hairline edge is translucent where Obsidian's edge was opaque (sizes.tsv: Production is what src-tauri/icons held at export time). Use the padded icon, not the public logo, for launchers. macOS iconutil extracts all ten 1×/2× PNG representations from the ICNS (16–512 pt), and the ICO keeps its six 32-bit frames. The development wrapper (scripts/glyph-dev.sh) uses icons/icon.icns. Dock tile API size is not a screen measurement. Inspect at normal magnification on both light and dark desktops before distribution.

`src/releaseIdentity.test.ts` requires src-tauri/icons and public/logo.png to match these exports byte for byte, so stage them together, then build and inspect each platform. Do not globally replace internal identifiers or change storage location.
