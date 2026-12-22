# 00–01 / HUSK, local study · 22 December 2026

Start: main 821c07c (package and Tauri 0.8.17). Separate worktree and design/transformation branch. Parent had experimental Home, native storage/vitals, shell, jobs and settings edits plus work/; these remain outside this branch. No changes to production or updater authorized. Compare independently, stop at phase 04. No D synthesis.

## Evidence and constraints

The two baseline PNGs are the Vite production frontend in a new Chrome context with requests intercepted locally. No native bridge: event subscription stubbed, commands reject. Connection errors are intentional; these are NOT native captures. Startup has competing focal points: a centered Welcome, underlying terminal and Files errors. Its command-like small typography diverges from the sans chrome. A path back to work should be obvious with no requirement to name yourself. Compact title, very small status text and icon-only rail conserve space but hide scope and discovery. Dense tabs need stable close/overflow targets. Use stronger pane identity without covering text. Use labels next to consequential actions.

Source audit: App.css graphite #101317 / #171c22, user accent mixed into chrome. System sans / Inter, AI Space Grotesk, several mono stacks. Preferences default Iosevka 14 terminal, editor 13, zoom 0.5–3. Keep fonts and ANSI independent. Hugeicons chrome vs generated Material file art; normalize weight rather than desaturating all files. Shared motion.css 100/160/120 ms and 4px emergent surfaces. Keep terminal dimensions out of transitions.
ChatWindow.tsx listens to CHAT_VIEW and emits CHAT_INPUT to main. No second owner. Leave broker, scope, review, provider modes, permissions and persistence untouched. Keep review target and context accessible even detached.

Migration tests after approval: PTY focus/paste/resize/scrollback and restoration first; retain native controls. Tree/search, Monaco dirty state, Git and notes need location and change markers. SSH/SFTP, forwarding, Docker, Kubernetes and Tailscale need explicit local vs remote, stale and unavailable states. Jobs, workflows, timeline and logs need timestamps, outcome and deliberate replay. Clipboard, authenticator, plugins, MCP and integrations need scoped disclosure, never preview secrets. Palette and utilities need keyboard parity. Check Task, Pilot, Peek, Lens, signed-in CLI/API modes, cancellation and pending reviews under detach. No claim of live integration testing.

## IGNIS · read only

Local HEAD 22423c2. DESIGN_SYSTEM, PROJECT_STATUS and SESSION_HANDOFF identify Estuary D as approved; D2 and signature arrival are studies. Inspected reference inventory, consolidation HTML, D/D2 phone comparison and sampled consolidation phone map-navigation recording. EstuaryLayout.kt anchors navigation; SignatureLab.kt distinguishes initial arrival from restoration (230ms reveal, longer study sequence). Use the stable visual anchor and preserve context on expansion. Do not port gauges, dock geometry, long intro or driving metaphors. Separate debug fixtures from real behavior and measured results from design budgets as the IGNIS boards do. No IGNIS build or changes.
