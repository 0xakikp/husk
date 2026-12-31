# Phase 11: hardening and acceptance

Phase 11 hardens what earlier phases left open and runs the acceptance projects. This document records each part as it lands. The Phase 12 Astra audit reviews it; nothing here declares that audit done.

| Part | Status |
|---|---|
| §1 Per-window command access | Built and verified natively (`31e68a0`, `de80a3d`) |
| §2 Content Security Policy | Built and verified natively (`31e68a0`) |
| §3 Sandbox policy status | Built (evidence aid, sandbox builds only) |
| §7 Terminal output acting through the bridge | `husk cp` removed (`844ec56`), confirmed natively before and after; the other bridge requests still come from output |
| §8 Command arguments Tauri never received | Fixed (`072c8c6`) and guarded by a test |
| §9 Command failure notification (CORE refinement) | Built (`2ec97d3`) and verified natively in four appearances; its Retry goes through Production Guard when WS-B is integrated |
| §10 Acceptance projects | Not run: the AI steps need an authorized engine (operator decision); each step's Glyph side is mapped to its evidence |

Source of the plan: PHASE09 §8 item 2 and PRODUCTION_GUARD gap 10. Native checks ran in the Glyph Dev sandbox build at `de80a3d`, with synthetic fixtures only.

## 1. Per-window command access

**Before.** `capabilities/default.json` named the main and Settings windows, and Tauri lets a local window call any app command when the app declares no command manifest. So every webview of those windows, including the built-in browser's child webviews, could call every native command. The detached Ask Glyph window, which renders model output, had its own capability but no app commands were checked anywhere.

**Now.**
- `src-tauri/build.rs` reads `generate_handler![…]` in `src/lib.rs` and declares every registered command to Tauri's access control (`AppManifest::commands`). Tauri then refuses any app command a webview's capabilities do not grant.
- It also generates `permissions/main-window.toml`, the `main-window` set with every command, so a new command never needs a hand-edited list for the main window. The generated files are ignored by git.
- Every capability matches by **webview label**, never by window (`de80a3d`). A window grant would also cover the browser's child webviews inside that window, and a browser page that reached the app's own origin would have inherited them.

| Webview | App commands | Plugins |
|---|---|---|
| `main` | All of them (`main-window`) | core events, window and webview controls, opener, clipboard read and write, dialog, http (AI providers and local addresses), updater, restart |
| `settings` (separate Settings window) | 101 of 157: those its own code can reach statically (`settings-commands.json`) | as `main`, without restart; it may close itself |
| `ask-husk` (detached Ask Glyph) | `dev_profile_info` and `dev_sandbox_clipboard_write` only (the latter refuses outside a debug sandbox) | clipboard write, event listen, unlisten and emit-to, close, always-on-top |
| Built-in browser pages (`husk-browser-*`), remote origins, unknown windows | None | None |

**What this does and does not narrow.**
- The Ask window can no longer reach secrets, the clipboard vault, files, processes, terminals, MCP or crash-reporting consent. Its crash reporting still starts, with the consent sync left to the windows that hold the command (`src/main.tsx`).
- Browser content gets nothing, even at a local origin.
- **Settings is not least-privilege.** Its 101 commands are an upper bound from its import graph: it still holds the terminal, shell, secrets, file and SSH-file commands, because modules it imports use them. It loses the browser, MCP, Kubernetes, port-forward, ports, SFTP, Tailscale, checkpoint and workspace-search commands, among others. Narrowing it further means moving those imports out of the Settings bundle; that is recorded as a follow-up, not done.
- The renderer is still the enforcement point for what the main window does with its commands. This part removes reach from windows and content that never needed it; it does not add native checks of arguments (PRODUCTION_GUARD gap 10 stays open for the main window).

**Fixed on the way.** The SSH key picker's Browse button called `pick_file`, which was never registered, so it silently did nothing. It now opens the dialog plugin (`src/remotes/ConnectionDialog.tsx`); cancelling and errors leave the field unchanged. Covered by tests; the macOS open panel was not captured, because it lists the real disk.

**Found, not changed.** `config_location`, `sftp_forget_host_keys` and `delete_file` have no renderer caller. They stay granted to the main window until someone decides to remove them.

## 2. Content Security Policy

`app.security.csp` in `tauri.conf.json` replaces `null`:

| Directive | Sources | Why |
|---|---|---|
| `default-src` | `'self'` | Anything not listed below comes only from the app |
| `script-src` | `'self'` | No inline scripts, no eval, no remote scripts |
| `style-src` | `'self' 'unsafe-inline'` | React inline styles, and styles xterm and Monaco inject |
| `img-src` | `'self' data: blob: https: http://localhost:* http://127.0.0.1:*` | Preview images and data or blob images in the app |
| `font-src` | `'self' data:` | Bundled and inlined fonts |
| `connect-src` | `'self' ipc: http://ipc.localhost https://o4511596996067328.ingest.de.sentry.io` | Tauri IPC and the crash-report host; AI and other requests go through IPC (plugin-http) |
| `worker-src` | `'self'` | Monaco's language workers are same-origin files |
| `frame-src` | `'none'` | Pages show in the browser's own webviews, never in a frame of Glyph's (PHASE10D_BROWSER.md) |
| `media-src` | `'self'` | |
| `object-src`, `base-uri`, `form-action`, `frame-ancestors` | `'none'` | |

**Where it applies.** Tauri sets the policy on the HTML it serves, so it holds in release builds and in `tauri build --debug` (the sandbox), not under `tauri dev`, which loads the dev server directly. Tauri adds nonces only to remote scripts and `<style>` elements in that HTML; Glyph's `index.html` has neither, so the policy above is what the webview enforces.

**Code generation removed.** The MCP SDK validates tool output with Ajv, which compiles schemas with `new Function`, and the policy refuses that. `src/mcp/jsonSchemaValidator.ts` interprets the schema instead and is passed to every MCP client (`src/mcp/client.ts`).
- It checks types, `enum`, `const`, number, string, array and object bounds, `properties`, `required`, `additionalProperties`, `prefixItems`, `items`, `uniqueItems`, the combinators, `if`/`then`/`else`, and local `$ref` pointers.
- It does not run `pattern`, `patternProperties` or `format`: they are server-chosen regular expressions and formats. Remote `$ref`s are never fetched.
- Depth stops at 64 and work at 100,000 steps. Past either, the output passes unchecked rather than blocking the tool; structured output is shown, never trusted.

**Expected policy reports.** zod's one-time feature test (`const F = Function; new F("")` inside a try) is refused in the main window, and zod then uses its interpreter. That is the main window's one report besides the sandbox control (§3).

**Preview and local files.** Before and after the policy, Preview shows `http://127.0.0.1` pages and images and refuses local files: a blank frame for an HTML file, a broken image for a PNG. WebKit refuses `file:` from the app's origin before the policy is consulted, so no report is raised. This was already the case; the developer browser work owns local file previews.

## 3. Sandbox policy status

The policy fails silently: a refused worker, image, frame or connection just does not load. In the sandbox build only, `src/devProfile.ts` counts the policy reports each window receives and names them in a visually hidden status that the evidence driver reads, for example:

`Glyph Dev security policy: eval refused; 2 reports: script-src eval at assets/index-….js:2:5324; script-src eval at assets/schemas-….js:1:2545`

- **"eval refused"** is the positive control: the status compiles an empty function body once. Without the policy that would only make a no-op function; with it, it proves the policy is in force in this build. Its own report is expected.
- Each report names the bundle file and position, without the app's origin, so two causes of one directive stay apart.
- The listener starts before the first await, so reports during startup count. It is never installed outside the dev profile, and is removed in the personal dev profile.

## 4. Native verification

Sandbox build at `de80a3d`, synthetic workspace `relay`, this session's own local AI fixture and static server on ports that no other process used.

| Window | Steps | Result | Policy reports |
|---|---|---|---|
| Main | Type in the terminal; open a TypeScript file with a type error; Preview a served page, a served PNG, a local HTML file and a local PNG | Terminal output; the type error underlined, so the TypeScript worker runs; served page and PNG render; local files refused as before | The control and zod's feature test, no others |
| Settings (separate window) | Open each of the 8 pages; toggle *Show welcome on startup* and back | Every page renders; the change and its revert reach `config.toml`, which ends identical | The control only |
| Ask Glyph (detached) | Detach; *Ask again*; *Copy* on a code block; *Always on top* on and off; *Dock* | The transcript renders; the request reaches the fixture; the button reads "Copied"; the window level changes between floating and normal; the window closes and the docked composer returns | The control only |

Evidence in `design/review/phase11/`:
- `01-typescript-worker-under-policy.png`: the type error underlined in a file opened under the policy.
- `02-preview-served-under-policy.png`: Preview of the synthetic page served on `127.0.0.1`.
- `03-ask-window-under-policy.png`: the detached window after *Ask again*. The highlighted pin is keyboard focus left by the accessibility press; the window level was read separately.

**Not verified natively:** MCP under the policy (no synthetic MCP server was configured; the integration test runs the SDK client against an in-memory server); the Sentry upload (the dev profile sends no crash reports); Windows and Linux webviews.

## 5. Tests and mutation checks

- `src/windowCommands.test.ts` (8): every invoked command is registered; the main grant is the generated set; Settings' grants equal what its code reaches; the Ask window's grants are exactly its two commands; no capability names windows, grants remote URLs or uses an unknown label; the policy's directives.
- `src-tauri/src/window_access.rs` (6, test-only): resolves the generated access list the way the IPC layer does. The app manifest is present, so Tauri checks app commands at all. The main webview reaches every command. Ask, Settings, browser child webviews, remote origins and unknown windows reach only their grants, and child webviews inherit no plugin.
- `src/mcp/jsonSchemaValidator.test.ts` (8): the supported keywords, budgets, no code generation in the source, the SDK client with an output schema, and Glyph's own `connectMcpServer` using the validator.
- `src/devProfile.test.ts` (10, 6 new): the status, its control, locations, startup timing, and sandbox-only installation.
- `src/remotes/ConnectionDialog.test.ts`: the key picker opens the dialog plugin; cancel and errors keep the field.

33 mutations, all caught. The grants (window matching, remote URLs, the whole main set for Ask, a secret command, clipboard read, `mcp_spawn` or a missing `config_save` in Settings); the policy (`'unsafe-eval'`, `https:` in `connect-src`, `object-src 'self'`, no `frame-ancestors`, a wider `default-src`, `blob:` workers, a `*` source); the validator (an inclusive minimum, no step budget, the SDK's default validator); the chat window syncing consent; the status (never stopping, a fixed control result, listening after the await, appearing in the personal profile, no locations, keeping the origin); and the picker returning to `pick_file`.

Removing the app manifest from `build.rs` is equivalent in a tree that has already been built, because the generated permission files stay. In a clean tree the build fails: the main-window set names permissions that no longer exist. The source check in `windowCommands.test.ts` catches it either way.

## 6. Limits and follow-ups

- `style-src` keeps `'unsafe-inline'`; nonces or hashes would need every inline style moved.
- `img-src` allows any `https:` origin, for images in Glyph's own views. `frame-src` is `'none'` now that remote pages show in the browser's isolated child webviews.
- The browser commands accept only preview labels, navigation follows the browser's policy, and only a request keyed by the terminal's own shell opens a preview (PHASE10D_BROWSER.md §2).
- Settings' grant follows its imports (§1).
- Workers get no policy of their own: Tauri serves their scripts without the header. Not verified separately.
- Worktrees that share one Cargo target folder can run each other's build scripts. Workers rebase onto the integration branch before running cargo, so every worktree has the same `build.rs`.

## 7. Terminal output acting through the bridge

**Finding (critical, found 2026-12-25 while checking §12 of PHASE10B).** Glyph's terminal bridge acts on requests it finds in terminal output: OSC 777 `husk;…` sequences, and, in the focused pane, plain text such as `husk open <path>` (`HUSK_CMD_RE` in `src/terminal/registry.ts`). Anything a terminal displays can carry one: a file shown with `cat`, a log, a page fetched with curl, a remote shell's output. The `cp` request was handled in `src/App.tsx`:
- *pull* typed `cat "<source>" | base64 | tr -d '\n'` and a newline into the shell through `pty_capture`, so `$(…)` or backquotes in the source ran as commands;
- *push* read any absolute local file with `read_file_base64` and typed its contents into the PTY, which over SSH sends it to the remote host.

That made terminal output a command execution path that was neither the person nor AI (PRODUCTION_GUARD A8).

**Confirmed natively before the fix** (sandbox, synthetic fixture): printing the line `husk cp pull;$(touch ~/bridge-pull-marker);/tmp/glyph-bridge-out;x` made Glyph type the `cat` line into the shell, which ran it and created `~/bridge-pull-marker` in the sandbox home (`04-bridge-cp-before-fix.png`).

**The fix (`844ec56`).** `cp` is no longer a bridge request. It is gone from the parser (`src/bridge.ts`, whose header says why), from the plain-text pattern and from `App.tsx`. The shell functions in `zshrc.zsh`, `bashrc.bash` and `init.fish` print "husk cp was removed: anything a terminal displayed could trigger it. Use scp, rsync or the SFTP panel." and return 1. Nothing is lost: the legitimate `husk cp` never worked, because the parser wanted four fields and the function sent three. `husk diff` had the same off-by-one and now takes its two paths.

**After the fix**, natively: the same printed line and its OSC form create no marker, and `husk cp` prints the message (`05-bridge-cp-after-fix.png`).

**Tests.** `src/bridge.test.ts` (4): neither form parses `cp`; `diff` takes two paths; `open`, `preview` and `notify` are unchanged. 6 mutations, all caught (the parser, the pattern, the handler and the shell function).

**The wider finding (2026-12-30).** The bridge was one case of a general fault: every report Glyph's shell integration prints arrives in the output stream, and Glyph believed all of them. Output could:
- move the terminal's folder and the workspace root (OSC 7), which the Guard reads as path context;
- end a command (OSC 133 D), which also ended SSH, so a remote session could look local, and handed the Pilot a finished run with any exit code;
- set the command line Retry and the receipts use (OSC 778), say the terminal was local again (OSC 777 `remote;0`) and replace the cluster and cloud context (OSC 779, 781);
- make the bridge requests above, including from plain text such as `husk open <path>` in the focused pane.

**The fix.**
- **The key.** Each shell gets 128 random bits from the renderer through `pty_spawn` (`HUSK_SHELL_KEY`, format checked in `shell_init.rs`). A key inherited from an outer Glyph is removed. The zsh, bash, fish and PowerShell scripts add it to every report they print: `husk@KEY;` leads OSC 777, 778, 779 and 781, and a last `;husk@KEY` field ends OSC 7 and 133 C and D.
- **What a keyed terminal ignores** (`src/terminal/shellKey.ts`, `registry.ts`). Once a terminal has sent one keyed report, it ignores unkeyed 133 C and D, 778, 779, 781 and `remote;0`.
  - Unkeyed OSC 7 counts only during SSH, where it names the remote folder; it still never reaches the local workspace.
  - `remote;1` still counts, because it only adds caution.
  - 133 B still counts: themes such as Powerlevel10k draw their own, and it moves nothing the Guard or the Pilot reads.
  - A report with another terminal's key is never believed, even before the first keyed one, and a new shell gets a new key.
- **Bridge requests** (`src/bridge.ts`). Only a keyed request, the person's own `husk …`, acts at once.
  - Any other `open`, `preview` or `diff` becomes a notification with one button, and nothing happens unless it is pressed.
  - A `notify` shows as "Message in this terminal's output", with control and direction-override characters replaced.
  - Glyph shows one offer per request at a time, and three at most.
  - The plain-text scan is gone.
- **The key goes nowhere.** Text that leaves the terminal (the logs view, AI context, dev-URL detection) loses the keyed reports.
- **Dead commands.** `pty_capture`, `config_location`, `sftp_forget_host_keys` and `delete_file` are gone, with the capture code and the input lock it held. On `main`, only the removed `husk cp` called any of them (`pty_capture`).

**Limits, for the Phase 12 audit.**
- The key guards against displayed text, not local code. Programs the shell runs can read it from the environment, but they could already write anything to the terminal. It stays exported so that a nested or re-executed shell keeps reporting. A program that sends its environment elsewhere, such as ssh with a `SendEnv` wildcard, would hand it on.
- A terminal that never sends a keyed report is believed as before. That covers another shell, an integration that failed to load, and a startup file that `exec`s something else. Output printed before the first prompt is believed too.
- During SSH, a remote shell's own reports count only for its folder and prompt. Its commands are no longer recorded one by one; the SSH command is.
- fish and PowerShell were changed and checked by reading and by the script tests only, because neither is installed here.

**Tests.**
- `shellKey.test.ts` (4) covers reading the key.
- `registry.shellKey.test.ts` (5) runs the real session connection with synthetic reports: forged folder, end, `remote;0` and command line during SSH; another terminal's key; a shell without integration; a bridge request; and a new key after a restart.
- `bridge.test.ts` (+5) covers offers, labelled messages and the offer limits.
- Real zsh and bash run the header and hooks with and without a key (`zshPromptIntegration`, `bashCommandCapture`, `kubeconfigCapture`, `contextCapture`).
- In Rust, `shell_init::shell_keys` (3) checks the key's format, its inheritance and every script's reports.
- 20 mutations, all caught. They cover the key checks, every gate in the registry, the bridge offer and its limits, the filter, a stale key after a restart, each script's key, and the Rust check and removal.
- **Native** (sandbox, real zsh, synthetic folders and hosts).
  - The keyed shell still moves the folder and finishes commands.
  - One command printed an unkeyed folder change to `/private/tmp`, a failed end, an `open` request and the plain text `husk open README.md`. Glyph kept the folder and showed the command running until the shell's own end ("Ready · 5s"). It offered the `open` with a button, and the plain text did nothing (`20-forged-reports-ignored-open-offered.png`).
  - `husk open ../README.md` opened the file at once.
  - An `ssh` stand-in function printed a forged end and `remote;0`. Glyph stayed "Remote: fixture-host" until the function returned (`21-forged-end-cannot-end-ssh.png`).

## 8. Command arguments Tauri never received

**Finding.** Tauri 2 reads a command's arguments by the camelCase form of the Rust parameter names. Any other key is dropped silently, and the parameter takes its default. Seven call sites sent snake_case keys:
- `timeout_secs` to `shell_run_command`, from `gitOutput` in `src/git/client.ts`, `src/workspace/store.ts`, `src/docker/client.ts`, `src/kubernetes/client.ts`, `src/kubernetes/namespaceAccess.ts` and `src/plugins/loader.ts`. Every one ran with the 20-second default, so a Git operation given 120 seconds was stopped at 20.
- `since_offset` in `bgLogs` (`src/jobs/client.ts`). Each poll read the job's log from the start, and the jobs view appended it again every second.
- `home_dir` in `src/shellHistory.ts`, which sent `null` either way.

**The fix (`072c8c6`)** sends `timeoutSecs`, `sinceOffset` and `homeDir`.

**Test.** `src/invokeArguments.test.ts` reads every `#[tauri::command]`'s parameters and every literal `invoke("…", {…})` payload in the renderer, and fails on a key that no parameter reads. It also pins the parameters of `shell_run_command` and `connection_gh_run`. No mismatch remains among the 159 commands, and no command renames its arguments (`rename_all`).

## 9. Command failure notification (CORE refinement)

Operator brief, 2026-12-25. It refines the notification PHASE08C introduced (*Command failure notification (refinement, 2026-12-23)*), in `src/terminal/FailureStrip.tsx`, `FailureStrip.css` and `FailureStrip.test.ts` only (`2ec97d3`). Failure detection, `failureStore`, the command lifecycle, `investigateCommand` and `retryFailure` are unchanged. Evidence is in `design/review/phase11/`, numbered as below.

**Where it sits.** The note floats over the failed pane's bottom-right corner on the Focus Capsule's raised material (`--glyph-capsule`, `--glyph-capsule-edge`, `--glyph-capsule-lift`). It hangs from a zero-height anchor in the workspace's flow and measures the pane's `.xterm-screen` through the terminal handle's existing `getScreenElement()`. So:
- showing, replacing, unfolding, collapsing or dismissing it never changes the terminal's size or its PTY;
- it never covers the docked Ask Glyph panel, and in split panes it sits in the active pane's own corner;
- it follows the corner as panes, the sidebar or the window change size.

**Single line or two lines (the study).** Both presentations were built and compared natively.
- *Single line:* "Command failed", the exit code and the command, then Investigate, Retry, Copy and Dismiss, in one 38 px row (`07`). It suits short commands such as `ls missing-notes`, `cargo test` or `ssh -t host`.
- *Two lines:* the label row with the actions, and the command on a row of its own (`08`, `09`). A long command stays readable instead of being cut to a few characters.
- *Chosen:* both, decided per failure from the text. The note uses one line while the command fits beside the label, the hints and the actions: about 34 characters in a wide pane, fewer with a hint such as "Test failure". Otherwise it uses two. The choice is computed from the text, never from a measurement of the note, so it cannot flicker.

**Hierarchy.** "Command failed" is the one primary label. The exit code is quiet interface text. The command is a faint monospace chip that unfolds the whole command, selectable and with its line breaks. Red is a 2 px rule beside the label row only, never a fill. The failure kind ("Test failure", "Network / DNS") shows in wide panes; "Possible secrets" is an amber tag in every pane. Investigate is the one tinted action; Retry, Copy and Dismiss are equal 28 px icon buttons.

**Narrower panes.** Compact panes (340 to 520 px of terminal) drop the kind, and the summary wraps whole items instead of running under the actions (`18`). Narrow panes (under 340 px) drop Investigate's label and stack three rows: the label, the command on a full row, and the actions (`11`).

**Interaction.**
- One note per pane, replaced by the next failure and never stacked. Earlier failures stay in the terminal's own command history.
- A new failure always arrives folded. The note is keyed by its failure record, so the same command failing twice, even within a millisecond, plays the entry again.
- Typing at the prompt collapses it into a small pill in the same corner, which reopens it (`10`).
- Pointer presses on the note keep the keyboard in the terminal (`mousedown`'s default is prevented); Tab reaches the buttons. Dismiss returns focus to the terminal.
- Hidden characters (controls, zero-width and bidirectional formatting) show as markers in the preview, the unfolded command and Retry's tooltip, so what is shown cannot be disguised.
- Motion: a 160 ms rise in and a 120 ms fade out. With the OS's reduced motion or Glyph's Animations off (the shared `motionEnabled()`), nothing animates and Dismiss is immediate.
- Copy reports "Command and output copied".

**Safety, unchanged.** Investigate opens Ask Glyph with the run and its output attached and a drafted question. Nothing is sent until the person sends it, and the attachments keep their sensitive-content warnings. Retry is always a click and keeps every `retryFailure` check: the current failure, the selected pane, the same terminal, folder and SSH connection, a verified empty prompt, and one line. Glyph never investigates, sends output or retries by itself.

**Native verification.** Glyph Dev sandbox at `e05571c` with this change; Carbon unless stated. Synthetic shell functions stood in for `vitest`, `docker`, a release check that prints a fake password, and `ssh`. The real `ssh` was never run, because it reads the person's own `~/.ssh`. A `TRAPWINCH` hook in the sandbox shell logged every terminal resize.

| Case | Result | Evidence |
|---|---|---|
| Four appearances | Single line, two lines unfolded, possible secrets, the pill and a narrow pane, each in Carbon, Graphite, Pitch Black and Light, switched in the app | `07`–`11` |
| In the window | The note in the failed pane's corner; the status bar stays neutral | `12` |
| Long command | An 83-character `docker compose … migrate` takes its own line; unfolded, the whole command wraps | `08` |
| Split panes (three) | The note follows the active pane, one at a time, and each pane keeps its own failure | `13` |
| Narrow windows | 960 and 720 px. At 720 the side panel overlays the terminal and covers the note's left part, like the terminal's text (an existing layout, PHASE08C `22`); with the panel closed, the note fits | `17` |
| Docked Ask Glyph | Beside the chat the summary wraps, and nothing overlaps | `18` |
| Investigate | Ask Glyph opens with the draft and two attachments, both marked as possibly sensitive. Nothing was sent; focus moved to the message field | `18` |
| Retry | Re-ran `release-check --env staging` in the same pane, leaving one note. With `echo draft` at the prompt it refused: "The terminal already has input…" | `14` |
| Remote session | In the `ssh -t` stand-in, a remote failure gives no note (no shell integration there), and Retry of the earlier local failure is refused, because the terminal's scope changed | `15` |
| Remote exit, unresolved host | Leaving with exit 3 gives a one-line note for `ssh -t …`. An unresolved host gives two lines with "Network / DNS", and Retry re-ran it | `16` |
| Dismiss | Focus returns to the terminal | — |
| PTY | No resize from any note action; the log shows only the window, sidebar and chat changes made on purpose | — |
| Motion | Animations on, at 60 fps: in within about 100 ms (5 frames), a repeated failure in 135 ms, out in 137 ms, the pill in 2 frames. Animations off: every change in one frame | `19` |

**Found natively and fixed** (`06` shows the first four before their fixes):
1. "exit 1" and the command, both monospace, read as one string. The exit code is now interface text and the command a filled chip.
2. Beside the docked chat, "Possible secrets" ran under Investigate. The summary now wraps.
3. In a narrow pane, "Command failed" ran under Investigate's icon. Narrow panes now stack.
4. Sharing a row with the actions in a narrow pane, the command shrank to "v…". It now has a row of its own.
5. The red rule grew with the unfolded command. It now sits beside the label row only.
6. A repeated failure did not play the entry again. The note is now keyed by its record.

**Tests.** `src/terminal/FailureStrip.test.ts` (27, 17 new): the order and type of the summary; the zero-height anchor; the material and tokens, with red only as the rule; the exit code and the chip; wrapping and stacking; the corner and width taken from the failed pane's screen; one line or two from the text; unfolding, and folding for the next failure; a repeated failure within one millisecond; hidden characters; focus; one note per pane; the pill; and Dismiss with motion, with reduced motion and with Animations off.

24 mutations, all caught: the anchor taking space; the note in flow; presses taking focus; bidirectional characters shown raw; the corner's sign; the layout inverted or blind to the hints; the full command staying open; a hard-coded colour; a red fill; reduced motion or Animations off ignored; Retry without a click; the toggle; the pane ignored; the summary not wrapping; a narrow pane keeping two columns, its actions beside the label, or its command beside the label or the actions; the rule on the whole note; the note keyed by time or not keyed; and the unfolded command surviving the next failure.

**Limits.**
- A refusal toast covers part of the note at the window's bottom-right (`14`). Both can be dismissed; toasts are shared app chrome and unchanged here.
- That pointer presses keep the keyboard in the terminal is covered by a test only: the sandbox window is never key, so clicks do not reach it, and it is never activated. Accessibility presses kept the terminal focused.
- The OS's Reduce Motion was not switched, since it is the person's own system setting. Glyph's Animations off takes the same `motionEnabled()` path, and a test covers the media query.
- A remote shell without Glyph's shell integration reports no failures, so only the `ssh` process's own exit gives a note.
- Retry still writes the command with Enter once its checks pass, outside Production Guard. WS-B's review moves it there: `retryFailure` will return "ran", "staged" or false. Only trusted development with a run decision presses Enter; anything else is staged at the verified empty prompt, and the note says so.
- The sandbox came forward by itself a few times during the run, and once macOS moved its window on screen. The cause is not established; nothing in the note calls a window API. The driver returned focus each time, and the motion figures leave those frames out.

## 10. Acceptance projects: what waits for an engine (2026-12-31)

The roadmap's acceptance asks whether essential work gets done without returning to another IDE. It runs five synthetic projects through eleven steps each. Five of those steps are the AI's own work:
- understanding the architecture (2);
- implementing a feature (3) across several files (5);
- resolving the review's findings (9);
- resuming with another coding agent (11).

The only engine this run may use is the sandbox's fixture provider. It replies with fixed text, makes no tool calls and proposes no edits. The engines on this Mac are the operator's own: their signed-in CLIs and keys, whose requests are billable and not authorized for this run. A local model server would be another of the operator's running programs.

**So the projects have not run.** They need one of these, which is the operator's decision:
- an engine authorized for the run, such as an API key with a spending limit, or one signed-in CLI approved for synthetic projects;
- a local model server provided for it.

Until then, this is each step's Glyph side and where it was checked:

| Step | Glyph side | Evidence |
|---|---|---|
| 1 Open the project | Workspace folder, explorer, language servers in trusted folders | PHASE10A §17; partial: clangd in the app, the others through the real-server run |
| 2 Understand its architecture | Code search, symbols and project understanding | PHASE10A §2, §15; needs an engine |
| 3 Request a feature | Task Mode, with provenance | PHASE10A §19; PHASE10C §17 |
| 4 Review the plan | The task's plan, "N of M done" | PHASE10A §19; native with the fixture |
| 5 Modify several files | AI edits as one change, with a checkpoint | PHASE10A §18; tests only, as the fixture proposes no edits |
| 6 Run builds and tests | Terminal commands through the Production Guard | PHASE10C §13; native |
| 7 Investigate failures | The failure notification and attaching output | §9; native |
| 8 Review the changes | Source Control's diff and the AI review | PHASE10B §6–§7 |
| 9 Resolve the findings | *Ask Glyph to fix*, back for review | PHASE10B §6; needs an engine |
| 10 Create a reviewed commit | Commit identity, checkpoints | PHASE10B §3, §10 |
| 11 Resume with another agent | Another engine for the same conversation | PHASE10C §20; needs an engine |

The infrastructure-automation project's guard steps ran natively on synthetic fixtures (PHASE10C §13, steps 1–16).
