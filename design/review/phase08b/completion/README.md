# Phase 08B completion · native evidence (sandbox)

Glyph Dev sandbox (`GLYPH_DEV_SANDBOX=1 GLYPH_DEV_SANDBOX_KEYSTORE=1`), synthetic HOME `/private/tmp/glyph-dev-sandbox/home`, synthetic `relay` workspace. AI requests went only to the local fixture (`design/phase07/tools/fixture-ai.mjs`, 127.0.0.1:1234); its replies say they are fixtures. No real provider, account or repository was used.

Driving: `design/phase06b/tools/sb.sh` (pid-targeted keys and Accessibility presses, window-id captures). The detached window was captured by its own window id (`screencapture -l`) after confirming its owner pid was the sandbox process.

The native pass found **seven defects**. Each was fixed, unit-tested and committed. Screenshots marked *before fix* show the defect; the next listed shot shows the fix on a rebuilt binary.

| Shot | What it shows | Result |
| --- | --- | --- |
| 00-launch | Working set lists this folder's conversation next to its files | Pass |
| 01-ask-open | Project Lens discovery: name, local summary, one primary action, starter from a real change, provider named | Pass |
| 02-context-inspector | Context inspector opened from the palette (*before fix*: its own "Context" title repeated the dock tab; Project said "not inspected" although Ask Glyph had read it) | Fixed in 2343514 |
| 03, 04 | Settings → Connections: agents not installed on the sandbox PATH, synthetic Git identity from the sandbox config | Pass |
| 05-github-accounts | "Show accounts" runs `gh auth status` against the sandbox's empty `GH_CONFIG_DIR` (no token variables set): "No accounts are signed in" | Pass |
| 06-model-picker | *Before fix*: picker menu ran past the window's right edge | Fixed in 82e4e70, ba82c75 |
| 07-inspector-and-picker-fixed | Picker inside the panel; inspector header without the duplicate title | Pass |
| 08-context-inspector-wide | Inspector at 1680 px: pane, conversation, project with "Inspected locally at …" | Pass |
| 09-starter-filled | Starter filled the input and attached the project summary; nothing sent | Pass |
| 10-context-review | Context review after fix: opaque, UI face, recipient, "Attached by you", "Always included". The pre-fix capture was translucent monospace at 8.5–10 px (99fffce) | Pass |
| 11-fixture-reply-compact-lens | Reply from the fixture; compact Project Lens line above the transcript; Working set and inspector update live | Pass |
| 12-compact-lens-expanded | Compact line expanded in place with Read again and Open in Context | Pass |
| 13-task-mode | Task card from real evidence (Project Lens ready, 1 response, no file changes, checks not run). *Before fix*: inspector showed "running · 38%" | Fixed in 8a4c8a9 |
| 14-detached | Detached window: scope, task line, context count, model. *Before fix*: "Work · 38%" | Fixed in a46f6d7 |
| 15-main-while-detached | Main window while detached; inspector at full width | Pass |
| 16-clipboard-clear-confirm | Clipboard panel "Clear all…" asks the shared question. Escape cancelled the confirmation first and closed the panel second (checked through the Accessibility tree) | Pass |
| 17-conversation-groups | *Before fix*: groups correct, but the menu used 7.5–10 px monospace | Fixed in 25a6664 |
| 18-pane-chat | New pane chat; inspector lists it under the focused pane. *Before fix*: scope read "Pane · Pane · relay" | Fixed in 25a6664 |
| 19-conversation-menu-fixed | Menu after fix: readable, "This pane" group, task restored **paused** after relaunch | Pass |

Also fixed from this pass: with a tab conversation docked, the inspector named the global conversation (647fac3). The composer now reports the conversation on screen.

Recording: `../recordings/task-mode-fixture.mov`, 14 s at 30 fps, window-only. It shows a Task Mode start against the fixture (411 frames).

## Not verified natively (with reason)

- **Approvals in other conversations ("Elsewhere · N").** The fixture emits no tool calls, so no pending edit or run could be created. Covered by `NeedsReviewIndicator` and `pendingTerminalRuns` unit tests.
- **Model switch review ("Continue with X?").** It only applies to a conversation that already has messages and attachments. Not driven; covered by ModelSwitcher tests.
- **Dock drag to Manual width and double-click back to Auto.** Window-relative clicks do not reach the sandbox; keyboard width is recorded in `../recordings/width-keyboard-manual-auto.mov`.
- **⌘⇧V while the chat input has focus** did not open clipboard history; the palette command did. Recorded for the Phase 09 shortcut audit.
- VoiceOver, IME, 200 % zoom, OS Reduce Motion, Windows and Linux.
