# Floating Islands · native owner preview

This checkpoint covers the navigation dock, workspace tabs, Files sidebar and operational dock. Open a pair below to compare the same synthetic Relay workspace in the macOS app at 1280 × 800. Each image is a window capture from the sandbox driver.

| Appearance | Incoming workspace | Floating Islands |
| --- | --- | --- |
| Graphite | [Before](before-graphite.png) | [Preview](after-graphite.png) |
| Carbon | [Before](before-carbon.png) | [Preview](after-carbon.png) |
| Pitch Black | [Before](before-pitch-black.png) | [Preview](after-pitch-black.png) |
| Light | [Before](before-light.png) | [Preview](after-light.png) |

The navigation dock measures 52px across and 443px tall with all destinations visible. The selected circle is 38px. Labels expand the dock to 160px. More collects destinations as the window gets shorter, and Settings stays at the foot of the dock. The 36px tab strip has an 8px inset on three sides in comfortable density. Compact uses a 34px strip and a 6px top inset. Focus Mode retains its native title-bar geometry.

The active workspace tab uses a raised neutral surface. The colored line previously visible under Ask Glyph came from the user's saved tab color. A short leading mark now carries that color in either selection state. The selected tool in the bottom dock shares its header with its actions. Context recovers the 40px previously used by its second heading. The header’s Ask Glyph mark follows Monochrome along with the other feature icons.

## Workspace sizes and panel states

- [Session Outline alongside Files and Context, 1440 × 900](wide.png)
- [Docked Ask Glyph and the terminal, 1440 × 900](docked-ask.png)
- [Split terminals and Working Set, 1920 × 983](split-working-set.png). The window manager limited a requested 1080px height to 983px.
- [Editor tab](editor.png) and [Settings tab](settings.png), 1440 × 900
- [Midnight Circuit wallpaper through the well and gaps](wallpaper.png), 1440 × 900
- [Short window with More and Settings, 960 × 440](short.png)
- [Compact Files overlay and collapsed bottom dock, 420 × 280](minimum.png)

The synthetic conversation was already stored in the sandbox. Opening Ask Glyph, maximizing it from its tab and restoring the workspace used the existing local data. The narrow Timeline and Session Outline headers retain their icon-only identity capsules so their adjacent controls fit.

## Terminal measurements

At 1280 × 800 in Graphite, each reading below came from the active shell's PTY after the same sidebar and Context toggle sequence. Both builds used the same fixture and terminal preferences. Values are columns × rows.

| State | Incoming | Preview |
| --- | ---: | ---: |
| Files shown, Context closed | 130 × 23 | 130 × 23 |
| Files hidden, Context closed | 163 × 23 | 162 × 23 |
| Files restored, Context closed | 130 × 23 | 130 × 23 |
| Files and Context shown | 130 × 14 | 130 × 13 |

The new dock takes 4px more horizontal room. The inset strip and the gap above Context cost one row with both panels open. Immediately after launch both runs briefly reported 108 columns at this frame size. The measurements above were taken after refit. The startup sizing discrepancy was present in the incoming build. Its cause remains open. Terminal output in a screenshot records the size at the time of the command.

## Verification

| Check | Incoming | Integrated |
| --- | ---: | ---: |
| TypeScript | Passed | Passed |
| Frontend files | 483 passed, 1 skipped | 483 passed, 1 skipped |
| Frontend tests | 7,851 passed, 10 skipped | 7,853 passed, 10 skipped |
| Rust library tests | 367 passed | 367 passed |

The integrated source is `b4c2869`. The two additional tests exercise the saved Ask tab color and the Context dock header. The same conditional real-LSP and shell-specific cases were skipped in both runs.

## Evidence and limits

The before images use the pinned incoming sandbox binary from the prior native review at `04dcbe5`. The branch baseline was independently tested at `e9d3e66`. The intervening file-properties change concerned remote command ownership. The four matched after images use the final preview binary. The supplemental size and Ask captures include the preceding integrated build. The last correction moved the navigation focus ring into the gutter and matched the non-terminal footer to the canvas. The capture driver addresses the sandbox process by PID and captures its window by ID. All images are at the native capture scale.

The review covered static appearance in all four themes, compact window navigation, workspace resizing, tab selection, label expansion, dock collapse/restore and Ask Glyph layout. The new rail measures its available height with the existing resize observer. Selection and hover animate only paint properties. This pass collected no controlled idle-CPU, memory or frame-time benchmark. The background window driver cannot reproduce pointer hover, dragging or visible keyboard focus. Focus geometry, reduced motion and accent contrast have automated coverage. VoiceOver, other platforms, high-DPI rendering, large-session performance and the broader appearance matrix remain open. Owner approval is the gate for global refinement.
