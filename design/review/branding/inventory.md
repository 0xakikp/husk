# HUSK → Glyph asset map

Reference: design/transformation eec224e. No assets below are overwritten. Source scan of Git-tracked files, PNG headers/decoded pixels, icon container directories and call sites. All still PNGs in this table are 8-bit RGBA. Canvas sizes are square pixels. Boxes = x,y,width,height; face measured at alpha ≥128, symbol estimated by green >105 inside that mask (antialiasing makes tiny sizes approximate). Margins follow from box and canvas. Do not treat the old script's 0.82 default as a measurement.

| Path under src-tauri/icons/ unless noted | Side | Face | Symbol | Proposed output, same path after approval |
|---|---:|---|---|---|
| public/logo.png |512|0,0,512,512|158,88,196,288|Unpadded tile, README 88 CSS px, favicon index.html, ManifestFile About |
| dist/logo.png |512|0,0,512,512|158,88,196,288|Identical generated copy; rebuild only |
| icon.png |512|46,46,419,419|175,118,161,236|Padded source raster |
| 32x32.png |32|3,3,26,26|11,10,10,12|Tauri small window / bundle, also native study config |
| 128x128.png |128|11,11,105,105|44,30,40,58|Tauri bundle |
| 128x128@2x.png |256|23,23,210,210|88,59,80,118|Tauri bundle Retina |
| Square30x30Logo.png |30|3,3,24,24|10,9,10,11|Windows tile |
| Square44x44Logo.png |44|4,4,36,36|15,14,14,16|Windows tile |
| StoreLogo.png |50|4,4,41,41|17,12,16,22|Windows Store |
| Square71x71Logo.png |71|6,6,58,58|24,17,23,32|Windows tile |
| Square89x89Logo.png |89|8,8,73,73|30,21,28,40|Windows tile |
| Square107x107Logo.png |107|10,10,87,87|37,25,33,49|Windows tile |
| Square142x142Logo.png |142|13,13,116,116|49,33,44,65|Windows tile |
| Square150x150Logo.png |150|13,13,123,123|51,35,47,69|Windows tile |
| Square284x284Logo.png |284|26,26,232,232|97,66,89,130|Windows tile |
| Square310x310Logo.png |310|28,28,254,254|106,72,97,142|Windows tile |

src-tauri/tauri.conf.json bundle.icon lines 32–38 lists the three Tauri PNGs plus these containers:

- icon.icns (macOS): 16 is32/s8mk, 32 il32/l8mk, 128 ic07, 256 ic08, 512 ic09; Retina 32 ic11, 64 ic12, 256 ic13, 512 ic14, 1024 ic10. Preserve the two legacy RGB+mask pairs and eight PNG slots including duplicate pixel sizes. Render directly from vector at each target.
- icon.ico (Windows executable/bundler): embedded 32-bit PNG frames 32,16,24,48,64,256 px. Preserve alpha, order and dimensions. No independent installer, tray, menu bar or per-window override found. Windows Square/Store assets are not explicitly in bundle.icon.
- public/images/splash.png and dist/images/splash.png: 512×410 RGB, no runtime reference located. Keep dormant; if activated render startup.svg at 512×410 opaque. TerminalWelcome uses generated name art via src/terminal/welcomeNameArt.ts, not this bitmap. CORE study has a 26×24 inline H viewBox at 24px wide in design/native/main.tsx.
- Not replacements: public/wallpapers/husk-{deep-space-console,midnight-circuit,monolith,signal-bloom}.png each 1586×992 RGB; src/assets/pet/pet-{ci-pass,failure,idle,running,success,typing}.gif each 80×80. Preserve fonts and UI library icons. [Explorer file-type SVG inventory](explorer.tsv) lists every dist/icons asset including favicon.svg (not the site favicon); vector units are not fixed raster dimensions.

## Shortlist, in each of a/, b/, c/

Editable symbol.svg (100 units), mono.svg (100), toolbar.svg and trayTemplate.svg (18; latter black with alpha), activity.svg (24), favicon.svg (32), wordmark.svg (204×76 lower or 243×56 upper), lockup.svg (323×100 or 362×100), dark/light.svg (460×180), transparent.png (1024), startup.svg (512×410), app and silver SVG/PNG (1024), dock-{16,32,48,64,128,256,512}.png, startup/activity MP4 (640×320, 30 fps, 2s). Dock plate 839/1024 vs HUSK 419/512. Optical silhouette targets A 422×403, B 407×451, C 419×410 at 1024: wider shapes get slightly less height. Check against the live Dock on approval, including 1× and 2×. No production ICNS/ICO or replacement sets yet.
