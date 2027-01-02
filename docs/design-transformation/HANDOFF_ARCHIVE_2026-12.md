# Handoff archive · the live record up to 2027-01-01 (Glyph 1.0.0 prepared; release later put on hold)

This file keeps the previous live handoff verbatim for its history, decisions and pending items. The current handoff is [HANDOFF.md](HANDOFF.md).

**Interface refinement and the Porcelain icon (operator briefs, 2027-01-01).** The briefs covered:
- visual consistency, and redundant sidebar controls
- Ask Glyph maximize, wallpapers and quick appearance controls
- the Remotes and Source Control sidebars, Glyph Recall, the navigation rail and the Working Set
- the application icon

They refine existing surfaces only: no new subsystem, configuration key or persistence system. UI state stays in the existing localStorage keys.
- **Done:**
  - `652444a` Infrastructure safety (the block below).
  - `ff0acf1` Interface:
    - **Search.** The Command Center, Glyph Recall, Settings and the sidebar filters share one search design. The Cmd+K and Ctrl+R focus outlines were fixed at their shared cause. Recall still inserts a command and never runs it.
    - **Ask Glyph** maximizes and restores in both layouts, from the header, with Escape or from a Restore button in the pane. Drafts are kept and reduced motion is respected.
    - **Wallpapers.** Local images are read off the main thread with a 50 MB limit, and built-in wallpapers have thumbnails. A missing, unsupported, unreadable, damaged or oversized image gets its own plain message. Light stays opaque by design.
    - **Quick Appearance.** The terminal context menu has an Appearance submenu: themes, wallpaper on or off, the wallpapers, choose image, previous, next, random, and the Appearance Studio. The Command Center has the same actions. The status bar shows no theme, so it has no control. AMOLED is Pitch Black.
    - **Remotes and SSH sidebar.** Connecting still needs a click on the row or its menu.
    - **Source Control sidebar.** Nothing is staged, committed, pushed, merged or re-identified automatically.
    - **Navigation rail.**
      - Home comes first, then three groups with a rule between them: Files and Source control; Remotes and Tools; Workflows, Notes and Timeline. Settings stays at the bottom. Tools moved beside Remotes.
      - 40px targets and 20px icons at one stroke weight.
      - Tooltips give the label and a description. The view that ⌘B / Ctrl+B reopens also shows that shortcut.
    - **Shared sidebar rows.** One set of tokens for row radius, hover, selection fill and ink, and Git colours, used by Files, Source Control, Remotes, Timeline, Notes, Workflows and the tools. Pitch Black's tree override is gone, so its selected name uses the accent like the other sidebars.
    - **Working Set.**
      - A heading with an icon and a count.
      - Pinned, Open, Changed and Recent, plus notes and conversations, each collapse on their own.
      - Accessible tooltips give the full name and relative path.
      - The path detail shows only in comfortable density.
      - The Git and pin columns have a fixed width, so hovering never moves a name.
      - The boundary with Files can be dragged, moved with the arrow keys, Home or End, and reset with a double-click.
    - **Files header.** The duplicate "Collapse sidebar" button is gone. The title-bar toggle, ⌘B / Ctrl+B and the rail still hide and restore the sidebar. No other sidebar header had a duplicate; their buttons act on their own panel.
    - **Notes.** Pinned, recent and search-result rows are buttons, so the keyboard reaches them. Before, only the tree and Vault Lens rows were reachable.
  - `ac1c97f` **Porcelain application icon** (approved for 1.0.0).
    - The Direction F symbol in near-black on a white plate, with a hairline edge and the ≤32 px variant with opened counters.
    - Exported over every platform icon with the same names, dimensions, ICNS representations and ICO frames.
    - The in-app logo stays the theme-aware `currentColor` mark.
    - `design/glyph/finishes` records the exploration, and the Obsidian plate remains as the Round 02 original.
  - `e7fc330` Fixes from the native pass:
    - **Wallpapers show behind the terminal in the dark themes.** The Glyph shell's opaque workspace fills had covered every wallpaper since the shell arrived (`044c94a`), although the terminal turns transparent for one. Light stays opaque.
    - **Studio wallpaper cards** are toggle buttons again for assistive technology. Each carried `role="listitem"`, which replaced its button role.
    - **The rail's change badge is removed.** It was never connected to any Git state, so it could never show.
    - **`scripts/glyph-dev.sh`** returns focus by process ID. An unbundled `tauri dev` binary can't be activated by bundle ID, and activating a bundle ID could launch an installed app.
- **Verified:**
  - tsc clean.
  - Full Vitest on the final code: 477 files passed and 1 skipped; 7,638 tests passed and 10 skipped. The earlier run had one failure: a test pinned the old list of secret reasons, and it was corrected.
  - `cargo test --lib`: 365 passed. The startup bundle check passes.
  - **Icons.** Every canvas keeps its size and a transparent corner, with a face within 2 px of the previous icon. iconutil extracts all ten ICNS representations, and the ICO keeps six 32-bit frames. `releaseIdentity.test.ts` pins the staged copies, and the development bundle carries the same ICNS.
  - **Native pass**, in the sandbox profile's debug build with fixtures only:
    - **Wallpapers.**
      - ⌘⇧B moved through a folder's PNG, JPEG and WebP images and skipped a `.heic`.
      - A damaged PNG, a 53 MB PNG, a missing saved image and a `.heic` each gave their own "Wallpaper could not be shown" message, with an Appearance link.
      - After the fix, a wallpaper shows in Carbon, Graphite and Pitch Black, stays hidden in Light, and returns after a restart.
      - In the Appearance Studio, a keyboard change to Image opacity previewed 30% without saving, Cancel restored 60%, and Apply saved a built-in wallpaper.
    - **Appearance controls.** The Command Center lists the four themes, with the current one marked, and the wallpaper actions. The terminal context menu's Appearance submenu shows the themes, wallpapers, Choose image, Previous, Next (⌘⇧B), Random and the Studio. Each applied its choice.
    - **Sidebar and rail.**
      - The rail's groups and rules.
      - Files' header, with only its options menu.
      - ⌘B and the title-bar toggle hide and restore the sidebar.
      - The Working Set's groups, counts and Git column.
      - Selected rows in all four appearances.
    - **Ask Glyph.** Maximize hid the rail, sidebar and tabs. "Restore workspace layout" and Escape brought them back.
    - **Cleanup.** The sandbox's appearance settings were restored byte for byte, and no process is left.
- **Not verified:**
  - Tooltips that need hovering, because the driver can't hover.
  - Notes rows natively, because the sandbox vault has no notes; tests cover them.
  - The Tailscale and pod-log search fields natively, because there is no tailnet or cluster in the sandbox.
  - Windows and Linux rendering by hand.
  - The Dock itself, because the driver captures windows only.
- **Known:**
  - Tree rows keep native `title` tooltips.
  - A wallpaper also shows in the gaps around the workspace well, as it did in HUSK.
  - Staging the icons restarted a `tauri dev` session running from this worktree, because its watcher includes `src-tauri/icons`.
- **Next action:** the consolidated release approval: rename the repository, fast-forward main, tag v1.0.0, and publish after checks.

**Infrastructure safety and readiness (operator brief, 2027-01-01).** This was a focused verification before 1.0.0, not a feature phase. Synthetic fixtures only: a fake `docker` CLI in the sandbox profile, fake kubectl/Helm outputs in tests, and no real cluster, daemon, SSH host or cloud account. Verdict: ready for 1.0.0 with the corrections below. No release-blocking defect remains open in the reviewed scope, and the limitations are listed and stated in the product wherever they apply.
- **Corrected:**
  - **Docker.**
    - Every read and action runs under `--context=<name>`, and the panel's target is re-resolved on each refresh.
    - Actions use the full 64-character ID.
    - Stop, Start and Remove confirm with the context, endpoint, effect and protection badge; Cancel has focus.
    - Before running, Glyph re-inspects the context's endpoint and the container's ID and state. It refuses with "Docker context X now points at Y, not Z. Nothing ran." when either changed.
    - The explicit `default` context counts as this computer only while the terminal exports no `DOCKER_HOST`.
    - `inspect` of containers, images, services, secrets, configs, volumes and plugins, and `compose config`/`convert`, are treated as secret-bearing reads.
    - Remote contexts are polled every 20 seconds instead of 5.
  - **Kubernetes.** Context and namespace switches settle for 300 ms before loading. Pod logs refresh only while visible. Ingress resource backends are shown as such, and the dead `useContext` and `getResourceYaml` helpers were removed.
  - **Production Guard.**
    - A terminal without Glyph's shell integration is "not proved" for where it runs. It still gets its folder and host assignments, so Protected still blocks, and it asks for approval.
    - The SSH "Runs on" fact is marked unverified: it is the typed host name.
    - Policy, onboarding and descriptions say the classification reads command text and is a safeguard, not a guarantee.
  - **Sensitive data.**
    - Ask Glyph's `workspace.read` refuses credential files, logs, exports, dumps and databases before reading.
    - The secret scanner adds assigned secrets, `sk_live_`/`rk_live_` keys, GitLab and Vault tokens, and Kubernetes Secret manifests.
    - SSH passwords and passphrases are no longer stored: saved legacy values are removed on load, and SSH asks in the terminal.
    - The Tailscale API key stays in memory, is never returned to the webview, and uses a 15-second client timeout.
  - **Tunnels.** `StrictHostKeyChecking=yes` replaces accept-new. An SSH failure is kept and shown ("Tunnel stopped: …"), with plain-language host-key messages.
  - **Polling.** The terminal bar's Git poll pauses while the window is hidden.
- **Verified:** tsc clean. Guard, broker and scanner: 15 files, 1,907 passed. Remote and remotes: 14 files, 159 passed. The 44 affected files: 2,435 passed. Native tests for port forwarding and Tailscale: 6 passed. Native Docker checks against the fake CLI in the sandbox profile: the context header, reads by full ID under `--context`, the Stop confirmation text and its badge, Cancel (nothing ran), and the refusal when the context was repointed during confirmation (the calls log shows no `stop`). In the consolidated pass, against the same fake CLI:
  - Stop, under a daemon that refuses actions: Glyph re-resolved the context, re-inspected the container by full ID, then ran `stop` with the full ID under `--context`. It showed "Docker action failed" with the CLI's reason.
  - Remove: the same sequence, and the refreshed list dropped the container.
  - A stopped daemon: "Could not refresh Docker. The list below may be out of date. Refresh before opening a resource."
  - A hung daemon (only daemon calls delayed, by 20 s): the same banner, which appeared about 19 s after the refresh, with "Docker did not answer within 15 seconds." in Details.
  - Changing the current context outside Glyph moved the header and every read to the new context on the next refresh.
  - Stage logs put `docker --context staging-fixture logs --tail 500 -f 'api'` at the prompt without running it.
- **Limitations (documented, not blocking):**
  - Command classification reads text: it is a safeguard, not a security boundary.
  - AI command-line tools keep their own permission settings.
  - Podman connections can't be assigned protection, and `podman-compose` maps to the Docker context.
  - Kubernetes pins the context name, not the API server.
  - Secret values are fetched into the webview for the redacted view.
  - Logs are fetched by pod name.
  - Kubernetes read-only is an allowlist Glyph applies to its own kubectl calls (both runners); it limits what Glyph runs, not what the credentials allow, and terminal commands are outside it.
  - Suggest sends the visible terminal output without a preview.
  - Crash reporting is opt-in since `299166c`; chat history has no retention limit.
  - Remote files are reached through the exact target label (`[user@]host[:port][ via jump]`); an ssh command with `-F`, most `-o` options or a control socket gives a remote terminal with no file target, by design.
  - The fake Docker CLI ignores `DOCKER_HOST` precedence; Glyph leaves that precedence to Docker's own `context inspect`.
  - Staged commands name the container, not its ID: the user reviews and runs them.
  - A `docker` command that hangs on `--version`, such as a broken shim, is reported as "Docker not found".

**Pre-release visual refinement (operator briefs, 2027-01-01).** Three focused briefs came before the release approval: Glyph Home, Ask Glyph's conversation design and the Settings Studio. They refine existing surfaces only. No feature, subsystem, setting, configuration key or storage write was added; outside `src/home`, `src/settings`, `src/ai`, `src/terminal`, `src/shell` and `src/onboarding`, only `src/App.tsx` changed.
- **Done:**
  - `ce69bc5` Home. While Home is open, the sidebar shows the CORE context again: Workspaces (with Open a folder), Connections and Saved workflows, in place of the project's file tree. The workspace views stay mounted underneath, hidden and inert, so Files keeps its expanded folders, scroll position and Git badges and comes back unchanged. A rail click leaves Home for that view. When the sidebar is hidden or the window is compact, the page shows the same three columns itself. On the page: a larger greeting; Continue Working as the dominant card; shell previews built from each pane's real state (title, place, last command or "Sensitive command hidden", outcome or state, age, and for a restored shell that it opens fresh in the saved folder); Radix tooltips instead of native titles; no separators; and the arrival stagger on the existing motion tokens, zero under reduced motion.
  - `13fd240` Ask Glyph, in the full window, docked and detached. The user's message is a rounded surface on the right, with no YOU label or side rule ("You" stays for screen readers) and a foot row with its time, Copy and Reuse. Replies stay open. Glyph leads each one, followed by the preset and, until the saved trace names it, the model. The trace, approvals and context provenance are unchanged. Markdown, inline code and code blocks are refined, long lines wrap, and streaming keeps the author line. History rows use an outlined chat icon at 18px, with the terminal and age as a second line; the docked menu is 288px wide.
  - `56a96c7` Settings Studio. Stronger titles and navigation, grouped surfaces only where they help, and fewer rules. Controls and preview sit side by side from 1040px of content and stack below that. The previews reuse what exists: the Appearance Studio, a live terminal preview, a Monaco preview with the editor's own options (a parity test pins them to `EditorArea`), language server availability, provider status and permissions, account and CLI state, the storage and retention Glyph actually has, and About Glyph's version and build. Apply, Cancel, Reset, search, keyboard navigation, reduced motion and the hidden workspace sidebar behave as before. The native pass found two defects, fixed in the same commit: the Default model selector showed the list's first entry when the configured model came from elsewhere, such as a local server; and Privacy's clipboard summary said "This launch only" while Saved was chosen, without saying that the encrypted store could not open.
- **Verified:** tsc clean. Targeted Vitest over the touched areas (home, shell, sidebar, ai, terminal, settings, onboarding, window commands, styles, components, editor, header, command palette): 264 files, 3,545 passed, 2 skipped. The source-reading App tests (15 files) and style tests (8 files) pass. After the native fixes: 72 files, 763 passed, plus the ModelsFile and PrivacyFile tests. The startup-bundle check passes (entry 273.8 KB, app 922.3 KB, no preloads). Native, in the macOS sandbox profile (one build, one rebuild for the fixes):
  - Home at 1440, 1060 and 780 wide and compact, and Files' state across a Home round trip;
  - every Settings page, including the live terminal and Monaco previews (Check for updates was not pressed);
  - Ask Glyph in the full window, docked (one message to the local fixture engine, no model involved) and detached;
  - all three surfaces in Carbon, Graphite, Pitch Black and Light, and compact at 800×660.

  The sandbox was set back to Carbon and quit, with no process left.
- **Not verified:** tooltips, because the driver can't hover; Windows and Linux rendering by hand; a real provider in the refined conversation.
- **Known:** the detached window doesn't show the assistant preset. The preset beside Glyph is the one active now, as before this change; a finished reply's model comes from its saved trace. Reply actions still use native titles. General and a few other Settings pages have no preview by design, because there is nothing real to show.
- **Next action:** the Final release block's, unchanged. Main fast-forwards to the head of `design/transformation` (see the two blocks above for the commits after `56a96c7`).

**Final release (operator brief, 2027-01-01).** The operator accepted the Phase 12 checkpoint (`60c9c30`) and made the separate Astra audit optional: a focused release-readiness check replaces it. Release preparation is authorized. Merging into main, renaming the repository, tagging and publishing wait for one consolidated approval. No further mandatory audit phase.
- **Done:**
  - `8c14d1a`: new installations open in Carbon; a profile saved without a valid dark surface keeps Graphite, and explicit choices stay.
  - `ccb8e7f`: Glyph's name, icons (design/glyph Direction F Obsidian) and visible text. HUSK's identities stay, pinned by `src/releaseIdentity.test.ts`: identifier `com.akikp.husk`, the `husk` executable, keychain services, `~/.husk`, the MSI upgrade code derived from "husk", `Conflicts`/`Replaces`/`Obsoletes: husk` for the Linux packages, the updater key, and the endpoints (glyph first, husk kept).
  - `9ba864f`: version 1.0.0 in all four files.
  - `922ec6f`: the README, `docs/release-notes/1.0.0.md`, the user guides, [UPDATER.md](../UPDATER.md), and [the migration preflight and order](GLYPH_REPOSITORY_MIGRATION.md).
  - `1ed2541`, `33b0395`, `50ad63b`, `5d4b1f5`: the suites pass on Windows runners and in any time zone. The branch had never run CI on Windows or Linux (Checks runs only for pull requests and main). These failures were in the tests: a Home fixture at midnight UTC, source-reading tests on a CRLF checkout, Git fixtures on the runner's short temp path and Windows paths, a file name Windows forbids, a hook Git for Windows doesn't run, slow process starts, and POSIX-only paths in three native tests.
  - `89daffa`: the one product defect the runs found. On Windows, a local preview refused every file URL in its own folder (a verbatim `\\?\` path compared with a plain one), so moving an open preview to another page failed closed. Fixed for Windows only; other platforms are unchanged.
- **Verified:** full regression at `922ec6f`: tsc clean; Vitest 464 files, 7,466 passed, 10 skipped; Rust 362 passed; the coverage, version, updater and updates checks and the diff check pass. Mutation checks: four on the Carbon rule and two on the identity test, all caught. CI validation (the Release workflow dispatched on this branch, so only `validate` runs; `packages` and `draft` were skipped, and nothing was built for release or published): four runs failed as above; run 53085486180 at `5d4b1f5` passes on all three platforms, with TypeScript, the startup-bundle check, Vitest (macOS 7,466 passed, Linux 7,435, Windows 7,406; the rest skipped by platform) and Rust (362, 358, 305). Native, in the macOS sandbox profile: `scripts/glyph-dev.sh build` compiles 1.0.0 and still produces `target/debug/husk`; the app starts, About Glyph shows 1.0.0 with no HUSK text, a new terminal runs `husk help` with Glyph's wording, and ⌘Q quits with no process left. After the fixes, the full Rust suite passes locally (362) and the changed frontend tests pass in UTC.
- **Not verified:**
  - the Windows and Linux installers by hand;
  - a live in-app update from an installed HUSK 0.8;
  - that the signing secret matches the shipped public key (only the draft's signature check proves this);
  - Gemini CLI, Kimi Code, live API providers, LM Studio and Ollama;
  - real GitHub pull request operations.
- **Known and documented:** the NSIS setup.exe installs Glyph beside an existing HUSK; `.deb` and `.rpm` installs don't update in the app; the installers aren't code-signed or notarized; the naming conflicts in the migration record have no legal clearance; on Windows, the check for unsaved editor files before removing a Git worktree compares `/` paths and may miss them (in the release notes).
- **Next action:** the operator's consolidated approval, then the order in GLYPH_REPOSITORY_MIGRATION.md: rename, fast-forward main, tag `v1.0.0`, verify the draft, set the notes, publish, then check both manifest addresses. The parent checkout's local `main` and its uncommitted Home work are untouched. Pulling main there later collides with its untracked `src/home/`, so set that work aside first.
- **Processes:** none left running.


**Authorization (operator, 2026-12-23):** continuous autonomous development through Phases 08B → 08C → 09 → 10A → 10B → 10C → 10D → 11 without routine review stops. Stop at the Phase 12 independent Astra audit gate (prepare evidence only; never mark it complete). Phase 13 (repository migration, public release) stays unauthorized. Security boundaries are unchanged: no push, release, repo or parent-checkout rename, version change, installed-app change, real clipboard history, real dotfiles, real Git/SSH config, production infrastructure, credential exposure, automatic external sign-in, unauthorized billable AI requests, remote install scripts or destructive migrations. Blocked items are documented and skipped, never faked. Decisions needing the operator go in **Pending decisions** below.

**Extended authorization (operator, 2026-12-24, while away):** continue autonomously from the actual state through Phase 11: the rest of 10A, 10B (including repository awareness and multi-account identity), 10C, 10D, the outstanding design requirements (CORE fidelity in all four appearances, tab sizing and overflow, Ask Glyph library and parity, Context Bar, Beautiful Logs, Task Mode and approvals, quit protection) and Phase 11 validation on isolated representative projects. Make reasonable, reversible decisions within the roadmap, document blockers and continue. Keep committing and pushing verified checkpoints to `origin/design/transformation`, updating this handoff before each push. Maintain a consolidated return-review package and a hands-on acceptance checklist by feature throughout. The same boundaries apply, plus: no change to repository visibility or licensing. Stop at the Phase 12 gate without declaring the audit complete; no Phase 13, merge, rename or publishing without explicit approval.

**Phase 12 audit: corrections done (operator briefs, 2026-12-31).** The record is [PHASE12_AUDIT.md](PHASE12_AUDIT.md): findings by severity, the native pass, acceptance on a synthetic project, and the readiness verdict.
- **Integrated:** the operator's four refinements (geometry, the Session outline, Home with the first run, the conversation sidebar). The workers' branches `ws/home`, `ws/ask` and `ws/outline` are merged, and their worktrees removed.
- **Where:** `design/transformation`, pushed. The full regression in PHASE12_AUDIT §4 ran at `d055622`; the commits after it change documentation only.
- **Waiting on the operator:** the release decision, which covers the version bump, the release notes for r4-5 and r4-8, the merge and the tag. Phase 13 stays unauthorized.

**Phase 12 gate (2026-12-31).** Development stops here for the independent Astra audit. The audit is not declared complete: it is Astra's.
- **Done:** P0 items 1–3; the pull request brief (PHASE10B §13–§18, against a mocked provider); 10C (PHASE10C §13–§20); 10D (PHASE10D §1–§2, PHASE10D_BROWSER); Phase 11's hardening (PHASE11 §1–§9).
- **Not done, and why:** Phase 11's acceptance projects need an engine authorized for the run (PHASE11 §10). The native checks under *Outstanding native interaction checks* need a real pointer, an unlocked screen, or an engine beyond the fixture. Phase 10E has no brief. Real-remote GitHub verification has no authorized test account.
- **For the operator:** the pending decisions and the P2 deferrals below.
- **Where:** `design/transformation`, pushed, with the last full regression below. Nothing was merged, released, renamed, versioned or published.

**Final sprint (operator brief 2026-12-30): feature freeze.** Only the approved roadmap is finished; nothing new is added. One worker runs beside the lead (swap 20.3 of 21.5 GB in use, 30 GB of disk free). The integrated worktrees `context`, `harden` and `identity` were removed; their branches stay.
- **P0, security and release blockers:**
  1. ~~The Production Guard core (WS-B, `ws/guard`)~~ **integrated 2026-12-30**: fast-forwarded to `804c52d` (34 commits) after the lead's review, with its coverage row (`f0e456c`), and pushed. Both review rounds' findings are fixed, except M3 (write-then-run), a documented limit (PHASE10C §15–§16). PHASE10C §13's native steps 1–16 were run by the lead on the sandbox build (2026-12-30): all pass, three after fixes found there (a workflow approval after a new prompt, typed steps in Production protected, and *Attach anyway* reaching other chats), with the limits listed there. The failure note's Retry goes through the Guard, and says when it only typed the command at the prompt (`0abe1a0`).
  2. ~~Developer browser security (WS-C, `ws/browser`)~~ **integrated 2026-12-30**: fast-forwarded to `6d5ce9a` after the lead's review and a security review of the stream. Its native checks were completed on 2026-12-31 (PHASE10D_BROWSER §10), with four fixes found on the way. Fixed from that review: channel messages delivered only to their own webview (Tauri 2.11.5's channel fetch has no permission check), each preview's data kept in memory, local pages served through a checked `glyph-preview` scheme under a content policy that keeps them off the network, restored addresses without query or tokens, and `frame-src 'none'`. The native checks (PHASE10D_BROWSER §10) are partly run: three more problems found there are fixed in `4b23324`; rows 5, 6, 9 and 10 need a second run, and rows 14–18 and the four appearances remain, because the screen locked.
  3. ~~Bridge requests from output, and the dead commands~~ **done 2026-12-30**. Wider than first found: every shell-integration report was forgeable (folder, command end, SSH, command line, context). Each shell now has a key; reports without it are ignored once the shell has reported with it, and other bridge requests are offered with a button. The four dead commands are gone (PHASE11 §7, PRODUCTION_GUARD A8; verified natively).
- **P1, approved functionality:**
  - ~~the rest of the pull request brief~~ done: creating (PHASE10B §15), checking out in an isolated worktree (§16), and conversations on the code (§17: a comment on a line, replies, resolving), each verified natively against a mocked provider. Real-remote verification stays open: there is no authorized test account;
  - 10C: ~~task provenance and the repository check~~ done 2026-12-31 (PHASE10C §17; verified natively the same day); ~~MCP on demand with bound approvals~~ done 2026-12-31 (PHASE10C §18, tests only); ~~external agents refused in protected environments~~ done 2026-12-31 (§19, tests only); ~~agent orchestration~~ done 2026-12-31 as a scoped core (§20, tests only): what each engine can do, and tasks across worktrees in the Tab Navigator, with the rest proposed below as deferrals; ~~AI pull request review~~ done 2026-12-31 (PHASE10B §18, tests only): the head that was read, and findings drafted as line comments, published only through the usual confirmation;
  - 10D: the developer browser (WS-C), and ~~verified Kubernetes, cloud and Terraform facts~~ done 2026-12-31 for the terminal's cloud and Terraform selections (PHASE10D §2, tests only); checking the names with a provider is proposed below as a deferral;
  - Phase 11's acceptance projects, on synthetic fixtures: **not run**, because their AI steps need an engine authorized for the run (PHASE11 §10; a pending decision below);
  - the real-pointer native checks listed below.
- **Phase 10E** (local model management, installation, integrity verification, benchmarking) is named in the sprint brief, but no scope or approval for it is recorded in this repository: not in the roadmap, the phase documents or the history. It has not started. Model installation downloads and runs third-party code, so it needs the operator's 10E brief.
- **P2, proposed deferrals for the operator's review:**
  - tab grouping (already deferred);
  - running the fish and PowerShell emitters natively;
  - the second "Check again" button;
  - LFS clean filters during Glyph's status read;
  - earlier tools reappearing after SSH only when used or pinned;
  - the Pilot giving the local folder over SSH;
  - remote Diagnose in an interactive SSH session;
  - Escape in the keyboard shortcuts, Diff and Cloud Sync dialogs, which close only with × or the backdrop and leave the keyboard behind them;
  - a Pilot card stating its review reason three times (the step, a line and the card);
  - checking a cloud profile's account with its provider in the review (PHASE10D §2): it needs network use behind an explicit action, which Settings → Connections owns;
  - agent orchestration beyond its core (PHASE10C §20): one action for a task in a new worktree, handoffs and comparisons, review agents that start on their own, usage and cost per task, and a workspace for tasks. Each is a new surface or a new automatic AI path, which the feature freeze holds back.

  Each SSH Pilot step already waits for approval on a card that names the host.

**Now:**
- Phase 11 hardening is done: per-window command access and a strict content security policy, verified natively in the main, Settings and Ask windows ([PHASE11.md](PHASE11.md) §1–§4, `31e68a0`, `de80a3d`). The acceptance projects have not run: their AI steps need an authorized engine (§10).
- **Terminal output could run commands** (critical, found 2026-12-25): the bridge's `husk cp`, triggered by anything a terminal displayed, typed a command line into the shell. Confirmed natively, removed (`844ec56`) and confirmed again; every other report the shell integration prints could be forged by output too; since 2026-12-30 each shell has a key and Glyph believes only keyed reports once it has seen one (PHASE11 §7, PRODUCTION_GUARD A8). Seven call sites sent arguments Tauri ignored, among them Git timeouts; fixed and test-guarded (PHASE11 §8, `072c8c6`).
- The command failure notification is refined in the CORE material (operator brief 2026-12-25): a floating note in one line or two, stacked in narrow panes and keyed by its failure. It is verified natively in four appearances, in split panes, narrow windows, beside the docked chat and in a remote session ([PHASE11.md](PHASE11.md) §9, `2ec97d3`).
- 10D's local cloud, Terraform and Python context is integrated from `ws/context`, and the Context Bar shows it: AWS, Google Cloud, Terraform, Azure, Oracle Cloud, virtualenvs and Conda, each with where it came from and never as signed in. Verified natively in four appearances with synthetic configuration ([PHASE10D.md](PHASE10D.md) §1, `b915b08`, `fbf017f`).
- The Git Identity Manager (WS-A) is integrated and verified natively in four appearances: several gh accounts, labels, one per repository, and the account each push and request uses ([PHASE10B.md](PHASE10B.md) §12).
- Pull request review actions (stage 2, 2026-12-30) are built and verified natively against a mocked provider. Comment, approve, request changes, request reviewers and merge each go through a confirmation that names the account, the repository, the head commit and the exact text. One typed native command, `connection_gh_pr_act`, runs as a named account from `/`. It reads the head again first, and a merge carries `--match-head-commit`. Real-remote verification needs an authorized test account ([PHASE10B.md](PHASE10B.md) §14).
- Creating regular and draft pull requests (2026-12-30) is built and verified natively against a mocked provider. It is offered only for a branch GitHub has, in the same repository, with nothing to push or pull. The folder is read again just before one typed native command, `connection_gh_pr_create`, runs `gh pr create` as a named account from `/`. gh cannot bind the head commit; [PHASE10B.md](PHASE10B.md) §15 states that limit.
- Conversations on the code (2026-12-30) are built and verified natively against a mocked provider ([PHASE10B.md](PHASE10B.md) §17). *Discussion* lists them, and *Files* places each under its line, on its side. A reply, a resolution and a comment on a line each go through the composer's confirmation. A native command reads them with one fixed GraphQL query, from outside the repository. Before a reply or a resolution, Glyph reads the conversation again and publishes nothing if it changed. A comment on a line names the head the person reviewed.
- Checking a pull request out in its own worktree (2026-12-30) is built, tested against real Git and verified natively. It checks out only the head the person read, from `refs/pull/N/head`. Every Git step runs with hooks, fsmonitor and submodules off: real Git ran a husky-style pull request's own hooks without these options. The folder leaves language-server trust before its files exist, through a new main-window-only command, `lsp_trust_exclude`. Only trusting the folder itself overrides that ([PHASE10B.md](PHASE10B.md) §16).
- The native pull request experience's first stage is built and verified natively in four appearances, against a fake gh with synthetic pull requests. It is a read-only workspace, opened from the Command Center or Source Control and read as the repository's account, with filters, the page, checks, changes side by side, and untrusted text kept inert. Seven problems found natively are fixed ([PHASE10B.md](PHASE10B.md) §13, `5169d79` and its verification commit). Stage 2, the review actions, waits for the operator's choice between mocks and a test account.
- Writer: Claude Code. A fresh session took over on 2026-12-23 after the previous one stopped at its spending limit partway through the language-server work. It recovered that work from the uncommitted tree, audited it and finished it (PHASE10A §17). Branch `design/transformation` in the `design-lab.local` worktree inside the parent checkout (`$HOME/husk/design-lab.local` on the operator's machine). Open this folder directly, not its parent. Read the [shared rules](../../AGENTS.md) first.
- Phase 10A is complete ([PHASE10A.md](PHASE10A.md) §1–20). Phase 10B is in progress ([PHASE10B.md](PHASE10B.md)): §1 audit, §2 Glyph's Git no longer inherits another repository's environment, §3 checkpoints with selective restore and undo, §4 worktrees (list, add, open in a terminal, remove after reviewing the ignored files Git deletes, clean up), §5 conflict actions (use one side for a file; abort a stopped merge, rebase, cherry-pick or revert; each after a checkpoint), §6 AI review of the staged, uncommitted or outgoing change (only findings that quote the change are shown; fixes go to Ask Glyph unsent) with AI-drafted commit subjects, §7 the same review of one commit, this branch against another, a loaded pull request's branch and code selected in the editor, §8 asking before Push or Publish sends commits to a remote's recorded default branch or a branch named for the repository, §9 one wording for branch, detached HEAD, changes and upstream on every surface, with a linked-worktree mark, §10 the commit author Git would record, with where it comes from, signing, remotes and the problems Git would hit, and corrections asked for (Source Control, Connections and the Command Center), and §11 the repositories in a workspace folder that is not one, listed from folder reads alone, with every Git view reading the one opened. §3–§11 were verified natively; §2 by tests, one of them against a real repository. 08B, 08C and 09 are complete; operator refinements landed in 08C during 10A (below).

**Done in 08B since the partial checkpoint:**
- Input ownership and focus safety (62a8d3b), keyboard width separator (684c766, 7bdebc9), tab ARIA (19d26a7), AX driver (9d122ad, b7ba9ce).
- Clipboard encryption at rest with verified migration (f49cd67), shared Clear confirmation (c17cf18), coverage map (071bdfe). Evidence: `design/review/phase08b/clipboard/README.md`.
- Per-conversation provider/model and conversation scopes (235e3be): `src/ai/conversationModel.ts`, `src/ai/conversationScope.ts`, optional `scope`/`model` on `AiSession`, derived on restore (ids, history, drafts, tasks unchanged). Footer picker is per conversation; provider switch with history asks first; "Make default" is explicit; pinned conversations ignore default changes.
- Pane conversations and scope-grouped navigation (9ce5c56): registry publishes the focused pane's persisted key (`getActiveTerminalPane`); pane chats refuse other panes' output.
- Settings → Connections (9a66c0e): `src-tauri/src/connections.rs` (allowlisted, read-only discovery), `src/connections/connectionModel.ts` (multi-account model), `src/settings/files/ConnectionsFile.tsx`. `disabledConnections` pref hides a connection from pickers without signing out.
- Roadmap records: About page redesign for 08C (87e468e); Linux Secret Service/GNOME Keyring/KWallet for 09; clipboard vault items for Astra.

**Phase 08B: complete** at the checkpoint commit that follows 25a6664 (see `git log`). Summary, defects found natively and limits: [PHASE08B.md](PHASE08B.md); evidence: `design/review/phase08b/completion/README.md`.

**Phase 08C: complete** (status, decisions, follow-ups and the Remember this fix removal: [PHASE08C.md](PHASE08C.md); evidence: `design/review/phase08c/README.md`).

**Phase 09: complete**; capability matrix: [CAPABILITY_MATRIX.md](CAPABILITY_MATRIX.md). ([PHASE09.md](PHASE09.md); evidence `design/review/phase09/`). Commits e7339d0 → b773a9f: shortcut conflicts; third-party notices and licence check; keychain service restriction; MCP approval gate, environment allowlist and result bound; shell integration no longer writes `~/.gitconfig` or deletes history; bash reported the previous command (fixed, verified in bash 5.2); integration-file race on restore (fixed, verified natively); bracketed, sanitised paste; one-line guard for Run/Insert/autocomplete; crash-report scrubbing; gh/git lookups bounded; PowerShell exit status. Regression after b773a9f: tsc clean; Vitest 345 files / 4,375 passed / 2 skipped; Rust 232; preflight, updater, notices `--check` and diff check pass.

**Phase 10A so far** ([PHASE10A.md](PHASE10A.md); evidence `design/review/phase10a/`):
- One suggestion engine with Command Composer specs (df3fc59).
- Native workspace search for AI (85e0cd5).
- Glyph Recall outcomes, workspace and frequency (9ae7d92).
- Reply budget for edit access (4e7d259).
- Failed command blocks (dd147d7, empty-output fix in 5b59dbb).
- Reopen Closed Terminal with bounded live retention (faa3e13).
- Language servers in trusted folders (PHASE10A §17):
  - 24 adapters cover the 26 requested languages.
  - Verified against real servers: TypeScript, both through typescript-language-server and through TypeScript 7's own `tsc --lsp`; Python (Pyright); Go (gopls); Rust (rust-analyzer); and C (clangd).
  - Kotlin (JetBrains) is experimental. The other adapters are unverified and say so in Settings.
  - Native check in the sandbox with clangd (§17 Native verification): trust, diagnostics, a reviewed three-file rename with Undo, restart and quit. It found that clangd's index goes stale after a reviewed rename; such one-file renames are now reviewed with a note.
- AI edits applied as one change (PHASE10A §18): *apply all* writes a chat's local edits all or nothing through the §17 native changeset, which can now also create and remove files. Undo restores the set the same way.
- Task Mode plan (PHASE10A §19): the AI keeps a checklist plan that the task card shows as "N of M done", saved with the task. The list is bounded and scrolls to the next step, and replies draw checklists with marks. Checked natively against the fixture, through a restart and an updated plan.
- Command block actions (PHASE10A §20): Copy and Ask on the command picker's rows, bounded to 2,000 rows and 64 KiB, using redacted labels. Investigate and Ask now also attach to a detached chat window, which before only came forward and silently dropped the output. Checked natively, except Copy, which would have replaced the operator's clipboard.

**Operator refinements in 08C during 10A:**
- Command failure notification (4389009, d318429).
- Context Bar targeted evolution (5b59dbb; PHASE08C §Context Bar).

**Next:**
- Phase 10A is complete with §20 (checkpoint commit after 107aaad, a4d6f73 and the plan and block-action commit). Operator review of 10A is still open under the autonomous run.
- 10B, remaining:
  - Repository awareness (roadmap §5b): the confirmation before publishing (PHASE10B §8), one wording on every surface, the upstream state in the status bar's tooltip and menu, and the linked-worktree mark (PHASE10B §9) are done. The repository identity check is built in 10C with task provenance, because it compares a repository with the one a task or approval recorded (PHASE10C §17).
  - Multi-account identity: the commit identity is done (PHASE10B §10). GitHub multi-account support is approved (2026-12-24) as the Git Identity Manager, with everyday switching outside Settings (Approved decisions below). It follows Focus Mode.
  - Native pull request and code review experience (approved brief, 2026-12-24): after the Git Identity Manager; navigation, the workspace and review actions in 10B, AI-assisted review in 10C.
  - Multiple repositories per workspace: done (PHASE10B §11). Seen there: nothing can pin a project root now, since `src/header/WorkspacePath.tsx` is no longer mounted; roots pinned before still apply.
- Return-review package and hands-on acceptance checklist (extended authorization): [RETURN_REVIEW.md](RETURN_REVIEW.md) and [ACCEPTANCE.md](ACCEPTANCE.md), first written after the §7 checkpoint from an inventory checked against the phase documents. Update both at each checkpoint.
- Tab management and overflow (operator briefs, 2026-12-23; accepted as an intermediate checkpoint 2026-12-24): [TAB_MANAGEMENT.md](TAB_MANAGEMENT.md).
  - Built: the unsaved-text fix (§2), relaxed sizing (§3), continuity (§4), one visual order with indicators and overflow (§5), the Tab Navigator (§6), and Close Others and Close to the Right (§7).
  - Verified natively in four appearances, at 3 to 50 tabs and at 1000 and 760 px. The exceptions, verified by tests, are listed in §11.
  - Grouping is deferred.
- True terminal Focus Mode (operator brief, 2026-12-24): **the behaviour is done** ([FOCUS_MODE.md](FOCUS_MODE.md)). It is presentation only, keeps the splits, uses ⌘⇧Enter and never takes Escape. Each pane gets one PTY resize per transition, and AI replies and drafts carry on. It was verified natively; §4 lists what remains for tests only.
  - Verifying it found and fixed two older defects: unfocused split panes were never fitted (since `4722970`), and the Command Center left the keyboard nowhere after commands that do not move focus.
  - Follow-ups: a new shell now starts at its pane's measured size, so zsh's `%` mark no longer shows above a restored pane's first prompt (FOCUS_MODE §5; a split pane in a background tab still starts at 80×24). Panes under 20 columns keep their last grid (the scrollback guard).
- Focus Mode's look (three operator briefs, 2026-12-24: the visual refinement, the Focus Capsule and the capsule's surface): **done** ([FOCUS_MODE.md](FOCUS_MODE.md) §6).
  - **Direction study:** B, the Floating Navigator, was chosen over A Stealth and C Pure Terminal. C's hidden navigation was dropped when the capsule became always visible.
  - **Material study:** A, a soft elevated solid, was chosen over B, translucent glass, and C, a minimal layered material. It is 37 px, on the header's centre line, and its materials are CORE tokens.
  - **Verified natively:**
    - all four appearances, at 1440 and 760 px;
    - a 50-character title and 21 to 33 tabs;
    - the anchored navigator, with one resize per pane per transition and none from the navigator;
    - Animations off.
  - **Found and fixed:** with motion off, closing the Command Center or the Tab Navigator left the keyboard nowhere. Its return, from the behaviour checkpoint, never ran because the host removes the palette as it closes.
  - **Sandbox state:** the stress pass renamed the split tab and opened 24 tabs, which were then closed. The split tab's title is back to "relay" but now pinned as a rename, because the app cannot undo a rename.
- Production Guard (mandatory, 2026-12-24): the read-only audit and its six interim fixes are **done** ([PRODUCTION_GUARD.md](PRODUCTION_GUARD.md) §7):
  - every Pilot step over SSH waits for approval, on a card that names the host, the folder the remote shell reported and the provider;
  - follow-up keeps the conversation's pinned provider;
  - Explain holds sensitive output for review, and Suggest leaves a sensitive terminal tail out and says so;
  - auto-apply sends hook, build, CI, infrastructure, credential and dependency files to review;
  - the active terminal follows keyboard focus by any route.

  42 mutations caught. Verified natively: Explain, Suggest and the active pane, against the fixture's request log (evidence `production-guard/01–04`).
  - **Limits:** remote Diagnose cannot start in an interactive SSH session ("Terminal is busy"), so no Pilot step reaches an SSH host today and the SSH card is verified by tests only. Closing Suggest leaves the keyboard nowhere. The follow-up provider and auto-apply are verified by tests only. The rest lands in 10C, 10D and 11.
- Then, in order:
  - the Git Identity Manager (approved 2026-12-24);
  - the native pull request experience;
  - 10C, with Production Guard enforcement;
  - 10D, with its verified target information;
  - Phase 11;
  - stop at the Phase 12 gate.

**Approved decisions (operator, 2026-12-23, after the 10A checkpoint):**
- **Reopen Closed Terminal:**
  - Ctrl+Shift+T on Windows/Linux, subject to conflict testing.
  - Keep the 2-minute default and the alternatives.
  - Evaluate restoring a closed split pane to its original position, with a new tab as fallback.
  - Keep live recovery distinct from fresh-shell reconstruction.
  - Surface retained sessions in the existing activity experience where appropriate.
- **Quit protection:** confirm before quitting would end active commands, coding agents, jobs or retained background terminals.
  - Use observed process state, and distinguish local processes from remote jobs that may continue.
  - No prompt for idle sessions; the safe default is keep working; never silently end important work.
- **Context Bar:**
  - Custom pin ordering is approved (built: PHASE10A §13). Keep workspace pins, global defaults, provenance, fitting and all integrations.
  - Advanced AWS/Azure/GCP/OCI/Terraform/Python/Conda resolution stays in 10D.
- **AI output budget (built, PHASE10A §13–14):** adaptive defaults of 4,096, 8,192 and 16,384; detailed technical questions qualify without code; an optional Reply length preference (Concise, Adaptive or Extended); provider and model limits and cost wording kept.
- **Quit protection status (confirmed 2026-12-23):** implemented (PHASE10A §8) for running commands, coding agents, unexited jobs, retained terminals, streaming replies and remote sessions. On macOS, Dock Quit, logout, restart and Apple Event quit are now protected too (PHASE10A §8, `quit_hook.rs`), verified with an Apple Event. Still to do for Astra: a real Dock click and a real logout. Windows and Linux end-of-session remain a documented limitation.
- Original requirement: AI output budget: decouple from edit permission. Evaluate provider-, model- and task-aware budgets, including long read-only reviews and architecture analysis, with cost controls and provider limits kept.

- **Language servers (approved architecture, recovery brief 2026-12-23):**
  - Approved: a custom bridge rather than Monaco's bundled client, covering TypeScript, JavaScript, Rust, Kotlin, Python, Go, Java, C, C++, C#, Swift, PHP, Ruby, Lua, Bash, HTML, CSS, JSON, YAML, Terraform, Dockerfile, SQL, Vue, Svelte, Dart and Zig, with custom servers.
  - Rules: never install servers or run them in untrusted folders; keep Monaco's workers and the declaration index as fallbacks; keep verified and experimental adapters apart.
  - Built in PHASE10A §17. It supersedes the §15 pending decision.

**Approved decisions (operator, 2026-12-24):**
- **Tab management** is accepted as an intermediate checkpoint. Keep the Tab Navigator and its recent-first order, and keep the default Command Center results as they were. No close action in the navigator for now. Close Others and Close to the Right go in the tab's menu and respect unsaved files, running commands, agents and terminal retention. Relaxed sizing, horizontal scrolling and overflow are confirmed. Grouping is deferred unless real use shows a need.
- **Multi-account GitHub is approved:** the Git Identity Manager, inside the existing Connections and Source Control architecture (roadmap, Multi-account developer identity). It supersedes the pending decision from PHASE10B §10.
  - It supports several accounts at once, personal and organisation identities, and per-repository assignments with optional workspace defaults.
  - Switching is explicit, and the author, email, SSH and HTTPS transport and signing identity are each shown.
  - API authentication, author identity and transport credentials stay distinct.
  - It never silently switches the global `gh` account, never overwrites global Git config or personal SSH config, and never exposes credentials.
  - **Everyday switching without Settings:**
    - the place to switch: an account selector in Source Control's repository header, Command Center actions, the Context Bar's Git details, and the commit and push review surfaces;
    - Settings → Connections only adds, authenticates, removes and manages accounts;
    - switching one identity never changes the others or an unrelated repository.
- **Native pull request and code review experience** (roadmap item of the same name): PR navigation, a CORE review workspace, review actions shown with the effective account, AI-assisted review bound to revisions, and isolated worktree checkout.
  - It extends `GitReviewPanel` and Source Control after an audit. There is no second Git client, and a provider adapter leaves room for GitLab.
  - Nothing is approved, commented or merged automatically.
  - Real-remote verification needs an authorized test account, which this run does not have, so it is recorded as blocked. Mocked-provider tests are labelled as such.
- **Focus Mode** is done (2026-12-24): the behaviour, and its look, the Focus Capsule. The Production Guard interim fixes are done too. Next are the rest of 10B, 10C, 10D and Phase 11, stopping at the Phase 12 gate.
- **Production Guard and AI execution safety** (mandatory security requirement; roadmap item of the same name):
  - an environment policy for every AI-originated or automated action: production protected, reviewed execution or trusted development;
  - conservative behaviour for unclassified infrastructure;
  - protection assigned explicitly by workspace, SSH host, Kubernetes context or cloud profile, never inferred from a name alone;
  - an execution review that labels what is unverified, with approvals bound to the command, target and environment;
  - command classification as a supplementary safeguard only;
  - no claim to constrain an external agent without enforceable isolation;
  - no automatic transmission of production data to AI providers;
  - manual terminal use left alone;
  - synthetic fixtures only.

  The read-only audit and the interim fixes are done: [PRODUCTION_GUARD.md](PRODUCTION_GUARD.md). Enforcement belongs to 10C, verified target information to 10D and validation to 11, and Phase 12 makes it a mandatory security gate. No release until the boundaries and limitations are documented.

**Recorded requirements (2026-12-23, see roadmap):**
- Ask Glyph major visual fidelity pass, with response provenance redesigned through progressive disclosure and parity in the detached window (in progress, 10A).
- Theme identity and visual parity across Graphite, Carbon, AMOLED and Light: CORE for every appearance (PHASE10A §10); terminal ANSI and cursor, Monaco and Settings (§12); Logs (§14). Remaining: Task Mode in each appearance (needs a live supervised task), the raw semantic status colours and the hover interactions (§12).
- **Public push authorized (operator, 2026-12-23):** pushing `design/transformation` to the public `0xakikp/husk` repository is approved, and no private backup is needed. Do not ask again. Unreleased Glyph branding and the migration plan may be public.
  - Before each push: run the relevant regression tests, scan the new commits for secrets and personal data, and visually check any new screenshots or recordings.
  - Never push to `main`, force-push, merge, rename the repository, bump versions, tag releases or publish.
  - Personal absolute paths in docs are replaced with relative paths or `$HOME`.
- Professional Git experience folded into 10B and 10C (roadmap §5a). Release-architecture option (private source, public releases) documented only.
- Continuous repository awareness folded into 10B and 10C (roadmap §5b): extend the existing indicators with no new polling; per-task repository, branch and worktree provenance; stale approvals invalidated on a branch or worktree change; safeguards for important branches and unexpected repository identity; never infer protection, authentication or sync status without evidence.
- Workspace sidebar and Working Set refinement: first pass done (PHASE10A §11), with before-and-after native captures in all four themes.
- Theme identity parity and the remaining Ask Glyph items: two-line titles, pinned conversations, workspace grouping evaluation, the Latest-response overlap, recordings and three-surface parity.

**Outstanding native interaction checks (not satisfied by unit tests; carry into Astra):**
Synthetic pointer events from the sandbox helper do not reach the webview, so these were verified by tests only. Each needs a real-pointer native check:
- Hover-revealed Ask Glyph reply actions and chat-list row actions.
- Expanding Details inside the detached Ask Glyph window.
- Hover-revealed Pin and Unpin in the Working Set.
- Detached-window Save note, which was driven indirectly; confirm the Vault capture opens from a real click.
- Task Mode card and task strip in all four appearances (warning tone, field material, accent rule). Both need a live supervised task; only Logs was checked natively.
- System quit: Dock menu Quit with a running command, and logout or restart with a running command (expect macOS's "Glyph interrupted logout" after Keep working).
- Settings sidebar yield: watch the reveal motion when leaving Settings, and that a scrolled long file tree keeps its scroll position (PHASE10A §16).
- Language servers: the status bar notice raised by a real server's error, and tooltips on pointer hover (PHASE10A §17).
- Context Bar pin reordering: Move left and Move right in a pinned entry's popover, and Alt+↑/↓ in the menu. The Radix menu and submenus did not open from synthetic keys, so this was verified by tests only.
- AI edits as one change (PHASE10A §18): *apply all* with a provider that proposes edits to several files, and Undo of the set. The sandbox fixture proposes no edits, so this was verified by tests only.
- Command picker Copy (PHASE10A §20): not pressed natively, so as not to replace the operator's clipboard.
- Developer browser (PHASE10D_BROWSER §10): ⌘W in a preview's own window (the session never makes Glyph active, so the close button was pressed), ⌘. on a page slow enough to stop, a drag of the side column's seam, and rows 1, 4, 7, 12 and 13 in each appearance.
- MCP approvals (PHASE10C §18): queue a fixture server's call, change an argument in Settings, then approve. Expect a refusal, with no process started. The AI fixture makes no tool calls, so this was verified by tests only.
- Signed-in CLIs (PHASE10C §19): with a stand-in CLI that is certain to be the one found, send in a Production protected workspace (expect the refusal and no process), then elsewhere, and read the environment the stand-in received. Not run, because all four real CLIs are installed.
- AI review of a pull request's head (PHASE10B §18): with §16's fixture, *Review with AI…* opens Source Control's review at the head read; after a push behind Glyph's back it refuses with nothing sent. Press *Review with AI* only with the fixture provider, then *Draft a comment on #N…*: the comment opens on its line with the finding's text, and publishes only to the fake gh. Tests only so far.
- Engines and tasks (PHASE10C §20): Settings → Models for Codex and for an API provider shows `[in_glyph]`; with terminals in two worktrees and a task started in one with the fixture provider, `tabs:` then "task" finds it with its engine. Tests only.
- Cloud and Terraform selections in the review (PHASE10D §2): with a synthetic profile selected in the terminal and assigned Production protected, a proposed plain `aws` command is blocked, and unassigned it asks. Run nothing.

**Pending decisions (operator):**
- An engine for Phase 11's acceptance projects (PHASE11 §10): an API key with a spending limit, a signed-in CLI approved for synthetic projects, or a local model server. The fixture provider cannot do their AI steps.
- Home surface: this branch has no Home; the parent checkout holds uncommitted `src/home/` work that is preserved and not merged. Decide whether it becomes Home.
- A synthetic legacy saved fix (`fixture-fix-1`) remains in the sandbox wrapper's WebKit storage as evidence; remove it with the sandbox profile when no longer needed.
- Linux saved clipboard history and Linux secrets: Secret Service support is blocked on crates and a Linux build (PHASE09 §9); Saved behaves like This launch there, and secrets stay in the 0600 file.
- Windows/Linux Ctrl chords in the terminal; `SSH_AUTH_SOCK` for MCP servers; Recall reading a shell's custom `HISTFILE` (PHASE09 §8).
- Pane conversations bind to the pane's persisted history key; if a layout is reset, the conversation remains listed under "Elsewhere".
- Claude Code sign-in on macOS is reported as "Installed" (sign-in not checked) because it lives in the Keychain, which Glyph does not query.
- Production Guard: in Production protected, workflows offer no Run, even ones the person wrote; each step can be typed at the prompt, unrun (PHASE10C §16). The alternative is an explicit approval for each run.

**Checkpoints:** Phase 06 af29835…2069533 · 06B to 3987cb9 · 07 25d86da…b87dc39 · 08A to b305846 · 08B a0a1c21…53db057 · 08C 77df4f5 → latest `git log`.

**Launch for review:**
- Sandbox: `GLYPH_DEV_SANDBOX=1 scripts/glyph-dev.sh launch` (add `GLYPH_DEV_SANDBOX_KEYSTORE=1` to use the stand-in clipboard key; the synthetic HOME has no keychain).
- Personal dev profile: `scripts/glyph-dev.sh run`.
- Contract and resets: [DEV_PROFILE.md](DEV_PROFILE.md).

**Evidence (latest runs, 08B completion):**
- tsc clean; Vitest 342 files / 4,376 passed / 2 skipped; Rust 225; coverage 68 rows / 150 refs / 139 commands; round02, updater, updates.test, diff check pass.
- Native sandbox pass with the local AI fixture: `design/review/phase08b/completion/` (20 shots), `recordings/task-mode-fixture.mov`.

**Automation:**
- Local AI fixture for sandbox evidence: `GLYPH_FIXTURE_CHUNK_MS=40 node design/phase07/tools/fixture-ai.mjs 1234` (127.0.0.1 only; no tool calls). A detached window is captured by its own id after checking that its owner pid is the sandbox process.
- Sandbox only, through `design/phase06b/tools/sb.sh`: pid-targeted keys, window-id shots, `record`, and AX verbs (`press|focus|menu|find|names`, label `"AXRole::Name"`). Never use region capture. `focus "AXTextField::<name>"`, then `text`, types into any field; Backspace is key 51. A Radix menu trigger (for example `AXPopUpButton::Terminal status details and preferences`) ignores `press`, because Radix opens on pointer-down; `focus` it, then Return (key 36).
- ⌘⇧T reopens the last closed terminal (focuses the terminal when none); ⌘⇧L toggles the chat; Settings via `press "AXCheckBox::Settings"`, then `focus "Search settings"`.
- `sb.sh glyph focused` prints the element with keyboard focus, read only: check where a key moved focus before pressing Return. Focus rings never show in captures, because the sandbox window is never key. A tab's menu opens from the keyboard: `focus "AXRadioButton::<tab>"`, then Shift+F10 (key 109 with shift).

**Processes:** this session starts and quits the sandbox Glyph Dev. Language servers it starts end with it; the operator's own editors and their servers are left alone. The parent checkout's `pnpm tauri dev` and `/Applications/husk.app` belong to the operator and are left alone.

**Parent work:** main 821c07c keeps uncommitted Home, jobs, settings, header, vitals/storage and work/ changes, untouched. Expect merges in lib.rs (08B adds `clipboard_guard`, `clipboard_vault`, `connections`), App.tsx, GeneralFile.tsx, AppHeader.

**Next action** (final sprint, P0 first; classification at the top):
- P0 items 1 and 3 are done, and Production Guard's native checks are done (PHASE10C §13, evidence `design/review/production-guard/` 05–22).
- WS-C (P0 item 2) is integrated and its native checks are done (PHASE10D_BROWSER §10, 2026-12-31). The sandbox's browser fixtures are deleted, and the integrated `browser` and `guard` worktrees are removed; their branches stay.
- Then P1, in the order listed. The pull request brief is done (PHASE10B §13–§17), and so are 10C's task provenance and the repository check (PHASE10C §17, verified natively), MCP on demand with bound approvals (§18), and signed-in CLIs refused in protected environments (§19), and 10D's cloud and Terraform selections in the review (PHASE10D §2), and the AI review of a pull request's head with its findings drafted as line comments (PHASE10B §18), and agent orchestration's core (PHASE10C §20). Phase 11's acceptance projects wait for an authorized engine (PHASE11 §10). The real-pointer native checks need Glyph in front and the real pointer, which this run does not take from the operator's Mac, so they are carried to the audit.
- Phase 10E waits for the operator's brief.
- Stopped at the Phase 12 gate (2026-12-31).

**Parallel development** below is the live record.

Last full regression (agent orchestration's core, 2026-12-31, at the Phase 12 gate):
- Vitest: 453 files (452 passed, 1 skipped) / 7,158 tests passed / 10 skipped, with two workers. Two earlier runs under heavy load from other programs (load average 23–68) timed out tests in files this work does not touch; with longer timeouts they passed, except two shell tests that keep their own 4-second limit, and the run above, at normal load, passed whole. Eight of the skipped are the real-server harness, which runs only with `GLYPH_LSP_SERVERS`.
- tsc clean; Rust 359.
- Coverage: 68 rows / 149 refs / 169 commands.
- round02, updater, updates.test and the diff check pass.

**Parallel development** (operator brief 2026-12-24; this is the live record):
- **Resources at the start:** 32 GB of RAM, but swap nearly full and 14 GB compressed; the disk 95% full (22 GB free); other applications running. Hence at most two implementation workers, in source-only worktrees that share the parent checkout's `node_modules`, running targeted tests only. Rust and app builds, the full regression and native verification stay with the lead, one at a time.
- **Method:** each worker gets a sibling worktree, `design-lab.<stream>.local` (ignored by the parent checkout's `*.local` rule), on its own branch `ws/<stream>` from the latest design/transformation, with an explicit list of files it owns. Workers commit on their branch and never push. The lead reviews each branch, merges it into design/transformation, runs the combined regression, verifies natively and pushes. Read-only agents map and review.
- **Plan** (from a read-only map of the remaining queue, 2026-12-24):
  - **Wave 1 (running):** WS-A and WS-B below.
  - **Wave 2:** the native pull request experience, after WS-A, since it shows WS-A's effective account. In parallel, 10C task provenance and the repository check, plus the Guard's boundary work, after WS-B: MCP on demand with bound approvals, the external CLI agents' environment and their refusal in protected environments, and remote file operations.
  - **Wave 3:** 10D's verified Kubernetes, cloud and Terraform facts, in parallel with agent orchestration and the AI pull request review.
  - **Then:** Phase 11's acceptance projects (its CSP and per-window command scoping are done, PHASE11), the Phase 12 evidence, and stop.
- **Lead-owned, never given to a worker:**
  - `src/terminal/registry.ts`, `src/Terminal.tsx`, `src/styles/*`, `src/settings/SettingsPage*`, `src/shell/*` (except the browser and preview parts WS-C owns, below);
  - the Cargo files, `tauri.conf.json`, `capabilities/*` (except WS-C's additive browser grants), `build.rs`;
  - the shared docs (HANDOFF, RETURN_REVIEW, ACCEPTANCE, ROADMAP, PRODUCTION_GUARD);
  - every merge, full regression, native check and push.
  - `src/git/client.ts`'s status read: done 2026-12-25, Glyph's own `git status` runs with `core.fsmonitor` and hooks off, as PRODUCTION_GUARD §5 decided (PHASE10B §11).
- **Active workstreams (wave 1, from `5620eb9`):**
  - **WS-A, the Git Identity Manager:** worktree `design-lab.identity.local`, branch `ws/identity`.
    - Owns: `src/connections/*`, Connections in Settings, Source Control's identity, review, publish and Issues files, the GitHub calls in `src/git/client.ts`, a new `src/git/githubCli.ts`, the Context Bar (`TerminalBottomBar`), the Command Center entries in `App.tsx` and `command-palette/{useLauncherItems,sources}`, `src-tauri/src/connections.rs` with its handler lines in `lib.rs`, and PHASE10B §12.
    - Lead's decision: gh's own multi-account store, chosen per process. Glyph reads the assigned account's token natively and gives it only to that gh process as `GH_TOKEN`; the token is never shown. Glyph never changes gh's active account: sign-in, switch and sign-out are staged for the user to run.
  - **WS-B, the Production Guard enforcement core (renderer):** worktree `design-lab.guard.local`, branch `ws/guard`.
    - Owns: a new `src/guard/`, the terminal execution paths A1–A4 (the composer, Suggest, the Pilot, workflows), the target binding (`ai/terminalTarget`, `terminalContext`), auto-apply, Settings › Permissions, preferences and settings search, `App.css`, and a new PHASE10C.
    - Lead's decisions: local workspaces stay trusted development. An unassigned SSH host, Kubernetes context, cloud profile or Terraform workspace gets reviewed execution at minimum. Names never set protection. Kubernetes, cloud and Terraform facts are labelled unverified until 10D.
  - **Rules for both:** targeted Vitest and tsc only; Rust only `cargo check` and filtered tests through the lead's target directory, so cargo's lock serializes them; no app builds, sandbox, real `gh` or infrastructure CLIs; commits on their branch only.
- **Completed:**
  - the shell spawn-size follow-up, by the lead (`5620eb9`);
  - the Phase 11 hardening, by the lead (`31e68a0`, `de80a3d`, PHASE11);
  - **WS-A, the Git Identity Manager**: `ws/identity` at `09a65f6`, fast-forwarded. The lead added the host check, the Settings grants, the header and line fixes, Enterprise Server review status and Issues, and the wording fixes (`73bd9ba`, `0dbe5f8` and the checkpoint after them). The bridge fix (`844ec56`) and the argument fix (`072c8c6`) came out of its native check. Every native step in PHASE10B §12 passes, in four appearances.
  - the command failure notification refinement, by the lead (operator brief 2026-12-25; `2ec97d3`, PHASE11 §9). Its Retry goes through the Guard since WS-B's integration, and says when it only typed the command (`0abe1a0`).
  - `ws/context`, 10D's local cloud, Terraform and Python context (`8be17a0`), picked onto the branch as `b915b08`; the lead wired the Context Bar (`fbf017f`) and verified it natively (PHASE10D §1).
  - the native pull request experience, stage 1, by the lead (`5169d79` and its verification commit, PHASE10B §13), verified natively in four appearances.
  - **WS-B, the Production Guard core**: `ws/guard` fast-forwarded to `804c52d` (34 commits on `71b4a57`) after the lead reviewed `guard_paths.rs` and the integration surfaces (the assist dialogs, terminal holds, the composer's chip, *Type at prompt*). Pushed with the coverage row (`f0e456c`).
  - pull request stage 2, by the lead: review actions, creating, checking out and conversations on the code (PHASE10B §14–§17).
- **Provider limit (2026-12-25):** both workers stopped at the account's 5-hour usage limit, with their work saved. Since then one worker runs at a time beside the lead.
- **WS-B returned** (2026-12-25): `ws/guard` at `92bd089`, 8 commits on `0dbe5f8` (PHASE10C). Its report gives targeted tests, one full run, a clean tsc, 96 mutation checks (all caught) and no Rust. One test outside its list changed (`RunbooksDialog.test.ts`). An independent read-only security review found 5 high, 5 medium and 5 low findings, none critical. Among them: paths the protection never sees (built from variables, `$HOME`, globs or `~user`, or past the 64th); zsh read by bash's rules; commands that plant code (pager and path variables, `git config` fsmonitor or pager, crontab, launchctl) counted only as changes; "read-only" programs that run commands or write files (`rg --pre`, `bat --pager`, `curl -o`, `find -fprint`); a direct Run that writes to whichever terminal is selected when its review returns; folder matching without resolving links; and ssh targets set by options. WS-B is fixing them on `ws/guard`. The lead's decisions sent with them: installing a named package (`npm`, `pnpm`, `yarn` or `bun` with `add` or `install <name>`; `pip`, `pip3` or `uv pip install <name>`) becomes unknown, while project scripts, tests and `make` stay runnable in trusted development as its intended narrow automation, documented along with the rule that a folder with no assignment is trusted development; `docker run`'s risky flags are checked. WS-B also takes over `src/terminal/retryFailure.ts`: only trusted development with a run decision presses Enter; anything else is staged at the verified empty prompt without Enter (the note shows "staged"), and a command with hidden characters is refused. The review card shows hidden characters as markers. At integration come the native steps in PHASE10C §13. It asks one decision: in Production protected, workflows offer no Run, even ones the person wrote; the alternative is an explicit approval (PHASE10C §14).
- **WS-B's second review** (2026-12-30): its fixes, `ws/guard` at `bdf7e36` (15 commits on `0dbe5f8`), were reviewed again, read-only, by scratch probes. H2 is fully fixed, and M1, M2(a), M4, and L1–L5 hold. Still open:
  - two critical bypass families. Braces and globs hide options from the rules (`find . -delete{,}`, `rg {--pre=./x.sh,} foo`). Programs that run a command string are ranked as changes or reads: editors' `-c` and `--eval`, tar's compress program and checkpoint actions, `zip -TT`, awk pipes, `make` with `$(shell)` or `-f -`, `bun -e`, `python -m timeit`, `go -toolexec`, `mvn exec`;
  - seven high: bare relative names never reach protection (`mv infra infra-old`); named installs through yarn, pnpm `-F`, pip `-r`, `-e` and `--index-url`, gem, cargo, uv tool, poetry and brew; planted code (bash arithmetic, `LESS`, `MANOPT`, `GOFLAGS`); expansions kept literal (`$"…"`, zsh `$=X`, `$~X`, `$^X`); persistence writes (sed `w`, awk `>`, LaunchAgents, `git init --template`); `rsync --del`; curl reading local files into a request;
  - four medium: the composer's terminal attachment leaks held output, write-then-run, copy-then-read, and `cp --target-directory=`.
  - The lead's decisions sent with them. A native, read-only `guard_canonical_paths`: it canonicalizes the nearest existing ancestor, takes at most 64 paths of 4,096 bytes, and calls a path protected when its written or its canonical form matches; `/System/Volumes/Data` reads as `/`, and a failure is unknown. In Production protected, workflows offer no Run, only typing a step at the prompt, unrun. An unknown expansion is accepted only after `--`, as an option value that is never executed, or for a program on an explicit table without dangerous options (`echo`, `wc`; not `printf`). WS-B records them in PHASE10C §16.
- **WS-C, the integrated developer browser** (operator brief 2026-12-25, part of 10D; ENGINEERING_ROADMAP §9): worktree `design-lab.browser.local`, branch `ws/browser` from `92bd089`, so that it builds on the Guard. **Integrated** on 2026-12-30 (`6d5ce9a`) after the lead's review and fixes; the lead continues on `design/transformation`. Its native checks are done, and the worktree was removed on 2026-12-31 (the branch stays).
  - Owns: `src/browser/*`, `src/preview/*`, `src-tauri/src/browser.rs` with additive command registration and grants, port discovery (`PortDetectedStrip`, `portStore`), and the browser and preview parts of `App.tsx`, `src/shell/{WorkspacePanels,DialogHost,TabBar,AppHeader,types}` and the Tab Navigator. It persists previews additively in `src/workspace/*` and records its work in a new PHASE10D_BROWSER.md.
  - Must fix first: the browser commands' free label, navigation to any scheme or to Glyph's own origins, remote pages inside the main webview's Preview iframe, and terminal output opening Preview without a click (PHASE11 §6–§7).
  - Lead's decisions: one workspace tab per preview by default, side by side and a detached window as options, and the modal replaced by a quick preview. Viewport sizes are not device emulation. Screenshots and console output are built only if they are genuinely native. Nothing is sent to AI without an explicit attachment.

**Open gates:** naming clearance, repository migration, signed-upgrade lab, release/signing; VoiceOver/IME/zoom/reduced motion, Windows/Linux, soak, live AI provider; Astra audit (Phase 12).
