# Focus Mode evidence

Native captures from the isolated sandbox build on the synthetic `relay` workspace: a three-pane split, with fixture shells and the fixture AI server only. The design, the decisions and the checks are in [FOCUS_MODE.md](../../../docs/design-transformation/FOCUS_MODE.md). Images are 1× window captures (1440×900 unless noted), with text metadata stripped.

## Behaviour (FOCUS_MODE §4–§5)

| File | Shows |
|---|---|
| 01-split-panes-fitted.png | A restored split, each pane fitted to its own size (the older defect in §5) |
| 02-normal-with-ask-glyph.png | Normal mode before entering Focus, with Ask Glyph docked |
| 03-focus-one-resize-per-pane.png | Focus entered: one resize per pane |
| 04-after-exit-draft-and-reply-kept.png | After leaving: the streamed reply completed and the unsent draft kept |
| 05-escape-reaches-terminal.png | Escape reaches the program in the terminal, and Focus stays on |

These five predate the Focus Capsule and show the earlier Focus bar.

## Direction study, brief 1 (FOCUS_MODE §6)

`06`–`09` show Carbon, Graphite, Pitch Black and Light. Each sheet's rows are: normal mode; A, Stealth; B, Floating Navigator; C, Pure Terminal; and C with its navigation revealed. B was chosen.

## Material study, brief 3 (FOCUS_MODE §6)

| File | Shows |
|---|---|
| 10-first-capsule.png | The first capsule (26 px) in Carbon, Graphite, Pitch Black and Light, at 2×: a flat pill, and in Light an outlined one |
| 11–14-material-study-*.png | One sheet per appearance. Rows are A (soft elevated solid), B (translucent glass) and C (minimal layered); columns are 34, 36 and 38 px, at 2×. A command runs, so the dot shows |
| 15-material-study-36px.png | A, B and C at 36 px (columns), in Carbon, Graphite, Pitch Black and Light (rows), at 2× |

A was chosen, at 37 px.

## The Focus Capsule as built

| File | Shows |
|---|---|
| 20–23-capsule-*.png | Carbon, Graphite, Pitch Black, Light: the split tab with a command running. In 23, the ↗ and × in pane 1's header are its hover actions, under the real pointer |
| 24-navigator-graphite.png, 25-navigator-pitch-black.png | The Tab Navigator dropped from the capsule, which shows its pressed fill |
| 26-capsule-single-pane.png | A one-pane tab: no pane count |
| 27-capsule-narrow-window.png | 760×600: same size, still centred, clear of the traffic lights |
| 28-capsule-long-title.png | A 50-character title, whole at 1440 px (472 px wide, under the 480 px cap) |
| 29-capsule-long-title-narrow.png | The same title at 760 px, shortened with an ellipsis. The pane count and chevron are kept |
| 30-navigator-many-tabs-carbon.png, 31-navigator-many-tabs-light.png | 21 and 33 open tabs: the navigator's list scrolls, and the capsule holds its place |
| 32-navigator-no-resize.png | SIGWINCH counters after entering Focus and two navigator round trips (the capsule, then ⌘⇧A): one resize per pane, none from the navigator |
| 33-exit-one-resize-per-pane.png | After leaving Focus: a second resize per pane, back to the original sizes |
| 34-restored-panes-start-at-their-size.png | After the spawn-size fix: a restored three-pane split at launch, each prompt on the first line with no `%` above it (top), and `stty size` in each pane (bottom): 27 68, 27 30, 27 30 |
| capsule-navigator.mp4 | The navigator dropping from the capsule and rising back on Escape (5 s, cropped to the capsule and navigator) |

The stills of the navigator taken while a recording ran are not used, because macOS draws its capture indicator over the traffic lights in them. The recording is cropped for the same reason.
