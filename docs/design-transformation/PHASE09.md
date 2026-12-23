# Phase 09 · audits and justified remediation · in progress

Authorised by the continuous development authorization (2026-12-23). Each area is audited first; code changes only where a verified defect justifies one. Mature systems are not rewritten. Evidence: `design/review/phase09/`.

## 1. Shortcut conflicts

Method: every window- and document-level `keydown` listener was listed (`grep addEventListener("keydown"` over `src/`) and each app chord checked against shell (readline), editor (Monaco), OS and the other handlers. Findings were reproduced in the sandbox before fixing.

| Chord | Finding | Verified | Action |
| --- | --- | --- | --- |
| ⌘⇧V in a text field | Clipboard history did nothing: app shortcuts are blocked in form fields | Natively (`01`, `02`) | e7339d0: allowed from plain text fields (not Monaco); the picker returns focus to the opener so ⌘V pastes there |
| Ctrl+B, Ctrl+K, Ctrl+T, Ctrl+- / = / 0 in the terminal (macOS) | Handlers accepted `metaKey \|\| ctrlKey`, so readline's back-char, kill-line, transpose and undo toggled the sidebar, opened the Command Center, added a tab or changed zoom | Natively (`05`, `06`); after (`08`): `echo abcdef` + Ctrl+B×3 + Ctrl+K ran `echo abc` | `appModifier()`: on macOS only ⌘ counts for these chords |
| ⌘⇧T | Two capture handlers: one focuses the terminal, the other's `t` branch ignored Shift and also added a tab | Natively: tabs 3 → 4 before, 4 → 4 after | The new-tab branch now requires no Shift |
| ⌘⇧A | Two handlers: quick switcher, and the retired bubble alias (`openBubble`) | Switcher opens; the alias was a no-op natively but a latent double binding | Alias branch removed; ⌘⇧A is the quick switcher |
| ⌘L / Ctrl+L with the browser panel visible | Address-bar focus accepted either modifier and ignored Shift: ⌘⇧L (Ask Glyph) also matched, and Ctrl+L (clear screen) was taken from a focused terminal | Unit-level (the browser panel needs a page to drive natively) | `isBrowserLocationShortcut()`: ⌘L on macOS, Ctrl+L elsewhere but never from the terminal, no Shift/Alt |
| ⌘A in the chat input via the driver | Did not select | Driver limitation: menu key equivalents reach only the frontmost app, and the driver keeps the user's app frontmost | None; the Edit menu has Select All |
| ⌘K in the terminal | Opens the Command Center rather than clearing scrollback (Terminal.app/iTerm convention) | By design since Phase 05 | Recorded, unchanged |

**Pending decision (operator):** on Windows and Linux, Ctrl is the platform app modifier, so Ctrl+B / Ctrl+K / Ctrl+T still go to Glyph rather than the shell when a terminal is focused. Options: keep (current), or send them to the shell while a terminal has focus and rely on Ctrl+Shift variants.
