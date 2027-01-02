# Command Center and Recall native review

[Open the before-and-after gallery](../index.html#command-empty-Carbon)

Command Center and Recall each use a detached search field above a results panel. In a 1280 × 800 Carbon window, both dialogs measured 600 pt wide with their top edge at window y56. The Command Center input’s accessible frame was 498 × 50 pt, and Recall’s was 495 × 50 pt. The settled Command Center field kept its position when the list changed between recent items, matches and zero scoped matches. [Native query transition](after/search-transition.gif)

## Matched views

| State | Command Center | Recall |
| --- | --- | --- |
| Carbon, empty search field | [Before](before/command-empty-Carbon.png) · [After](after/command-empty-Carbon.png) | [History before](before/recall-history-Carbon.png) · [History after](after/recall-history-Carbon.png) |
| Carbon, populated or filtered | [Results before](before/command-results-Carbon.png) · [Results after](after/command-results-Carbon.png) | [Failed commands before](before/recall-filters.png) · [Failed commands after](after/recall-filters.png) |
| Light | [Before](before/command-results-Light.png) · [After](after/command-results-Light.png) | [Before](before/recall-history-Light.png) · [After](after/recall-history-Light.png) |
| Pitch Black | [Before](before/command-results-Pitch-Black.png) · [After](after/command-results-Pitch-Black.png) | [Before](before/recall-history-Pitch-Black.png) · [After](after/recall-history-Pitch-Black.png) |
| Unmatched query | [Before](before/command-unmatched.png) · [After](after/command-unmatched.png) | [Before](before/recall-empty.png) · [After](after/recall-empty.png) |
| 680 × 440 window | [Before](before/command-narrow.png) · [After](after/command-narrow.png) | [Long command before](before/recall-long.png) · [Long command after](after/recall-long.png) |
| Compact density and blue-gray accent | [Before](before/command-compact.png) · [After](after/command-compact.png) | [Before](before/recall-compact.png) · [After](after/recall-compact.png) |
| Retina display | [Before](before/command-retina.png) · [After](after/command-retina.png) | [After](after/recall-retina.png) |

An unscoped unmatched Command Center query offered the existing Ask AI action. A file-scoped query with the same unmatched text showed “No results found.” A query longer than the field remained editable. The 420 × 360 window constrained both dialogs to 396 pt wide. In the short Recall panel, focusing Save command… brought the footer from screen y594 to y340, within the window. [Short-window footer](after/recall-small-actions.png)

The 1280 × 800 Retina window produced 2560 × 1600 captures. Other PNGs are window captures at 1×. [Scoped empty state](after/command-scoped-empty.png) · [Long query](after/command-long-query.png) · [420 pt Command Center](after/command-small.png) · [420 pt Recall](after/recall-small.png)

## Native interaction checks

| Check | Observation |
| --- | --- |
| Command Center keyboard | ⌘K focused the named combobox. Option+S focused the source controls. The selected local file exposed five actions and a Back control. Escape returned keyboard focus to the terminal. [Command results](after/command-split.png) · [File actions](after/command-actions.png) |
| Selection after typing | In all three final 1280 × 800 theme samples, the selected chat’s accessible row occupied screen y188–228 inside the list at y161–682. The footer described the selected chat. Compact rows occupied y184–218 within y157–682. The selected row also remained in view in the 680 pt and 420 pt windows and on the Retina display. |
| Recall browsing | Ctrl+R focused Search history. The native list and combobox reported the selected command. Page Down moved the displayed page from rows 1–50 to rows 51–100 of 2,211. The order selector also switched to Most run here. The failed-command filter showed the fixture’s `false` command with its seven runs and last-failure status. |
| Stage without running | In a disposable zsh terminal, a local read-only observation of the line editor reported an empty draft. Down Arrow moved the native selection from the blue probe to the amber probe. Enter returned keyboard focus to the terminal with exactly `printf 'amber' > ~/recall-stage-proof-amber.txt` in its editing buffer. Both possible marker files remained absent. Ctrl+C returned the buffer to empty. [Staged prompt](after/stage-verified.png) |
| Copy and AI review | Copy displayed “Copied. Nothing was run.” using the sandbox clipboard. The local Ask AI review exposed its disclosure, candidate checkboxes and explicit Find matches action. The test closed this review before submission. Save command… was present in the local results footer. [Local review](after/recall-consent.png) |
| Read failure and recovery | With the synthetic saved-history file unavailable, Recall kept observed session commands and showed a Retry button. Restoring the file and pressing Retry repopulated the local results. [Before](before/recall-error.png) · [After](after/recall-error.png) |
| Loading | A temporary 8,325,000-byte local history file kept the real native read pending long enough to record “Loading history…”. The reader returned the one deduplicated fixture match, after which the original test fixture was restored. [Native loading frame](after/recall-loading.png) |

The sandbox’s accessibility tree exposed the command combobox, suggestions list, Recall’s list, checked search modes and labeled order/filter controls. Command Center exposed a polite status region. The test used process-targeted keyboard and accessibility input. Turning the Animations switch off in Appearance Studio left both searches immediately usable, and the original on state was restored and verified through the native switch value. The owner’s system VoiceOver and Reduce Motion settings remained unchanged. Speech output was outside this run.

A sandbox-targeted pointer press in each seven-point gap left its dialog open with the search field focused. Backdrop control presses also left the inactive WebView open, so this run could not confirm physical pointer delivery. A separate real WebKit hit test placed all 36 sampled gap points inside their dialogs across Carbon, Light, Pitch Black and both densities.

## Provenance

The baseline revision was `605fba3`. The final implementation was `3466a41`. All matched results, themed views, narrow and Retina captures were refreshed on the final native wrapper. The loading frame, stage-only and AI-review screenshots came from the preceding integrated build. The subsequent changes affected selected-row scrolling in Command Center and the scrollbar class on short Recall results.

The set contains 16 before captures, 27 after captures and one cropped recording. Local OCR found zero personal-path or email matches across the 43 PNGs. Recent-item order and temporary chat identifiers reflect the live fixture visits in each build.

The native window used the isolated Glyph Dev profile and synthetic Relay workspace. Saved history contained 2,210 generated rows. The active terminal added one observed command for the main history capture. The stage probe read zsh’s editing buffer through a temporary widget in the disposable shell, and the timing clip captured only the sandbox window. PNGs have ancillary textual and timing metadata removed.
