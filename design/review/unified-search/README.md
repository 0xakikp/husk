# Search dialogs and the Context panel · Native review

[Open the before and after gallery](index.html).

Command Center and Recall now share one floating dialog. The bottom Context panel is gone, and the project status only it had moved into Ask Glyph. The captures come from the isolated Glyph Dev sandbox on macOS, with a synthetic project, synthetic history and no provider, cluster, daemon or host. Before is the interface at `3466a41`. Nine of those views were retaken later with that interface on the final native code, which changes only how saved history is read. Export strips embedded text, EXIF and timestamps and keeps the pixels and colour profile.

## What changed

| Area | Before | After |
| --- | --- | --- |
| Dialog | A search capsule and a results card with a gap between them | One surface: 600px wide, 16px corners, a hairline under the 52px search row, a 40px footer |
| Position | 7% from the top | 14% from the top, 64px at least; the search row stays put as results change |
| Height | Up to 640px | Follows the content, up to 66% of the window or 640px |
| Selected row | Tinted fill with a green edge | One quiet rounded surface |
| File rows | Folder after the name, full path in the footer | The shortest folder that tells same-named files apart, in a right-hand column; full path in the tooltip and the Actions view |
| Shortcuts | Words | The platform's own keys |
| Second action | A pill in the row | In Actions, with the same keys |
| Recall, no saved history | "Could not read saved shell history" | Not an error |
| Context panel | 184px under the terminal | Removed; terminal 130 × 16 to 130 × 23 at 1280 × 800 |

## The saved-history warning

The warning was wrong for anyone who had not saved any history: a new account, a shell other than zsh or bash, or history turned off by linking the file to `/dev/null`. A missing file was reported as a failure. It now reads as empty.

Genuine failures still warn and keep Retry: no permission, a folder in the file's place, an unknown home folder, or a link whose target is gone. The first and last were checked in the native app with the synthetic file. Recall also showed garbled text for some accented commands, because zsh stores certain bytes escaped. Those now read back as typed. Fish and PowerShell history are still not read.

All of this used fixtures. No personal history file was opened.

## Where the Context panel's content went

| In the panel | Now |
| --- | --- |
| Focused pane, running command, last result | The status bar, the failure strip and Session Outline |
| Ask about this pane | The pane menu, Session Outline and Command Center |
| Conversation, model, scope, task | The Ask Glyph header and task card |
| Changes waiting for review | Ask Glyph, and the Focus Mode bar |
| Project, branch, change count | The status bar, Source Control and the project line in Ask Glyph |
| When the project was read, Refresh, errors, what a reading covers | The project line in Ask Glyph, opened |

Nothing is migrated or deleted. The dock height is shared with Notes, Logs, Docker and Kubernetes, and keeps its value.

Two things have no replacement. Outside Focus Mode, the review count is not visible while Ask Glyph is closed. With AI turned off, the detected stack and scripts are not shown anywhere.

## Checked in the native app

- **Staging never runs a command.** A history entry that would create a marker file was staged with Return, then cleared with Ctrl+C. The marker never appeared and the history file did not change.
- **Focus** returned to the terminal after 20 rapid cycles of both dialogs.
- **Retry** recovered once the unreadable fixture was readable again.
- **A failed project reading** showed above the last good one and cleared after the next reading.
- **Notifications:** one close, three stacked closes, and expiry. Closed shells kept running for their own two minutes.
- **Windows** of 1280 × 800, 420 × 640 and 900 × 420, and a short window in Focus Mode. Carbon, Pitch Black and Light at 1280 × 800.
- **Settings together:** compact density, monochrome icons, a custom accent, motion off and a wallpaper, in Carbon and Light.

Found and fixed during this review: rows ended 9px short when a list did not scroll, the first group name rested against the edge after typing, Recall's Stage key looked live with nothing to stage, and an SSH project was read again on every render.

## Memory

Opening a dialog many times does not cost more than it did. The same native binary ran both front ends from a fresh start, with part of the window visible throughout. Figures are the WebKit process's allocations after opening and closing Command Center.

| Opens | Before | After, run 1 | After, run 2 |
| --- | --- | --- | --- |
| 0 | 131 MB | 130 MB | 139 MB |
| 10 | 176 MB | 200 MB | 160 MB |
| 60 | 296 MB | 199 MB | 163 MB |
| 170 | 683 MB | 182 MB | 208 MB |

- **The memory is waiting to be collected, in both builds.** The earlier build fell from 683 to 415 MB on its own during the next 30 opens, which were made while it was hidden. WebKit decides when that happens, so single readings vary widely, and this does not show that the redesign uses less.
- **A hidden or fully covered window can build up faster.** The new build grew by about 1.1 to 1.4 MB per open while hidden and began to fall when shown again. An early comparison here ran behind another window and looked like a leak in the new dialog. Repeating it with the window visible showed it was not.
- **It is not returned while idle.** After two minutes of rest the new build still held 262 MB, then reused it. A forced-collection test outside WebKit found no dialog left behind in either version.
- Streaming output, frame pacing and GPU memory were not measured.

The startup entry is 275.7 KB, unchanged. The application chunk is 939.0 KB, from 945.7 KB.

## Not checked

- Spoken VoiceOver output, pointer dragging and the focus ring in a foreground window. The driver works in the background.
- Cmd+Period, which the driver cannot deliver. The Actions view was opened with its button.
- An SSH project. The fix is covered by tests only.
- Windows and Linux.

## Reproduce

`node fixtures/history.mjs seed` writes the synthetic history into the sandbox and refuses to run anywhere else. `restore` removes it.
