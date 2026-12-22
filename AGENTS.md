# Shared engineering instructions · Glyph / HUSK

This file is authoritative for every coding agent. Read [the live handoff](docs/design-transformation/HANDOFF.md) next. Honor [CONTRIBUTING.md](CONTRIBUTING.md) (including Conventional Commits), [CI](.github/workflows/ci.yml), existing feature contracts under docs/ and any applicable local instructions. Contribution/publication steps require separate permission. Historical reviews record their own approvals, not current authorization.

## Switching agents — one writer

1. Have the previous agent save its handoff and stop editing, including autonomous jobs. Confirm exclusive ownership with the operator. If uncertain, remain read-only. A clean tree alone does not prove ownership.
2. From the intended root run `git rev-parse --show-toplevel`, `git status --short --branch`, `git worktree list`, `git log -6 --oneline`, `git diff --stat` and `git diff --cached --stat`. Inspect relevant diffs and untracked work before editing. Compare the phase, last milestone and files with the handoff. Resolve drift first. Never reset, clean, overwrite or stash someone else's work.
3. Follow the handoff's next action within the approved scope. Reuse the existing implementation and artwork. Verify the change with the linked procedures. After **each meaningful milestone**, before a long operation, on a blocker and before switching, update the same handoff: state, evidence, next action, processes and approvals. Reference the last implementation commit; do not chase the handoff's own hash. Keep credentials, signing material, private configuration and transcripts out of documentation.
4. Use focused local commits only. No push, tag, publication, release, version change, repository/directory rename, installed-app changes or Phase 06 without explicit authorization. Preserve the separate uncommitted Home work. Keep identifiers, storage, credentials, updater trust and shell integration compatible. No bare glyph executable.

## Engineering contract

- [Phase 05](docs/design-transformation/PHASE05.md) is the approved design reference. [Terminal fidelity](docs/design-transformation/FIDELITY.md) takes precedence over chrome in the terminal. Never substitute a study, fake context or simulated approval for a production service.
- Follow [the tracker](docs/design-transformation/PHASE05_TRACKER.md) and its baseline links. Verify against actual production source. Preserve PTY ownership, focus and persistence; never replay commands on resume. Keep AI review, broker, permissions and remote boundaries intact. See [AI checks](docs/AI_RELEASE_CHECKLIST.md), [stability](docs/stability-hardening.md), [updates](docs/UPDATER.md) and [migration](docs/design-transformation/GLYPH_REPOSITORY_MIGRATION.md).
- Use [the runbook](docs/design-transformation/WORKFLOW.md) in the active worktree. Report untested behavior and missing tools honestly. No personal configuration, secrets, production signing identity or private logs in fixtures or captures.
