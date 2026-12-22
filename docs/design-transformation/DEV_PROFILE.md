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
Obsidian icon. No dev server or port is used, so it does not conflict with a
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
