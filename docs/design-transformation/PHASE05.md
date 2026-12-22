# Glyph · Phase 05 reference

[Native review](../../design/review/phase05/index.html) · [Implementation ledger](PHASE05_TRACKER.md) · [Workflow](WORKFLOW.md) · [Live handoff](HANDOFF.md)

This supersedes historical phase and selection statements in [baseline](BASELINE.md), [CORE](CORE.md), [native](NATIVE.md) and preflight reports. Earlier boards remain evidence, not competing specifications. Phase 05 is local; Phase 06 is not authorized.

## Product and composition

Glyph keeps a developer's working terminal in place while they inspect output, move through files, resume work or consult Ask Glyph. Start from the [workspace](../../design/review/phase05/workspace.png) and [interaction](../../design/review/phase05/session.mp4), not a dashboard. Follow IGNIS's continuity principle documented in CORE, not its visual vocabulary. Retain stable tabs and rail; floating panels fragment the workspace and removing tabs hides context. Reject cockpit imagery, invented live metrics, glowing borders, glass layers and oversized headings: none communicate actionable state. Carbon is the baseline, not a new forced theme for existing users.

[Direction F](../../design/glyph/README.md): lowercase custom vector lockup, Obsidian launcher, template mark for monochrome surfaces. Use Glyph and Ask Glyph in copy. Never typeset a substitute logo. Preserve [A–C](../../design/review/Glyph-Identity-Review.zip) and [D–F](../../design/review/Glyph-Round-02.zip). No public rollout.

## Shared standards

Source: [opt-in tokens](../../src/styles/glyph.css), [native styles](../../design/native/style.css), [layout](../../design/native/main.tsx), [terminal](../../design/native/terminal.tsx) and [conversation fixture](../../design/native/chat.tsx).

- Carbon canvas #101213, surface #1c1f20, raised #282c2d. Text #e6e8e6, secondary #a5aeae, selection/focus #b4dbbe. Against raised, opaque contrast is 11.46:1, 6.23:1 and 9.28:1 respectively. This does not verify blended states or user palettes.
- Geist Variable 14/1.48 for controls; Inter comparison only. JetBrains Mono for literal paths and technical data. Comfortable/compact row 33/28, content inset 20/14, header 49/42 and footer 30/28 CSS px. Use 4px related-action gaps, 8px group spacing. Buttons need accessible names, stable targets ≥24px, distinct pressed/disabled states and visible focus. Pair status color with text. Empty, loading, unavailable, error and retry states must be explicit.
- Keep workspace identity and command search stable. Compose one optional inspector, not overlapping cards. Preserve drafts, scroll and source focus when leaving a palette, review or conversation. Below 960px use single-view chat; check inspector plus sidebar at 1080, splits at 1120 and paired sidebar at 1280. Drop detail before covering output. Test both resize directions.
- Use 90ms press, 160ms state, 220ms panel, 420ms first arrival with the token easing. No full-window fade, terminal grid animation or interaction delay. Only animate activity during a real request in production. Stop on cancellation and completion. Disable nonessential motion for reduced motion, keep text feedback and independent cursor preference.
- [Terminal contract](FIDELITY.md): reuse production buildTermOptions, ANSI, shell integration, Git prompt, font fallback and configured cursor including blinking block. Iosevka 14, line height 1.6 in this run; user settings win. Insets top/sides/bottom 20/24/12, split 4/16/8. No density or branding override. Never recreate a PTY for a visual change.

## Evidence and limits

Final debug capture: prompt 1.218 s, ten echo observations 8–15 ms (8ms polling), 2,000 lines in 48 ms, 2,016 retained. 117×20 at 1163×718 CSS px; resized 58×13 to 142×24. Six shell boundaries observed. [Outline](../../design/review/phase05/outline.png) jumps to retained markers without capturing command strings. [Conversation](../../design/review/phase05/conversation.mp4) is offline. Keyboard focus return, selection and scripted paste are partial evidence only. One prior capture showed an extra character; trusted physical input now excluded during scripted runs. Repeat with real hardware, IME, VoiceOver, 200% zoom, reduced motion, long session and actual provider before parity claims. These are not production speed measurements.

macOS loaded the study icon, reported a 128pt application tile and decoded all ten ICNS representations. Reviewed a 46px rendering for the configured 46pt Dock preference. Live scaled desktop placement and magnification still require human review.

## Production integration order · proposal only

1. After explicit Phase 06 approval, scope chrome opt-in at src/App.tsx. Reuse production shell, native controls, tabs, palette, shortcuts and focus ownership. Compare window sizes and accessibility against the board. Keep existing settings and reversible preview; retain a fallback.
2. Extend src/terminal/registry.ts and existing PTY/session lifecycle, not design/native. Exercise split resume without replay, Focus, pane generation, output retention, stale markers and adaptive inspector. Review the separate parent Home work before integration. Run [stability checks](../stability-hardening.md).
3. Migrate files, Monaco, Git, Notes, jobs, workflows and tools in small slices. Carry only deliberately chosen observations to editable drafts. Validate local versus SSH identity, permissions and cancellation. Follow every row of the ledger.
4. Integrate pane-specific context and approval return using the existing main owner, ChatWindow view/input contract, provider loop and action broker. Never execute from a marker. Test stale target, detach/redock, privacy, denial and archive failure per [AI gates](../AI_RELEASE_CHECKLIST.md).
5. Repeat full regression and platform checks. Public naming clearance, old-client signed upgrades, migration approval and release authorization remain separate. See [repair](../UPDATER.md) and [plan](GLYPH_REPOSITORY_MIGRATION.md). Local update implementation supersedes the historical automation description, not the remote outage.
