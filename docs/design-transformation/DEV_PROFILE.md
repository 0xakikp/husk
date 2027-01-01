# Glyph development app · isolated profile

Phase 06 deliverable: a launchable Glyph build from the **real production
architecture** (src/, src-tauri/), not the design/native study. Every feature
uses its production implementation. Only the storage location and two outbound
services differ.

## Build and launch (macOS)

From the worktree root:

```sh
scripts/glyph-dev.sh build     # ~80 s warm; first Rust build takes longer
scripts/glyph-dev.sh launch    # opens .glyph-dev/Glyph Dev.app
scripts/glyph-dev.sh run       # build, then launch
scripts/glyph-dev.sh attach    # same app in this terminal, logs on stdout
scripts/glyph-dev.sh status    # paths, build state and running PID
```

Quit with ⌘Q. Re-run `build` after source changes. Tooling resolves from the
worktree or its parent `node_modules` (see [workflow](WORKFLOW.md)).

`build` runs `vite build` with `VITE_GLYPH_DEV_PROFILE=1` into `.glyph-dev/dist`,
then `tauri build --debug --no-bundle` with a generated config overlay
(`.glyph-dev/tauri.dev.json`: frontend path, window title "Glyph", no bundling or
updater artifacts). The debug binary is copied into a wrapper bundle with the
Porcelain icon. No dev server or port is used, so it does not conflict with a
running `pnpm tauri dev` on 1430. `.glyph-dev/` is ignored by Git.

## Isolation contract

| Store | Production | Glyph Dev |
|---|---|---|
| Config, timeline, notes index (`~/.husk`) | real home | `~/.glyph-dev/home/.husk` |
| Tauri app data/config/cache/logs, window state, SFTP known hosts | `~/Library/…/com.akikp.husk` | under `~/.glyph-dev/home/Library` |
| WebKit localStorage/IndexedDB | `~/Library/WebKit/com.akikp.husk` | `~/Library/WebKit/com.akikp.husk.glyph-dev` |
| Keychain / Credential Manager | service `S` | service `glyph-dev.S` (debug builds only) |
| Shell history | `~/.zsh_history` etc. | profile-local, starts empty |
| Updater | checks GitHub feed at launch | disabled; manual check explains why |
| Crash reporting (JS + native) | opt-out consent | always off |

Mechanism: the wrapper launcher exports `HOME=~/.glyph-dev/home` and
`GLYPH_DEV_PROFILE=1`. `dirs::home_dir()` and Tauri's path resolver honor
`HOME`, so every HOME-derived store moves without code changes. The two code
guards are:

- `src-tauri/src/dev_profile.rs` — credential service prefix, active only when
  `cfg!(debug_assertions)` **and** the variable is set. All Keychain access in
  `secrets.rs` goes through one `entry()` constructor. Release builds are
  unaffected.
- `src/devProfile.ts` — build-time flag consumed by `updater.ts` and
  `settings/crashReporting.ts` (`readConsent()` is the single gate for SDK and
  native reporting).

Bundle identifiers, credential service names, storage paths and config schema
of the production app are unchanged. The wrapper's own identifier
(`com.akikp.husk.glyph-dev`) exists only so LaunchServices, the Dock and WebKit
never confuse the dev build with the installed HUSK.

## What the profile shares

The profile home mirrors the real home **by symlink** so the terminal is the
user's actual environment (zsh config, Oh My Zsh, Powerlevel10k, Git config,
SSH, kube, Docker, toolchains, project folders). Never linked: `.husk*`,
`.cache/husk*`, HUSK stores in `Library/{Application Support,Caches,Logs}`,
`Library/{WebKit,HTTPStorages,Cookies,Saved Application State}`, shell and REPL
histories, `.zcompdump*`, `.Trash`.

Consequences to keep in mind:

- The terminal is a real shell with normal privileges. Commands act on real
  files, repositories, clusters and hosts exactly as in any terminal.
- On first launch `~/.husk/config.toml` is **copied** (not linked) so fonts,
  cursor, theme and provider choices match. Later edits stay in the profile.
  Opt out with `GLYPH_DEV_SEED_CONFIG=0` before the first launch. If that config
  points Notes at a vault folder, editing notes in Glyph Dev edits that folder.
- API keys are not copied. Enter a key in Glyph Dev Settings to test API
  providers; it is stored under `glyph-dev.*` in the Keychain.
- Signed-in AI CLIs (Claude Code, Codex, Gemini, Kimi, Copilot) keep their
  credentials in home dotfolders, which are **not linked by default**. To test
  them run `GLYPH_DEV_AI_CLI=1 scripts/glyph-dev.sh prepare-profile` once;
  the links persist. Those CLIs then write their own session files to the real
  folders, as they would from any terminal.
- New top-level entries in the real home are linked at each launch; existing
  profile entries are never replaced.

Reset: quit Glyph Dev, then delete `~/.glyph-dev` and
`~/Library/WebKit/com.akikp.husk.glyph-dev`, and remove Keychain items whose
service starts with `glyph-dev.`. Nothing else needs cleaning.

## Development-mode limitations

- macOS only for the wrapper; other platforms can run
  `src-tauri/target/debug/husk` with the same two environment variables.
- Debug Rust build: slower than release, larger binary, ad-hoc signed. Do not
  use for performance claims beyond relative comparisons.
- macOS may ask for Keychain, Files & Folders or Automation access on first
  use because the dev bundle is a new identity.
- Self-update, signed-upgrade and installer behavior cannot be tested here; see
  [updater](../UPDATER.md).
- The app wrapper hard-codes this worktree path; rebuild after moving it.

## Evidence tooling

`design/phase06/tools/`: `evidence-profile.sh` recreates the neutral evidence profile and relay fixture, `window.swift` locates only the Glyph Dev window,
`capture.sh shot|record` captures it (Screen Recording permission), `drive.sh`
sends keystrokes (Accessibility permission). Captures must not include other
windows or personal data.

Palette and recordings: the command palette shows real system data (clipboard
history, Docker containers) that profile isolation cannot hide. Scope queries
(`files:`) before capturing, keep the window size fixed during region
recordings, and review every frame before committing.

### Phase 07 additions

- `design/phase06b/tools/sb.sh glyph record SECS OUT.mov [FPS]` runs `.glyph-dev/record` (built from `design/phase07/tools/record.swift`): continuous ScreenCaptureKit capture of the sandbox window only, no cursor, never takes focus. It writes frames with their real timestamps and `OUT.timing.json` (frame count, interval percentiles). Do not convert stills into video and present them as motion. Window focus stays with the operator's editor, so focus-dependent states cannot be captured this way.
- `design/phase07/tools/fixture-ai.mjs` is an OpenAI-compatible fixture on 127.0.0.1:1234 (`GLYPH_FIXTURE_CHUNK_MS` sets pacing). Point the production **Local / OpenAI-compatible** provider at `http://127.0.0.1:1234/v1` in the sandbox only. Replies state that they are fixtures. Never configure it in a personal profile or present it as model output.

## Sandbox profile

Phase 06B. Use it for captures, recordings and any automated interaction. It is a separate profile kind, selected at creation time:

```sh
GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch      # creates /private/tmp/glyph-dev-sandbox on first use
GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh status      # shows sandbox state and the Keychain namespace
```

A marker file `glyph-sandbox` in the profile decides the kind. The script refuses to convert an existing personal profile. The location is under `/private/tmp`, so captured paths never contain the account name.

| Surface | Personal dev profile | Sandbox |
|---|---|---|
| Home | Symlinks to the real home | Synthetic, no links into the real home |
| Environment | Inherited | `env -i` allowlist: minimal PATH, USER, LOGNAME, SHELL, TMPDIR, LANG, HOME and profile variables. `SSH_AUTH_SOCK` dropped |
| SSH, kube, Docker, cloud CLIs | Real | Empty `.ssh/config`, empty kubeconfig, `{}` Docker config, `DOCKER_HOST` at a nonexistent socket; AWS, gcloud, Azure and gh config dirs profile-local |
| Git | Real config | `Fixture <fixture@example.invalid>`, `GIT_CONFIG_NOSYSTEM=1` |
| Shell | Real zsh config | Study prompt (`design/native/src/prompt.zsh`) plus a copy of the p10k theme files only |
| Keychain | `glyph-dev.S` | `glyph-dev-sandbox.S` (debug + sandbox only, `dev_profile::current_credential_service`). The synthetic HOME has no login keychain, so keychain calls fail there; `GLYPH_DEV_SANDBOX_KEYSTORE=1` gives the clipboard vault a stand-in key directory at `<profile>/sandbox-keystore` (outside HOME and the app data dir) for native verification |
| Clipboard | System | Profile-local, seeded with "glyph sandbox clipboard" (`GLYPH_DEV_SANDBOX_CLIPBOARD`) |
| Workspace | Real folders | `projects/relay` fixture from `design/phase06/tools/fixture.sh` |
| Signed-in AI CLIs | Linked with `GLYPH_DEV_AI_CLI=1` | None by default. With `GLYPH_DEV_AI_CLI=1` at launch, `prepare-profile` writes `home/.glyph-cli-bin/claude` and `codex` and the launcher puts that folder first on PATH. Each wrapper runs the installed CLI with its own sign-in: Claude Code with the real HOME (its Keychain item follows HOME), Codex with the real `CODEX_HOME` (its tokens rotate when refreshed, so they are never copied). Nothing else in the sandbox changes. A `claude` or `codex` typed in a sandbox terminal is then the real CLI with its real configuration; Glyph's own runs pass the flags that turn its tools, settings, MCP servers and sessions off (`src/ai/claudeCli.ts`, `src/ai/codexCli.ts`). Launching without the opt-in removes the wrappers |

Clipboard isolation has three layers, all inactive in production builds:

1. A Vite alias, active only when `VITE_GLYPH_DEV_PROFILE=1`, maps `@tauri-apps/plugin-clipboard-manager` to `src/clipboard/sandboxClipboard.ts`. That module sends the plugin's exact IPC outside the sandbox and the sandbox commands inside it. The production bundle contains no sandbox code.
2. `navigator.clipboard` is overridden in the sandbox (`src/devProfile.ts`).
3. Capture-phase copy, cut and paste guards route DOM clipboard events through the sandbox store and replay paste with sandbox text.

The Rust commands `dev_sandbox_clipboard_read/write` refuse outside the sandbox.

Other sandbox-only behavior:

- WebKit occlusion detection is turned off, so the window keeps painting while partly covered and window-id captures are real (`keep_rendering_when_occluded`, debug + sandbox only). A window covered entirely still stopped painting and refreshing in one run (PHASE10B §4): keep part of it uncovered, for which `sb.sh frame` takes a position.
- The launcher uses `open -g`, records the frontmost app, and hands focus back when tao activates the sandbox at launch.
- `build` pins `target/debug/husk` by sha256. `assemble_app` refuses a binary from a plain `cargo build`, which would load the dev server URL.

### Driving and capturing

`design/phase06b/tools/`:

- `post.swift` is compiled to `.glyph-dev/post`. It posts keyboard events to one pid with `CGEvent.postToPid` from a private event source. It never uses the HID stream, so the operator's keyboard and other apps are unaffected whatever is frontmost.
- `sb.sh glyph|core key|text|shot|frame` resolves the sandbox pid and refuses it unless `ps -E` shows `GLYPH_DEV_SANDBOX=1`. It captures by window id only, and an exit trap returns focus to the operator's app if the target activated itself.
- `sb.sh glyph focused` (`design/phase08b/tools/ax.swift`, compiled to `.glyph-dev/ax`) prints the element that has keyboard focus: role, names and frame. It reads only. Use it to check where a key moved focus without pressing anything, for example before Return on a menu whose items include *Copy*.

Limits:

- Pid-posted mouse clicks do not land.
- Menu key equivalents such as ⌘, do not reach the menu (use the palette).
- Hover cannot be driven.
- WebKit does not match `:focus` in a window that is not key, and the driver never activates the sandbox, so focus rings do not show in captures. Read focus with `focused` instead.
- Never use `screencapture -R`, which records whatever is on screen.

### Sandbox reset

Quit the sandbox app, then delete:

- `/private/tmp/glyph-dev-sandbox`;
- `~/Library/WebKit/com.akikp.husk.glyph-dev.glyph-dev-sandbox`;
- `~/Library/Caches/com.akikp.husk.glyph-dev.glyph-dev-sandbox`;
- Keychain items whose service starts with `glyph-dev-sandbox.`.

The personal profile reset also needs `~/Library/Caches/com.akikp.husk.glyph-dev*`, because WebKit keeps a cache under the real Library for each wrapper identifier. Production `com.akikp.husk` stores are never touched.
