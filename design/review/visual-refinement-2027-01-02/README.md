# Visual refinement, consolidated native review · 2027-01-02 (sandbox)

Glyph Dev sandbox (`GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh build`, then `launch`), built from `04dcbe5`, synthetic HOME `/private/tmp/glyph-dev-sandbox/home` with the synthetic `relay` workspace, the fake Docker CLI and the local AI fixture. No real provider, account, host, daemon or cluster was used. Driving: `design/phase06b/tools/sb.sh` (pid-targeted keys, Accessibility presses, window-id captures; the window is never activated). Captures are 1280×790 at 1×; the `-zoom` files are crops scaled 2–3× with `sips`.

Theme changes went through the Command Center ("Theme: …"), density and icon changes through the Appearance Studio's live preview (cancelled afterwards, nothing saved), the wallpaper through "Hide wallpaper" and the built-in "Midnight Circuit". The sandbox profile was left in Pitch Black with a wallpaper, as it started.

| Shot | What it shows | Result |
| --- | --- | --- |
| 01-graphite-terminal-tab | Selected terminal tab: a surface halfway between the well and the chrome that runs into the well, the short accent indicator above the label, no underline; Files capsule header; folders in the neutral silver; the seam grip at the sidebar edge; wallpaper through the well | Pass |
| 01b-graphite-tab-bar-zoom | The same tab bar enlarged: indicator, surface, no notch | Pass |
| 02-graphite-editor-tab-zoom | The selected editor tab joins the editor surface and its breadcrumb | Pass |
| 03-graphite-settings-tab | The selected Settings tab joins the Settings page; Settings nav and page plate | Pass |
| 04-graphite-ask-tab-dock | The selected Ask Glyph tab; the Ask dock's "Chats" and "Ask Glyph" capsules with the mint mark | Pass |
| 05-graphite-session-outline | Tools sidebar capsule; the contextual panel's icon-only capsule with the Outline / Working Set segmented group at the default width | Pass (icon-only capsule is a judgement call, see the handoff) |
| 06-graphite-working-set-split | The Working Set view beside a split terminal: Open with the Git letter, Recent, Conversations; the pane divider inside the well | Pass |
| 07-graphite-notes-capsule | Notes capsule in sand with its right-aligned controls | Pass |
| 08-graphite-timeline-capsule | Timeline: the capsule falls back to its icon because the header's controls need the room | Pass (judgement call) |
| 09-graphite-workflows-capsule | Workflows capsule in sage | Pass |
| 10-graphite-context-panel | The Context panel in the bottom dock with its "Context" capsule | Pass (the dock's tool tab also reads "Context": noted) |
| 11-graphite-rail-labels | Navigation labels on: the 160px rail card, "Source control" unclipped, hue on the icons only | Pass |
| 12-graphite-terminal-menu | Terminal body menu: "Search command history… Ctrl+R" and "Command Center… ⌘K" last after a separator | Pass |
| 13-graphite-recall | Recall (Ctrl+R): slate icons, failed outcome in red with the words | Pass |
| 14-graphite-home | Home: workspace rows and Open folder in the folder silver, the changed file's Git letter, the accent on the primary action | Pass |
| 15-graphite-command-center | Command Center results with their features' hues | Pass |
| 16-graphite-compact | Compact density (Studio preview): tighter rows and tab bar, the indicator still present | Pass |
| 17-graphite-monochrome | Monochrome icons (Studio preview): every identity hue slate; folders, Git letters and the accent unchanged | Pass |
| 18-graphite-no-wallpaper | Graphite without a wallpaper: the selected tab against the canvas | Pass |
| 19-graphite-terminal-refit | `tput cols` before, while and after ⌘B hides the sidebar: 130 → 163 → 130 columns, 23 lines throughout | Pass |
| 20-graphite-find-split | ⌘F opens Find in the focused split pane; keyboard focus moved to the field | Pass |
| 21-carbon-terminal-tab | Carbon: the selected tab and the rail card, no wallpaper | Pass |
| 22-carbon-outline-capsules | Carbon: Files and Session Outline capsules, seam grips on both edges | Pass |
| 23-carbon-ask-dock | Carbon: the Ask dock's capsules, the selected chat row, a code block | Pass |
| 24-carbon-wallpaper | Carbon with Midnight Circuit; the labels toggle's tooltip is open because the toggle held keyboard focus | Pass |
| 25-light-terminal-tab | Light: the selected tab with the dark accent indicator | Pass |
| 26-light-outline-capsules | Light: the `--shell-capsule` token on the Files and Session Outline capsules, seam grips | Pass |
| 27-light-ask-dock | Light: the Ask dock's capsules and selected row | Pass |
| 28-light-terminal-menu | Light: the shortcut hints' typography | Pass |
| 29-pitch-black-terminal-tab | Pitch Black without a wallpaper: the selected tab keeps the faint accent selection, no black-on-black hole | Pass |
| 29b-pitch-black-tab-bar-zoom | The same bar enlarged | Pass |
| 30-pitch-black-wallpaper | Pitch Black with a wallpaper, Files capsule, Pitch Black's file artwork | Pass |

Not covered natively (the driver can't hover, and the sandbox is never the key window): the rail's hover magnification, tooltip motion, seam grips under hover, the sliding selection indicator, the tab indicator's transition, focus rings. `src/shell/SidebarHost.motion.test.ts`, `src/shell/TabBar.test.ts` and `src/styles/semanticColor.test.ts` hold those contracts.
