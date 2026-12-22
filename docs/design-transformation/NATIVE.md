# CORE 04C · Native review gate

Historical baseline only. See [the terminal fidelity checkpoint](FIDELITY.md) for the current build, startup behavior and captures.

[Review board](../../design/review/transformation/index.html) · [Earlier browser study](CORE.md). Local design/transformation, prototype e45459d. No promotion, version bump, remote write or Phase 05.

## Run on this Mac
From this isolated worktree (not the production app), with the existing parent node_modules and cached Rust crates:

    cd /Users/akikp/husk/design-lab.local/design/native
    ../../../node_modules/.bin/vite build
    cargo run --offline --locked

The existing build can also be started directly as target/debug/husk-core-study in that directory. For an independent checkout with deps installed at the repo root use ../../node_modules/.bin/vite instead. Use a debug build; the release profile is deliberately refused. No dev server. Mac only. The study is not bundled or signed for distribution.

**Real shell, not a sandbox.** zsh -dfi starts in a disposable relay directory with a cleared inherited environment, explicit path, no ordinary user startup scripts or saved session. Manual shell commands still have your normal file access. Avoid secrets and real work. The temporary directory and unsaved drafts are not retained after exit. The file list is a fixture; editing uses memory and never changes the PTY files. Chat, tool context, approval and provider choices are synthetic. No real AI, user configuration, production broker or plugins are loaded.

Try Cmd T, Cmd D, click between panes, Focus/Restore, Cmd B, Cmd K. Open the clock/list inspector, mark the prompt, scroll and return. Try a draft in Scratch note and in Ask Husk, switch to the shell, then return. Switch to Task, send sample text and press Stop, or inspect the local guard review. Side by side requires 960px. Compare Geist/Inter and Comfortable/Compact independently in the footer.

## Why this architecture
One isolated debug crate with a unique Tauri identifier and separate Vite root. Imports HUSK's PTY code by path, including write queue, attach/ACK and resize. Same xterm and FitAddon, not a copy of production startup or full terminal registry. Reuses MarkdownText and parseComposerResponseParts; executable actions are never created from content. Tables are fixture markup. Each shell has a stable React key. Hidden terminals keep their PTY; resizing checks element size, animation frame and window resettlement. The browser lab remains independent.

IGNIS 22423c2: EstuaryLayout's damped expansion changes the available field rather than stacking controls over it. EstuaryStyle distinguishes numeric rhythm and labels. In HUSK the rail and project stay anchored; the black canvas meets the active tab, the outline relinquishes width, and a full conversation becomes a side reading column. Keep the command line unanimated. The folded H contracts to three strokes beside state text. Motion is secondary to the words, not a measure of progress.

## Comparison and findings
Before: original HUSK browser build with unavailable native services, not a live desktop baseline. After: real local Tauri WKWebView, no external window chrome. Compared to 04B, the outline is now opt-in and uses real scrollback positions rather than fabricated command history. No direct native production launch: normal startup would hydrate profiles, shell history and providers. No comparative speed claim.

Geist's wider shapes make the workspace name and chat hierarchy easier to distinguish; Inter compact suits denser trees. Default 14px JetBrains Mono at 1.4 terminal line height, compact 1.18; 15px reading text (14 compact), 12px supporting labels. Keep comfortable by default. Compact settings save rows but the composer feels tighter; try them separately. The side column can squeeze a split; wide log and table cases still need user testing.

## Test evidence
TypeScript noEmit, isolated Vite compile, offline Cargo build and 15 Rust PTY tests passed. The final integrated run used WKWebView at devicePixelRatio 1. Measurements from one debug run, not benchmarks:
- 136ms from web navigation time origin to observed prompt (not process launch).
- 1280×790: 110×24 cells; 820×565: 60×16; 1520×910: 133×29. Verified both resizes with stty size. A previous run showed stale large dimensions and timed out capturing frames; added resize/focus recheck and avoided waiting for a new display update on every recording frame.
- 10 xterm input calls to echoed cursor movement: 8–12ms, sampled with 8ms polling. Not hardware keystroke or display latency. 2,000 generated lines to last visible buffer token: 37ms; buffer retained 2,010 lines.
- Tests assert same xterm instance, retained output, palette and chat focus return, note and chat drafts, and cancellation. Native actions driven by React/DOM events, not OS input automation. Screenshots are full WebView resolution. Two actual WK snapshot sequences encoded at 25 fps using capture times; no claim about native frame pacing.
- Reduced motion CSS, visible keyboard focus, labeled controls and modal dialogs. No VoiceOver, full contrast, physical keyboard, IME, true Retina or prolonged load qualification.

To reproduce evidence run target/debug/husk-core-study --capture and do not interact until it exits. Only in this mode it drives the temporary shell with fixture commands, writes WK snapshots under a unique system temp path and prints CORE_OUTPUT and CORE_RESULTS. Pass the path and the single quoted JSON as arguments to node export.cjs to regenerate study media with sips and ffmpeg. Raw TIFF runs consume significant temporary storage. No screen-wide access or capture of unrelated apps.

Scope limitations: not a full terminal manager (two panes per tab; quit to end the study); no production Monaco, SSH, connected model, broker, saving, detached AI or permission flows exercised. The original test suite was not rerun as a full live desktop regression. Review these two experiences before expanding scope.
