# Terminal Personalization and First-Launch Experience

Status: requirements recorded during Phase 08A (22 December 2026). The
Phase 08A scope is architecture and the preview surface only. Onboarding,
prompt styles and guided enhancements are built in later phases (see §9).
Nothing here is implemented beyond what "Current state" lists.

Goal: a new user gets a beautiful, working terminal on first launch without
researching shell customization. An experienced user keeps their environment
untouched. Both get every supported Glyph capability.

## Current state (audited, not new work)

| Area | Existing implementation | Notes |
| --- | --- | --- |
| Shell integration | `src-tauri/src/scripts/` — zshrc/zshenv/zprofile/zlogin, bashrc, init.fish, profile.ps1. Emits OSC 7 (cwd) and OSC 133 A/B/C/D (prompt, command start, exit code). User rc files are sourced first. | Already the source of command lifecycle events. Do not duplicate it. |
| Event consumers | `src/terminal/shellCommandMarkers.ts`, `promptTracker.ts`, `commandOutputCapture.ts`, `failureStore.ts`, `contextCapture.ts` | Deduplicate theme-emitted OSC 133. They feed saved fixes, failures and AI context. |
| Login shell | `src-tauri/src/shell.rs` (`user_login_shell`, `SHELL_NAMES`), `shell_init.rs` | Reads the account record and `$SHELL`. |
| Powerlevel10k | `zshrc.zsh` detects a p10k right-prompt `newline` layout and mitigates the zsh resize bug for that session only. | It does not edit `.p10k.zsh`, and the user can opt out. |
| Bundled plugins | zsh-autosuggestions, zsh-syntax-highlighting, fzf key bindings (MIT) | Shipped inside the app. Nothing is downloaded. |
| Fonts | `src/styles/fonts.ts`: family stacks that prefer Nerd Font builds, plus installed-font detection | Iosevka and others are optional. A detected Nerd Font is appended. |
| Tool setup | `src/settings/SetupAssistantDialog.tsx`: detects installed CLI tools (`detectInstalled`) and copies install commands for the user to run. | It never runs commands. Some listed commands pipe a remote script to `sh` (for example mise). Phase 09 must review this against §4. |
| Live preview | `src/settings/studio/StudioTerminal.tsx` (Phase 08A): a real xterm without a PTY, using `terminalOptionsFor()`, the same options builder live terminals use | This is the preview surface prompt styles extend. |

## 1. Environment detection

Detect, read-only:
- the default and installed shells;
- Oh My Zsh, Powerlevel10k and Starship;
- the existing prompt configuration;
- installed terminal fonts and Nerd Fonts;
- git;
- existing shell integrations.

Rules:
- Detection never writes files, never runs a login shell with the user's rc files, and never needs network access.
- It reports facts, such as files present and binaries on `PATH`. It does not guess.
- A detected customized setup is recognized as such and preserved by default.
- Extend `shell.rs`, `detectInstalled` and `fonts.ts` rather than adding a parallel detector.

## 2. First-launch onboarding (Phase 08C)

A short, optional flow, consistent with CORE:
- a restrained brand arrival;
- live terminal previews;
- clear progress;
- full keyboard access;
- reduced-motion support.

Choices:
- **Enhanced (recommended when nothing custom is detected).** Prompt with git branch and status, command spacing, refined type, blinking block cursor, duration, exit status and working directory.
- **Minimal.** Essential information and excellent typography.
- **Existing shell (recommended when a customized setup is detected).** Changes nothing in the shell.

Users can skip it and revisit it later from Settings. Experienced users are never forced through steps. Avoid generic-wizard patterns and marketing copy.

## 3. Terminal Studio (extends Appearance Studio)

Initial style directions, to be named finally later:
- Carbon (spacious, git-aware);
- Powerline (segmented);
- Mono (monochrome);
- Classic;
- Custom (the user's own configuration, untouched).

Live previews cover:
- prompt style, directory, git, duration, exit status and spacing;
- cursor shape, blink and colour;
- typography, size, line height and letter spacing;
- ANSI colours;
- environment and remote indicators.

Architecture decisions recorded in Phase 08A:
- **One preferences system.** New keys go through `validatePreferences` (allowlisted enums and ranges) and the existing native `[preferences]` table. The Studio's draft, preview, apply, cancel and reset model (`studioDraft.ts`, `appearancePreview.ts`) is reused. Do not add a separate store.
- **One preview surface.** `StudioTerminal` renders through `terminalOptionsFor()`. Prompt styles add a sample generator per style that writes styled sample output into the same xterm. Samples stay synthetic, and nothing comes from the user's real history.
- **One application path.** A chosen style reaches real shells through the existing integration scripts. The PTY passes the selection, for example as an environment variable, and the bundled rc layer renders it after the user's rc file, only when the user chose a Glyph style. "Existing shell" and "Custom" set nothing.
- **No placeholder controls.** Prompt-style preferences are added in the phase that implements them, not earlier as settings that do nothing.

## 4. Optional shell enhancements

Candidates to evaluate:
- Oh My Zsh, Powerlevel10k and Starship;
- properly licensed Nerd Fonts;
- plugins, syntax highlighting, autosuggestions and completion.

Explain each in plain language. Before any installation:
- show what will be installed, the files that change, the dependencies and the source;
- get explicit approval;
- back up the affected files;
- provide recovery or uninstall.

Never:
- install silently;
- execute unverified remote scripts;
- overwrite shell configuration without permission.

## 5. Managed prompt (evaluation before building)

Compare:
- an existing mature engine, such as optional Starship;
- shell-specific managed configuration delivered through the existing integration scripts;
- a lightweight Glyph-native prompt.

Criteria:
- shell compatibility;
- startup and runtime cost;
- customization;
- licensing;
- maintenance;
- security;
- offline use;
- integration with OSC 133 and OSC 7 consumers.

Do not build a prompt engine unless the evaluation shows it is needed. Enhanced must work without Oh My Zsh or Powerlevel10k wherever feasible.

## 5a. Glyph Prompt (recorded 22 December 2026)

An optional managed prompt is the concrete product form of §3 and §5. It covers:
- directory, git branch and status;
- duration, exit status, and language or runtime indicators;
- local or remote environment;
- command spacing, multi-line and minimal or rich layouts;
- typography and colour.

It is customised in the Appearance Studio, with the same draft and preview model, and offered in first-launch onboarding.

Rules:
- Choose the architecture after the §5 evaluation of a mature engine, managed configuration and a lightweight native prompt. Do not recreate mature open-source work.
- Powerlevel10k, Oh My Zsh, Starship and custom prompts are preserved. Managed configuration lives only in Glyph's session layer, is isolated and reversible, and never overwrites personal files.
- Sequencing: evaluation in Phase 09; implementation with onboarding (08C) and Phase 10A, coordinated with [COMMAND_CENTER.md](COMMAND_CENTER.md#native-terminal-intelligence-recorded-22-december-2026-during-08b).

## 6. Connected terminal intelligence (Phase 10)

Use only observed shell events (OSC 133 and OSC 7 from the integration layer) for:
- outlines;
- command-to-output navigation;
- exit status, duration, cwd and git context;
- continuation, saved fixes and workflows;
- Ask Glyph, pane-aware AI and error investigation.

Never infer or fabricate lifecycle information. Never send command history or terminal content to AI providers automatically. The existing context review boundary applies.

## 7. Shell independence

Glyph stays fully usable without Oh My Zsh, Powerlevel10k, Starship, Nerd Fonts, Iosevka or third-party plugins. Validate:
- standard zsh, bash and fish;
- PowerShell where supported;
- fallbacks when integration is unavailable.

Core AI, terminal and developer features must not depend on a prompt theme.

## 9. Phase mapping

| Phase | Work |
| --- | --- |
| 08A | This document: requirements, audit of current state, architecture decisions in §3, and the live preview surface (`StudioTerminal`, already shipped). |
| 08C | First-launch onboarding and the guided terminal setup, using §1 detection and §3 previews. |
| 09 | Clean-install validation, shell independence, licensing (fonts and plugins), configuration safety (backups and recovery) and startup performance. Review the Setup Assistant's remote-script commands. |
| 10 | Connect shell lifecycle events to the approved AI and engineering workflows (§6). |
| 12 | Astra audit includes onboarding, prompt customization, shell independence, configuration safety and the clean-install experience. |

## 10. Acceptance

- A new user on a fresh supported system gets a beautiful, functional terminal without researching shell customization.
- An experienced user keeps their environment with no configuration lost.
- Both have the full supported Glyph capability set.
