# Phase 09 · audits and justified remediation · complete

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

**Capability matrix:** [CAPABILITY_MATRIX.md](CAPABILITY_MATRIX.md).

## 2. Dependency licensing

`scripts/third-party-notices.mjs` (1038fa5) generates `THIRD_PARTY_NOTICES.md` offline from the installed npm production tree (following pnpm's real paths) and `src-tauri/Cargo.lock` against the local cargo registry cache. `--check` fails when the file is stale or a licence falls outside the reviewed list.

| Result | Detail |
| --- | --- |
| Packages | 390 npm, 717 crates verified, 68 crates not in the local cache (Windows/Linux/Android targets), listed as unverified |
| Copyleft | No GPL or AGPL. MPL-2.0 (cssparser, cssparser-macros, selectors, dtoa-short, option-ext) is file-level and used unmodified |
| Attribution | 9 OFL-1.1 fonts, Hack (MIT + Bitstream Vera), Unicode-3.0, CDLA-Permissive-2.0: notices given in the file |
| Choice | r-efi (MIT OR Apache-2.0 OR LGPL-2.1+) used under MIT |
| Pending | An About-page link to the notices waits until the file is on `main`; the 68 crates are verified on the first Windows/Linux build |

## 3. Credentials, MCP and identity

Three read-only audits (credentials and clipboard; MCP, CLI agents and Git identity; shell lifecycle). Every finding was re-checked in code before a change.

| Finding | Verified | Action |
| --- | --- | --- |
| `secrets_*` passed any frontend service name to the OS store (any window could read or replace the clipboard vault key; on Windows, other apps' generic credentials) | Code | 0d98f2d: only `huskv2` is accepted; storage names and IPC unchanged |
| Any MCP server whose config said `readOnly` skipped approval | Code | e69ac7b: only the built-in GitHub integration (server-enforced `GITHUB_READ_ONLY`) runs inline |
| MCP servers inherited Glyph's whole environment (provider keys, `GH_TOKEN` when launched from a terminal) | Code | e69ac7b: cleared environment plus a launcher allowlist; configured env and keychain secrets added as before |
| Inline MCP results unbounded (up to ~1 MB into model context) | Code | e69ac7b: 16 KB, as the approval queue |
| `gh auth status` had no timeout; the Git identity lookup used bare `git`, inherited `GIT_*`, no timeout | Code | f7373bd: 15 s / 5 s, validated git, `GIT_*` dropped as in `git_patch` |
| Crash reports sent exception messages as thrown | Code | 1edd8df: home folders become `~`, credential-like text withheld, 500-character cap |
| Linux secrets temp file could keep old permissions | Code | ef09be8: stale temp removed first (Linux code, not compiled here) |
| MCP tool calls without a timeout | Checked: SDK 1.29 applies `DEFAULT_REQUEST_TIMEOUT_MSEC = 60000` | None needed |
| Done well (no change) | Code | CLI agents: fixed tool list, sign-in files only checked for existence, `--version` only with 5 s kill, tools locked down per agent; MCP secrets in keychain; clipboard vault AES-256-GCM, key only in keychain, fails closed; no secrets logged |

Verified but not changed in Phase 09 (see Pending and Blockers): Linux stores secrets in a 0600 JSON file because `keyring` is built without Secret Service; `csp: null` and no per-window command allowlist (`mcp_spawn`, `secrets_*` reachable from every webview; both since addressed in PHASE11); Tailscale API key kept only in memory; password-manager clipboard hints honoured only on macOS; old plaintext clipboard history stays in WebKit storage on Linux; MCP secrets detected by variable name only; keychain errors read as "no key" on macOS/Windows.

## 4. Shell integration, phantom paste, autocomplete, prompt, history

| Finding | Verified | Action |
| --- | --- | --- |
| zsh and bash integration ran `git config --global` on every shell start (seven colour keys; with delta installed, replaced `core.pager`) | Code; sandbox `~/.gitconfig` showed the keys | f960f7c: no global writes; delta only via session `GIT_PAGER` when no pager is set. Natively: sandbox `.gitconfig` hash unchanged over four launches. Keys written by earlier versions stay (cannot be told from the person's own) |
| bash 4.4+ reported the previous command in OSC 778, so Retry could re-run the wrong command | Reproduced in an interactive bash 5.2 (local container, no network) | 520cb12: command read from history in PS0, reported only when its history number matches; DEBUG trap removed. Pipelines now captured whole; unrecorded lines are not reported |
| Concurrent terminals rewriting changed integration files shared one temp name; losers started without integration | Reproduced natively (`09`, `10`) | b773a9f: unique temp names; test fails on the old code |
| Paste wrote raw clipboard text: no bracketed paste, escapes passed through | Code | b1322fa: `term.paste()` after removing C0 controls (an embedded `ESC[201~` ends bracketed paste early) |
| Run, AI Insert, next-step staging and autocomplete accept wrote text with embedded newlines | Code | 6a257e0: one-line guard at the shared entry points; Ctrl+C keystrokes unaffected; autocomplete exact-prefix only |
| zsh history: `HIST_IGNORE_ALL_DUPS`/`HIST_SAVE_NO_DUPS` deleted entries from the real history file; `HISTFILE` forced; `chpwd` replaced | Runtime in a temp HOME | c2438a4: non-destructive pair, custom `HISTFILE` kept, sizes only raised, `chpwd` via hook |
| zsh-autosuggestions loaded late (zinit turbo, zsh-defer) could still accept ghost text through wrapped widgets | Code + zsh test | c2438a4: per-prompt pass sets the plugin's own disabled flag; the 3104f81 session guard is unchanged |
| fish ran its own autosuggestions (second engine, same phantom-paste path) | Code (fish not installed) | c2438a4: `set -g fish_autosuggestion_enabled 0`, never universal; static test |
| PowerShell read `$?` after an assignment | Code (pwsh not installed) | 9faf960; static test |
| Terminal Pilot auto-ran `cat`/`head`/`tail` on any path (`/etc`, `~`, `.env`) | Code | 72aca72: auto-run only for relative, non-sensitive paths; others need approval |

Not changed: `ZDOTDIR` stays pointed at the integration cache for the session (restoring it needs a native check of `.zlogin` ordering); the `j` bookmark function shadows autojump's `j`; `;` encoded as `%3B` is ambiguous for a command containing a literal `%3B`; PowerShell emits no preexec marker, so commands, history and failures are not captured there; the Ctrl+V shortcut on Windows/Linux (part of the Ctrl decision in §1).

## 5. Windows and Linux

Code-level only: no Windows or Linux build or device is available. Changes above that touch those platforms (PowerShell status, Linux temp file, fish) carry static tests. Outstanding platform work is listed under Blockers.

## 6. Logs, performance and memory

Every log path is bounded: terminal log buffer 2,000 lines / 256 KB, batched every 80 ms; job logs 128 KB ring; pod logs `--tail` (≤ 5,000), polled every 3 s, paused while hidden, never overlapping; native command output capped with a `truncated` flag the client refuses rather than buffers; MCP queues and lines bounded (§3). No change needed.

## 7. Clean install and upgrade

No storage contract, bundle id, credential identifier or updater endpoint changed in this phase. Upgrade-specific defect found and fixed: the integration-file race (§4), which every update that changes a shell script would trigger. Legacy saved fixes stay read-only (Phase 08C). Not exercised: a first launch on an empty profile (would reset the sandbox's synthetic state); covered by unit tests of defaults.

## 8. Pending decisions (operator)

1. Windows/Linux Ctrl chords in the terminal (§1).
2. Content Security Policy and per-window command allowlists (also covers `shell_run_command`, `shell_bg_spawn`, the general fs commands, and CLI-agent start commands, whose arguments, including Claude's tool lockdown, come from the webview): proposed plan is a strict CSP plus Tauri capabilities so the Ask Glyph window cannot reach `secrets_*`, `clipboard_vault_*` or `mcp_spawn`, and `mcp_spawn` resolving commands from stored config by id. Needs native verification of every surface (Monaco workers, xterm, Sentry, IPC) before it ships. **Done in [PHASE11](PHASE11.md) §1–§4** (`31e68a0`, `de80a3d`): the strict CSP and per-window grants, verified natively in the main, Settings and Ask windows. `mcp_spawn` still takes its command from the webview, and the Sentry upload was not exercised.
3. `SSH_AUTH_SOCK` is not passed to MCP servers by default; a server that needs the agent can be given it in its configured env.
4. A shell's custom `HISTFILE` is now honoured, but Recall reads Glyph's own `HISTFILE` or `~/.zsh_history`; teaching the reader the shell's path is a follow-up.

## 9. Blockers and limitations

- Linux Secret Service (GNOME Keyring, KWallet): needs `keyring` with `sync-secret-service`, crates not in the offline cache, and a Linux build; plus a migration from `secrets.json` that keeps the file until the move is verified.
- Password-manager clipboard hints on Windows (`ExcludeClipboardContentFromMonitorProcessing`) and Linux (`x-kde-passwordManagerHint`): need native builds.
- Native paste was not exercised: it would write to the real system clipboard. Covered by unit tests and xterm's own `paste()`.
