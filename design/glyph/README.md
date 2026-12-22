# Glyph · Direction F / Obsidian

[Preview at actual sizes](../review/phase05/index.html) · [Raster comparison](sizes.tsv)

Local handoff, not an installed icon replacement. The six explorations and earlier boards remain independent. Rebuild via `node design/glyph/export.cjs` with @resvg/resvg-js 2.6.2 and pngjs 7 available to Node. The approved [Round 02 F](../review/branding-02/f/) SVGs are authoritative: export refreshes the copies here. Edit a separate revision before re-exporting. No font dependency in the outlined wordmark.

| Directory | Deliverables |
|---|---|
| master | symbol.svg, wordmark.svg, lockup.svg (ink), dark.svg (for dark surfaces), toolbar.svg, trayTemplate.svg, obsidian.svg, small.svg (opened counters through 32px), startup.svg and activity.svg |
| icons | icon.icns (macOS), icon.ico (Windows), icon.png 512, 32x32, 128x128 and 128x128@2x PNG; Square{30,44,71,89,107,142,150,284,310}x{same}Logo.png and StoreLogo.png 50 |
| public | logo.png (512, no extra Dock padding), favicon.png (32), images/splash.png (512×410 RGB), transparent symbol-ink and symbol-paper PNGs, readme-ink and readme-paper lockups, repository.png (1280×640) |
| motion | startup.mp4 and activity.mp4 review recordings; use the corresponding vector master or still frame in UI, not video playback |

All 14 app PNG canvases match production. Center-line icon face differs by at most one pixel; use the padded icon, not the public logo, for launchers. macOS iconutil extracted all ten 1×/2× PNG representations from ICNS (16–512 pt). Native study sets its own application icon. Dock tile API size is not a screen measurement. Inspect at normal magnification on both light and dark desktops before distribution.

After clearance, stage launcher files against src-tauri/icons and public assets against the equivalent frontend paths, then build and inspect each platform. Do not globally replace internal identifiers or change storage location.
