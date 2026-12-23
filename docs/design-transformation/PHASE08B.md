# Phase 08B · 2026-12-23 · complete

Phase 08B covers approval, security follow-up and the first everyday-experience capabilities. The first checkpoint (a0a1c21…8ecf5b3) delivered the security items, the CORE dock correction and six capabilities. The autonomous run that followed delivered the rest: clipboard encryption, conversation scopes and models, Connections, and the remaining Ask Glyph and workspace surfaces. A native pass in the sandbox then found and fixed seven defects. Nothing was pushed, released, renamed or version-bumped, and the installed HUSK app was not touched.

## Completed in the autonomous run

| Area | What it does | Commits | Native evidence |
| --- | --- | --- | --- |
| Clipboard encryption | AES-256-GCM vault, keychain key, verified migration, fail-closed; Clear asks first on every surface | f49cd67, c17cf18, 071bdfe | `clipboard/`, `completion/16` |
| Conversation scope and model | Each conversation has a scope (pane, tab, workspace, standalone) and its own provider and model; switching mid-conversation asks first | 235e3be, 9ce5c56 | `completion/17`–`19`, `06`–`07` |
| Connections | Settings → AI → Connections: agents, providers, GitHub (multi-account, on request), Git identity, MCP; detection only, nothing installed or signed in | 9a66c0e | `completion/03`–`05` |
| Detached Ask Glyph parity | Scope, model menu, task line, review handoff | 0de9e79, a46f6d7 | `completion/14`, `15` |
| Task Mode card | CORE card, stepper from real stage evidence | 63e9cd4, 8a4c8a9 | `completion/13`, `recordings/task-mode-fixture.mov` |
| Approvals elsewhere | Lists and opens approvals waiting in other conversations | c5256ca | Unit only (see limits) |
| Context review | Recipient, attached vs always included, flagged items, withheld output | 7ff4927, 99fffce | `completion/10` |
| Context inspector | Dock page for the focused pane, the conversation on screen and the project (local only) | ba2ae5d, 2343514, 647fac3 | `completion/02`, `08`, `15` |
| Working set | Pinned and recent notes; this folder's conversations | 217bfb0 | `completion/00`, `11` |
| Project Lens | Discovery and compact states; provider named; no AI until asked | 2ab3461 | `completion/01`, `11`, `12` |
| Conversation starters | Up to three, each backed by observed evidence; fill, never send | 0357c10 | `completion/09` |

### Defects found natively and fixed

1. The inspector ignored a Project Lens reading older than the 30 s reload TTL. Fixed in 2343514.
2. The model picker ran past the window's right edge. A first fix moved the overflow to the panel's left edge (82e4e70); the final fix fits the menu between the panel's edges (ba82c75).
3. The inspector named the global conversation instead of the docked one. Fixed in 647fac3.
4. The context review was translucent and used 8.5–10 px monospace. Fixed in 99fffce.
5. The inspector showed task progress as a percentage. Fixed in 8a4c8a9.
6. The detached window also showed a percentage. Fixed in a46f6d7.
7. Pane chats read "Pane · Pane · relay", and the conversation menu used micro monospace. Fixed in 25a6664.

Full list with screenshots: [completion/README.md](../../design/review/phase08b/completion/README.md).

### Decisions taken without stopping (reversible)

- Notes are global, so the Working set shows pinned and recent notes labelled as such rather than inventing a folder association.
- Project Lens reads the folder locally as before, when Ask Glyph opens on a workspace; this is existing behaviour. The inspector never reads by itself.
- Task progress is shown as the current step plus a stage bar, never as a number.

## What landed at the first checkpoint

| Area | What it does | Built on (no duplicates) | Commits | Native evidence |
| --- | --- | --- | --- | --- |
| Clipboard privacy | See §Clipboard | `clipboard/store.ts`, existing secret scanner | a0a1c21, 1dbc894 | Unit and Rust only (see limits) |
| zsh suggestions | Settings → Terminal → Suggestions (Glyph / Off). The zsh-autosuggestions pause stays as it is | `useAutocomplete`, `zshrc.zsh` unchanged | 71aa640 | Tests run real `/bin/zsh -f` |
| Setup Assistant | Names the host when a copied command runs a remote script; description corrected to "never runs them" | `SetupAssistantDialog` | 31f91c3 | Unit |
| CORE dock and adaptive width | Right side by default for new profiles; saved sides kept. Auto width uses `clamp(410, 39vw, 680)` and gives way to the terminal minimum; becomes a full-width overlay when space is too narrow; Manual after a drag, double-click returns to Auto. One composer instance for both sides | `TerminalAiComposer`, prefs | 07f132a, 37bc8b8 | `width/`, `recordings/` |
| Working set (E3) | Section under the explorer: Pinned, Open, Recent and Changed files for the workspace. Explorer menu: Add to / Remove from working set | Bookmarks (pins), editor tabs, palette history, git status | 3484a27, 98a42ad | `working-set/` |
| Ask about this pane | Pane menu and palette command: focus the pane, open Ask Glyph and attach its output **for review**. Nothing is sent | Composer's existing attach path and its workspace and host checks | 672ba67 | `ask-pane/` |
| Command outline | The rail's Commands panel shows each command's output size and duration, and **End** jumps to where its output ends (Reading place returns) | `scrollNavigation` markers; no text scan | 0399819, 8b027de | `outline/` |
| Workflow from observed commands | **Save as workflow…** in the outline sends the successful commands (in their filtered order) to the existing reviewed capture dialog | `requestWorkflowStepsCapture`, `terminal-history` source | dee8ad3 | `workflow/` |
| Workspace continuation | Reopens a workspace's editor tabs on launch; missing files are skipped and the terminal stays in front | New key `huskv2.editor-continuation.v1` next to `huskv2.session.v1`. Stores paths and pins only; local files only | d429af2 | `continuation/` |

Safety properties held by these features:
- Nothing runs, saves or is sent without an explicit step.
- The outline keeps an exact command only when `safeTimelineCommand` passes it: not sensitive, not truncated, single-line. Workflow capture uses only those commands, skipping failed and unfinished ones.
- No storage contract, bundle ID or credential identifier changed. The one new localStorage key is additive.

## Clipboard

**Findings (before 08B):**
- Polled every 1.5 s, always on.
- Kept up to 200 items in plain localStorage (`husk:clipboard-history`).
- No secret check and no setting.

AI context never included clipboard history; only the palette `clip:` scope and the clipboard panel read it.

**Remediation:**
- macOS private markers: `clipboard_signal` reads only `changeCount` and pasteboard *types*, such as `org.nspasteboard.ConcealedType`, `TransientType`, `AutoGeneratedType` and 1Password. It never reads contents. Marked items are never read or stored.
- Best-effort pattern exclusion with the existing scanner. The setting's help text says plainly that **no detector recognises every secret**.
- Modes in Settings → Privacy: Saved / This launch / Off. Changing modes **never deletes** existing history.
- A masked review of items already stored that now look sensitive. Items are removed only on the user's request, individually or all listed. Clear asks for confirmation.
- Clipboard contents are never sent to AI providers automatically.

**Encryption at rest (approved, f49cd67):** saved history is an AES-256-GCM vault whose key lives in the keychain. The legacy plaintext is removed only after the written vault is read back and matches exactly. Without a usable key it fails closed and changes nothing. Design and native results: [clipboard/README.md](../../design/review/phase08b/clipboard/README.md). Linux Secret Service, GNOME Keyring and KWallet are evaluated in Phase 09; until then Saved behaves like This launch on Linux. Windows is not verified.

**Limit:** the sandbox uses its own synthetic clipboard by design, so the native private-marker path is covered by Rust and unit tests, not driven natively.

## Shell compatibility

- Glyph pauses zsh-autosuggestions **inside Glyph sessions only**. This is intentional:
  - the native dropdown replaces it;
  - pausing it fixed the phantom-paste bug (3104f81);
  - it never edits dotfiles.
- 08B keeps it unchanged. Four tests run the real `_husk_disable_autosuggestions` block in `/bin/zsh -f`. They cover a customised shell (the plugin loaded with its widgets and hook) and a clean shell, and assert that no dotfile is written.
- A Glyph / Off setting was added for the native dropdown. No Shell mode was added: that needs the phantom-paste issue fixed and regression-tested first.
- No second engine was created. The Command Composer rules (one engine, providers, local-first) are recorded in [COMMAND_CENTER.md](COMMAND_CENTER.md).
- `zsh -n zshrc.zsh` reports line 46. This is a pre-existing parse-only false positive: the original file reports the same.

## Setup Assistant

**Remote scripts found:**
- oh-my-zsh (raw.githubusercontent.com).
- On Linux: starship (starship.rs), lazydocker (raw.githubusercontent.com), k9s (webinstall.dev), mise (mise.run) and atuin (setup.atuin.sh).
- glow uses a signed apt repository and is not flagged.

**How they are handled:**
- Commands are copied, never run. Copying a pipe-to-shell command now names the host and suggests reviewing the script or using a package manager.
- Verification limits: the app does not pin hashes or verify signatures for these scripts. Package-manager alternatives are named where they exist.

## Beautiful Logs continuity

No change in 08B. Live output, severity filters, table, chart and AI Highlights are preserved.

Gaps recorded for 08C (visual) and later work:
- text search;
- structured parsing;
- copy and export;
- Ask Glyph integration;
- shared architecture with the Kubernetes and Jobs log viewers.

There must be no duplicate viewer.

## Plan recorded at the first checkpoint (all items now done; see above)

| Item | Plan, using existing parts |
| --- | --- |
| Detached Ask Glyph CORE parity | Share presentational components with `ChatWindow`; keep the rule that the main window owns requests |
| Task Mode card in CORE | Restyle the composer's TaskModeCard. Progress comes only from `deriveAiTaskStages` |
| Approval layouts and navigation | Move pending terminal runs from composer state to a session-keyed store, then navigate with `revealReviewItem` |
| Context attachment review | Extend `ContextInspector` |
| Model and provider controls | Extend `ModelSwitcher` (global today); per-conversation choice needs a design decision |
| Conversation navigation | Use the existing session lists (AiTabPanel and the docked picker); retire the unused AiSessionsPanel only after review |
| Pane-specific conversations | Conversations are per tab today (`tabSessionId`). Per-pane needs a key change and migration, so it needs approval |
| Adaptive contextual inspector | WorkspaceDock `inspected` slot; `shell/Inspector.tsx` is unused |
| Working set notes and conversations | Extend the working set model with notes recents and AI sessions |

## Evidence

All evidence is in `design/review/phase08b/`. Driving was keyboard-only and through the driver. Window-relative clicks did not reach the sandbox app this session, so every interaction used keys.
- **width/** shows the right dock at 1280 with the explorer hidden (≈499 px, matching `phase05/paired.png`), with the explorer shown, and at 1000, 1680 and 760 (full-width overlay).
- **recordings/paired-open-close-resize.mov** is a 16 s, 60 fps window-only recording: chat open and close, then a window resize from 1280 to 780 and back.
  - 908 frames; intervals p50 17.3 ms, p90 19.1 ms, p99 31.3 ms, max 58.0 ms.
  - The terminal was not checked frame by frame for reflow during the open animation.
- **outline/** shows real commands in the sandbox shell (`seq`, `sleep`, `false`): line counts, duration, exit 1, and the End jump landing on the last output line.
- **workflow/** shows the outline offering 3 of 4 commands (the failed one excluded) and the existing review dialog opening as "Observed commands · draft only".
- **continuation/** shows README.md opened, the app quit and relaunched, and the tab restored with the terminal in front.

**Not verified natively:**
- Dragging to Manual width and double-clicking back to Auto.
- Changing dock side while a draft is preserved; this is unit-tested with one instance kept.
- Pinning from the explorer context menu.
- Focus rings, VoiceOver, IME, 200% zoom and OS Reduce Motion.
- Windows and Linux.

## Incidents

While driving natively, ⌘⇧L reopened a chat that the profile had saved as open. Three synthetic shell commands (`seq 1 40`, `false`, `seq 1 30`) were sent as chat messages to the sandbox's configured endpoint, `127.0.0.1:1234`. Nothing was listening, so every request failed. No personal data or real provider was involved. Lesson: screenshot after toggling the chat, before typing.

**Finding (pre-existing):** for the palette query "README", the highlight started on a wallpaper result instead of the file match at the top. Recorded for the Command Center work (Phase 09).

## Regression

At the completion checkpoint (after the native fixes):
- tsc is clean.
- Vitest: 342 files, 4,376 passed / 2 skipped (first checkpoint: 330 / 4,312).
- Rust (`cargo test --offline`): 225 passed (first checkpoint: 218).
- Coverage: 68 rows, 150 references, 139 commands (first checkpoint: 132).
- round02, updater, `node --test scripts/updates.test.mjs` (1/1) and `git diff --check` pass.
- Not run with the network disabled: scheduled for Phase 11.

## Next

Phase 08C (application-wide experience refinement), under the continuous authorization. Items noted for it during the 08B native pass:
- the older Refactor/Explain/Tests chips beside the starters;
- type below 11 px wherever it remains. Uppercase group labels at 11 px with tracking are CORE's own section-label style (Explorer header, Settings groups, the "YOU" label) and are kept; the Project Lens brief removed them only from Project Lens;
- the clipboard panel's monospace and uppercase header;
- the Context dock's short default height;
- the conversation menu's two-line action buttons in the narrow dock.
