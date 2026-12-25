# Phase 11: hardening and acceptance

Phase 11 hardens what earlier phases left open and runs the acceptance projects. This document records each part as it lands. The Phase 12 Astra audit reviews it; nothing here declares that audit done.

| Part | Status |
|---|---|
| §1 Per-window command access | Built and verified natively (`31e68a0`, `de80a3d`) |
| §2 Content Security Policy | Built and verified natively (`31e68a0`) |
| §3 Sandbox policy status | Built (evidence aid, sandbox builds only) |
| §7 Terminal output acting through the bridge | `husk cp` removed (`844ec56`), confirmed natively before and after; the other bridge requests still come from output |
| §8 Command arguments Tauri never received | Fixed (`072c8c6`) and guarded by a test |
| Acceptance projects | Not started |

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
| `frame-src` | `https: http://localhost:* http://127.0.0.1:*` | Preview frames |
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
- `img-src` and `frame-src` allow any `https:` origin for Preview. When remote pages move into the browser's isolated child webviews, `frame-src` can narrow.
- The browser commands accept any webview label, including `main`, and a browser page may navigate anywhere. Terminal output, including from remote shells, can open Preview without a click (§7). These belong to the developer browser work (WS-C).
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

**Still open, for the Phase 12 audit.**
- `open`, `preview`, `notify` and `diff` still come from output, including the plain-text scan of the focused pane. Output can open a file in the editor, open Preview at a web address, show a notification or open a diff. None types into a terminal or runs a command, but each lets output act without a click. The developer browser work (WS-C) makes a preview request an offer the person opens. The lasting fix is a per-session secret from the shell integration, so that only Glyph's own `husk` function can make a request.
- `pty_capture` now has no caller. It joins `config_location`, `sftp_forget_host_keys` and `delete_file` as commands nothing calls.
- Only the zsh function ran natively. The bash and fish functions were checked by reading them and by the shell-integration tests (`cargo test shell_init`).

## 8. Command arguments Tauri never received

**Finding.** Tauri 2 reads a command's arguments by the camelCase form of the Rust parameter names. Any other key is dropped silently, and the parameter takes its default. Seven call sites sent snake_case keys:
- `timeout_secs` to `shell_run_command`, from `gitOutput` in `src/git/client.ts`, `src/workspace/store.ts`, `src/docker/client.ts`, `src/kubernetes/client.ts`, `src/kubernetes/namespaceAccess.ts` and `src/plugins/loader.ts`. Every one ran with the 20-second default, so a Git operation given 120 seconds was stopped at 20.
- `since_offset` in `bgLogs` (`src/jobs/client.ts`). Each poll read the job's log from the start, and the jobs view appended it again every second.
- `home_dir` in `src/shellHistory.ts`, which sent `null` either way.

**The fix (`072c8c6`)** sends `timeoutSecs`, `sinceOffset` and `homeDir`.

**Test.** `src/invokeArguments.test.ts` reads every `#[tauri::command]`'s parameters and every literal `invoke("…", {…})` payload in the renderer, and fails on a key that no parameter reads. It also pins the parameters of `shell_run_command` and `connection_gh_run`. No mismatch remains among the 159 commands, and no command renames its arguments (`rename_all`).
