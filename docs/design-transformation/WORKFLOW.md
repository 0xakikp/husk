# Reproducing the checkpoint

Use a local terminal in the design worktree. Run blocks one line at a time; stop at any unexpected error. Read [AGENTS](../../AGENTS.md) and [handoff](HANDOFF.md). No chat transcript, hosted design tool or agent-specific API is needed.

## Environment and ownership

```sh
git rev-parse --show-toplevel
git status -sb
git worktree list
git log -6 --oneline
git diff --stat
git diff --cached --stat
node -v
pnpm -v
cargo -V
rustc -V
which ffmpeg sips iconutil
lsof -nP -iTCP:1430 -sTCP:LISTEN
```

No listener means lsof may exit 1. Check 1431 for HMR too. CI pins Node 22 and pnpm 9; local Node 22.23.1, pnpm 11.1.2, Cargo 1.95.0. Use [CI](../../.github/workflows/ci.yml) for platform dependencies. In a **fresh disposable checkout** use `pnpm install --frozen-lockfile` (postinstall copies icons), `cargo fetch --locked --manifest-path src-tauri/Cargo.toml` and on Mac `cargo fetch --locked --manifest-path design/native/Cargo.toml`. The verifier also has its own Cargo.lock. Do not reinstall over the active checkout without need. It resolves JS dependencies from the parent and links material-icon-theme; the commands below use that layout. In a standalone checkout drop one leading ../ from each node_modules path.

## From worktree root

```sh
../node_modules/.bin/tsc --noEmit
../node_modules/.bin/vitest run --reporter=dot
cargo test --manifest-path src-tauri/Cargo.toml --locked --offline -q
node design/preflight/coverage.cjs
node design/preflight/round02.cjs
node design/preflight/updater.cjs
node --test scripts/updates.test.mjs
git diff --check
git status -sb
```

Coverage regenerates the command TSV; review drift. Signature fixtures use only temporary test keys and intentionally log failed verifications. See [updater gates](../UPDATER.md); do not run release.sh. No package lint script. Use typechecks, changed-file formatting checks and diff checks; do not bulk-format production. For a non-destructive frontend build run `mktemp -d` then `../node_modules/.bin/vite build --outDir ABSOLUTE_NEW_DIRECTORY` replacing the placeholder. Only in a disposable checkout run `pnpm build` (rewrites tracked dist and runs bundle budget check). The production commands `pnpm tauri dev` (1430) and `pnpm tauri build --no-bundle` are **not** study commands; defer to authorized, isolated test profiles. Packaging and signed installers follow [release workflow](../../.github/workflows/release.yml) only after approval.

## macOS debug study · no server

```sh
cd design/native
../../../node_modules/.bin/tsc --noEmit
../../../node_modules/.bin/vite build
cargo build --offline --locked
cargo test --offline --locked -q
./target/debug/husk-core-study
```

Quit before another launch. Real shell with normal file privileges, temporary project, display-only preference projection, synthetic AI. See [fidelity](FIDELITY.md) for renderer boundaries. For stills and timed sequences use `./target/debug/husk-core-study --capture`. Leave untouched until exit; allow ample temp space. Check CORE_RESULTS.passed. Run `node export.cjs /path/from/CORE_OUTPUT 'JSON_FROM_CORE_RESULTS'` with only the JSON inside quotes. This replaces tracked study evidence: only export deliberately. Inspect [board](../../design/review/phase05/index.html) in a local browser. Verify cursor/typing, narrow and wide windows, focus return, chat cancellation and outline. Record real keyboard/IME, VoiceOver, reduced motion and Dock observations separately. Do not capture personal windows.

[Asset rebuild](../../design/glyph/README.md): use `npm install --prefix ABSOLUTE_NEW_DIRECTORY @resvg/resvg-js@2.6.2 pngjs@7` in a fresh temporary directory, then from worktree root `NODE_PATH=ABSOLUTE_NEW_DIRECTORY/node_modules node design/glyph/export.cjs`. Compare sizes.tsv and git diff. Decode with `iconutil -c iconset design/glyph/icons/icon.icns -o NEW_PATH/Glyph.iconset`.

## Agent differences

Codex sandbox approvals, patches, viewer and running session IDs do not transfer. Use ordinary Git, editor diffs, terminal commands and local media instead. Both CLI executables were found here; no Claude extension, account, automation, browser driver or OS interaction permission is presumed. Manual fallback: open the HTML and recordings, launch the native debug binary, exercise the same actions in capture.ts, record observed results and limitations. If GUI access is unavailable, ask the operator to verify; never substitute an HTML mock for native evidence. Recheck processes and ports, not prior agent IDs. Stop only your own processes. Update the handoff before yielding.
