# Glyph · repository and local checkout migration

Phase 05 note: Direction F is approved locally. The earlier automation findings below describe the released baseline. [Local repair](../UPDATER.md) is not deployed. The signed bridge, legacy URL and redirect checks, external dependency review, public naming clearance and explicit migration authorization are still open. The parent checkout has live development work and a nested worktree. Do not move either.

**Plan only · 2026-12-22. Execution on hold until final branding approval, updater continuity, a verified backup and a quiet maintenance window.** Preserve the same GitHub repository and its license. No new repository, transfer, history rewrite, force push, release, tag change or version bump. No public changes during design.

## Read-only preflight

- Source 0xakikp/husk, public, repository ID 1248037750 (node R_kgDOSmOLdg), main default, viewer ADMIN. REST returned 404 for 0xakikp/glyph and GraphQL found no repository. /Users/akikp/glyph absent. Neither check reserves the name. Recheck immediately before execution, including case variants, symlinks and potential namespace restrictions. Admin role does not prove token write scope. If denied or occupied, stop; do not create, transfer or delete anything.
- Both checkouts share origin https://github.com/0xakikp/husk.git for fetch and push, no separate push URL. Local branches main, feat/context-inspector, feat/precision-ui and design/transformation; 68 local tags. Remote branches reported main and feat/context-inspector. Preserve local-only refs without publishing them.
- Main /Users/akikp/husk at 821c07c has eight modified tracked files and untracked src-tauri/src/storage.rs, src/home/ and work/. The nested linked worktree design-lab.local on design/transformation was clean at f05f100 before this plan. Its administrative directory is inside the parent .git/worktrees/design-lab.local. Moving both paths requires bidirectional repair. Preserve this plan and subsequent edits too.
- Local process check found husk, node, esbuild and shell working directories inside the tree. **Do not move now.** Close only with user coordination; don't kill processes. No tracked .code-workspace; .vscode/extensions.json is relative. Two local VS Code metadata/config files matched the old path. Reopen both new folders and update saved workspace links via VS Code; do not bulk-edit workspaceStorage or discard unsaved buffers.
- Checks and Release workflows active, no pending runs seen in initial sample. No repository webhooks reported; Pages disabled. This does not verify installed Apps, personal tokens, organization policies, external CI, package taps, mirrors, OIDC trust, deployment environments or third-party links. Ask owners to confirm old-slug dependencies. See [name and trademark risks](../../design/review/branding/review.md): CLI and GitHub handle conflicts are distinct from repository availability.

## Update continuity is a blocker

At inspection, GET https://github.com/0xakikp/husk/releases/latest/download/latest.json returned **404**. Latest published v0.8.16 has nine named downloads (Intel and ARM DMGs and app tarballs, RPM, DEB, AppImage, setup EXE and MSI), no latest.json or separate signatures. The v0.8.17 tag exists locally, Release was cancelled and the release lookup returned 404. Do not repurpose that tag. A redirect cannot fix a missing manifest.

Before cutover, establish a separately approved signed-update path with the existing key owner. Check actual installed versions and delivery channels. Confirm the existing public key, compatible updater artifacts, signatures, platform/architecture entries, hosted manifest and old-client behavior in disposable profiles. Current automation doesn't explicitly set updater signing keys or generate a manifest. Never export credentials into the plan. If a bridge release is needed, request separate approval before any publishing. Prefer a stable owner-controlled HTTPS endpoint for future builds if provisioned. Older binaries cannot learn a new URL without a working old route or a separately verified manual installer. Keep historical downloads intact. Don't promise seamless upgrades until a real old-client test passes.

## Change map after approval

| Surface | Action |
|---|---|
| README.md:175–176, CONTRIBUTING.md:10–11 | Update clone, fork path and cd; review README title, logo, badges, guide and installers. No hard-coded repo badge seen. Preserve LICENSE and history. |
| src/settings/files/ManifestFile.tsx:9–11 | Update About, guide anchor, feedback and display copy. |
| src-tauri/tauri.conf.json:51, src/updater.ts, src/App.tsx, src-tauri/src/lib.rs | Change future manifest URL only after verified hosting. Test manual/startup check, signed download, installation and relaunch. Keep signing trust unchanged. |
| src-tauri/capabilities/default.json:41 | Review scoped release-download permission; add only necessary new paths while retaining old compatibility. Test redirects in actual clients; don't broaden hosts indiscriminately. |
| docs/UPDATER.md:38,88–96 | Examples use **akikp** instead of **0xakikp**. Correct owner, slug, actual artifact filenames and manifest format. Historical husk_* filenames must not be mechanically changed. |
| .github/workflows/ci.yml, release.yml:11,74–78 | Local workflow_call remains relative. Update future display name, release body and tested filenames. Release runs on v* or dispatch, contents:write, draft false. Never use a release to test the rename. |
| scripts/release.sh:60–62 | Update Actions/releases links and stale draft wording. Do not run: it commits, tags and pushes. |
| docs/design-transformation/FIDELITY.md:7, NATIVE.md:10 | Move launch examples to the new root or relative paths. Check untracked scripts, ignored build caches and any external editor tasks again. Preserve historical records. |

## Controlled execution checklist — not run

1. Get final branding sign-off and resolve the gates above. Schedule a freeze; recheck both worktrees, refs, target, permissions and all queued/in-progress workflows. Stop development servers, shells, IDEs, test watchers and the active agent session in the directory. Launch a separate maintenance session from outside both paths, with explicit write access to the parent and destination. Check working directories and open files again. Abort if still in use.
2. Make a private, verified, restorable filesystem snapshot outside the tree including .git, linked worktree, indexes, ignored/untracked files, modes and symlinks. Record staged/unstaged diffs, content hashes, HEADs, stash list, git worktree list --porcelain, remote configuration, all refs and tag objects. Verify a separate git bundle --all as a supplement, not a substitute. No stash/reset/clean/prune. Snapshot GitHub IDs and paginated branch/tag SHAs, release IDs and asset hashes, issue/PR IDs, contributors, license, rules/protection, settings, Actions, hooks, environments and integration metadata without secret values.
3. Rename in place using Settings → General on the verified existing repository. Confirm 0xakikp/glyph resolves to the **same numeric ID** before changing local paths. Never reuse the old slug. Validate old links independently. [GitHub rename guidance](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository) excludes Pages and calls to hosted actions from normal redirects.
4. From outside the tree, verify destination still absent (including dangling links) and same filesystem. Rename the single parent directory /Users/akikp/husk to /Users/akikp/glyph once, using a no-overwrite filesystem rename. Do not separately move the nested checkout. Per [Git worktree repair](https://git-scm.com/docs/git-worktree), run:

       git -C /Users/akikp/glyph worktree repair /Users/akikp/glyph/design-lab.local
       git -C /Users/akikp/glyph worktree list --porcelain
       git -C /Users/akikp/glyph remote set-url origin https://github.com/0xakikp/glyph.git

5. Verify both roots, git-dir/common-dir links, HEAD, branch tracking, status including untracked files and hashes against snapshots **before source edits**. Check both fetch/push URLs, git fsck and read-only ls-remote against baseline. Reopen both editor folders, check tasks, debugger, project bookmarks and local tooling. Do not rewrite stored sessions/config; address stale project paths only with consent.
6. Apply reviewed changes from the map in isolated commits, preserving unfinished work. Verify clean-clone installation, production tests and CORE terminal fidelity, CI, old/new README, issue and PR links, raw links, release pages, pinned downloads and checksums, updater endpoints and integrations. Compare GitHub inventories by ID, allowing only documented slug/display changes. Test signed upgrades and rollback on disposable macOS Intel/ARM, Windows and Linux profiles. No implicit push or release.
7. On failure, freeze changes and preserve both snapshots and new edits. If only local repair failed, return the parent to its free original path while idle and repair with the original linked path. Match origin to the verified live slug. If public rollback is necessary, coordinate authorization, verify the original name is free, rename the same repository back and revalidate IDs, links, updates and integrations. Never recreate either repository or overwrite a destination.

**Compatibility boundary:** retain com.akikp.husk, product/binary names that affect storage until separately proven safe, ~/.husk, application data paths, Keychain service/account names, database locations, sessions, AI provider settings, updater keys, shell functions, env variables and IPC contracts. The repository name does not authorize changing them.
