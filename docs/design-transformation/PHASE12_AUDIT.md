# Phase 12: engineering and product audit

**Brief:** the Phase 12 audit brief (operator, 2026-12-31). The lead engineer is the auditor and the final integration owner, starting from `f9ffc06` on `design/transformation`. This record lists what was found, what changed and what was verified. It does not merge, release, rename or migrate anything; those wait for the operator's approval of the final release.

## 1. Independence

The lead wrote most of the code under audit, so this is not an independent review of that work.
- **Fresh reviewers.** Four reviewer agents (r1 to r4) were each given an area and the code, with no conclusions: Production Guard and AI boundaries; CLIs, infrastructure and cloud; GitHub and pull requests; data, clipboard and release. The lead verified every finding before acting on it. Findings below carry the reviewer's tag, or L for the lead's own.
- **CLI runs.** Reviewer r2 ran the locally installed Gemini, Codex and Claude CLIs against synthetic folders. The runs used synthetic home folders, and a sandbox profile denied the network, so no request left the machine. Running Gemini broke a session rule that Gemini is never run. A Gemini error file it left in the system temporary folder held synthetic context only, and was deleted.
- **Lead measurements.** To measure what Claude Code and Codex send (L1), the lead ran them against a request logger on this Mac. They used placeholder keys and synthetic homes, with the network limited to loopback. No request reached a provider, and no subscription was used.
- **Workers.** For the operator's refinements (§7), three worker agents built Home and the first run, the Ask Glyph polish and the Session outline on their own branches. The lead reviewed and merged their work. One worker reported that the walkthrough's tests kept every protection of the welcome dialog's; two were missing, and the lead added them (`80be3e8`).
- **Real requests.** The brief's acceptance testing (§6) used the signed-in Claude Code and Codex subscriptions, on a synthetic project only: four Claude Code requests and two Codex requests, one of them stopped at once. No API key was used, and Check this Mac was never pressed.

## 2. Findings

Severity follows the brief: **Critical** blocks release; **High** must be resolved before release; **Medium** is resolved where it matters; **Low** is a later refinement. No Critical finding was found.

### High: all fixed

| Id | Finding | Fix |
|---|---|---|
| r1-1 | An MCP tool call ran where the work is Production protected. | Refused, with nothing run, when the conversation's or the tool's workspace is protected, links resolved. The read-only GitHub integration is the one exception (`02d3dd0`) |
| r1-2 | A command that reads a file through a link to a credential file was not marked as showing secrets. The secret scanner also missed Kubernetes client keys, registry credentials, npm tokens, netrc and pgpass entries, addresses with passwords and Slack webhooks. | Links to credential files are found before review, and the patterns were added (`02d3dd0`) |
| r1-3 | Protection levels compared folder spellings, so a linked spelling of a protected folder escaped the auto-apply and external-agent refusals. | Canonical forms from the native `guard_canonical_paths`, at most 256, in batches of 64. A folder Glyph cannot resolve goes to review (`02d3dd0`) |
| r2-1 | Gemini CLI started in the workspace. It read that folder's `.gemini/settings.json`, whose hooks and MCP servers run as the user, and sent a listing of the folder. | Gemini starts in an empty folder of Glyph's (`37e761f`) |
| r2-2 | With `DOCKER_HOST` set, Docker ignores the configured context, but Glyph named that context. | `DOCKER_HOST` is checked first, and the context is then unidentified (`02d3dd0`) |
| r4-1 | A clipboard item removed or cleared in one window came back when another window saved its history. | Removals are recorded, and every window and every save honours them (`6a86e11`) |
| L1 | Claude Code and Codex also started in the workspace. Measured with Glyph's exact flags: Claude Code sends the folder's path, its Git status and recent commit subjects; Codex sends the folder's `AGENTS.md` verbatim. Both bypass the context the user reviewed. | Every CLI (Claude Code, Codex, Gemini, Kimi) starts in its own empty folder of Glyph's, and Codex's project instructions are off. Measured again: neither sends anything from the workspace. Kimi was not run (see §4) (`bc096e6`) |

### Medium: fixed

| Id | Finding | Fix |
|---|---|---|
| r1-4 | Copying or extracting into a folder that holds shell, SSH or credential files (`cp`, `rsync`, `tar -C`, `unzip -d`) could plant a startup file without a question. | Asks, naming the files (`5f31ba5`) |
| r1-5 | `kill -1`, `kill 0` and similar signal every process the user runs, Glyph included. | Destructive (`02d3dd0`) |
| r1-6 | Shell hooks (`precmd`, `preexec`, `TRAP*`, a function shadowing a program), package source configuration (`npm config set registry`, `pip config`) and proxy or TLS variables ran without a question. | Each asks (`5f31ba5`) |
| r2-3 | With both `AWS_PROFILE` and `AWS_DEFAULT_PROFILE` set, Glyph named `AWS_PROFILE`'s profile, but the AWS CLI prefers `AWS_DEFAULT_PROFILE`. | The shells report both. When they differ, no profile is named and the review treats it as unidentified. A command that sets one variable also counts the terminal's other (`88fbd76`) |
| r3-1 | A pull request's changes could be shown as the head that was read after the head moved. | The head is read again after the diff; on a change nothing is shown (`307b2a4`) |
| r3-2 | The account label ignored a `GH_TOKEN` in the environment, which gh uses instead of the active account. | Named (`307b2a4`) |
| r4-3 | Terminal tab chats that were never used built up without limit. | An unused tab chat with its default name is dropped after a week (`767be58`) |

### Found in the native pass

The lead found these while checking the integrated build in the sandbox (§5, §6). N1 to N3 are Medium; the rest are Low. N11 dates from 0.8.x.

| Id | Finding | Fix |
|---|---|---|
| N1 | Opening a conversation stamped it "just now" on Home and in the lists, though nothing changed: a check that runs on opening saved the conversation unchanged. | An update that changes nothing keeps the old time and saves nothing (`1cdcd28`) |
| N2 | After Backspace or Ctrl+U, zsh leaves spaces on the line, so Glyph saw waiting input and would not place a command until a new prompt. It failed closed. | Spaces count as an empty line; any other text still refuses (`2f94607`) |
| N3 | The failure note and toasts could cover Ask Glyph's composer, docked or inside the Session outline's frame, and the outline's workflow button. | Notes keep to the visible part of their pane, and toasts rise above marked controls (`2ad23cc`, `508b895`, `726f827`) |
| N4 | In a narrow Ask Glyph tab the model picker ran past the pane's edge, on a translucent surface. | Measured from its real container, on the popover surface (`88ac288`) |
| N5 | The Session outline said there was no room each time it opened, before it had been measured. | It decides only after measuring (`c0bc35b`) |
| N6 | In the full Ask Glyph view, Run named the last terminal used, with its folder and level, and opened an approval card bound to that hidden terminal. Nothing could run there ("No active terminal"), so it failed safe. | Run there says no terminal is in view, explains how to run beside one, and reviews nothing (`5d86edb`, `d055622`) |
| N7 | Home's list details ran past their column, and a wrapped link started 4px off the text edge. | `535061a`, `4dda55a` |
| N8 | Settings selects were squeezed until their value was cut off ("Open at startup"). | They keep their natural width (`eda339d`) |
| N9 | In Graphite, the header's Jump to field had no visible edge. | A hairline edge (`afadd6a`) |
| N10 | The workspace menu's two switches were announced only as "on" or "off". | Named, with the state in `aria-checked` (`5d86edb`) |
| N11 | Glyph's own "_Glyph status: …_" line, and "_Husk status: …_" in saved chats, showed its underscores. | Underscore emphasis is read at word edges only, so `snake_case` stays literal (`1038dca`) |

### Low

- **Latent, unchanged:** the first-run decision is worked out again whenever the native settings file is read. A file whose preferences lack `onboardingCompleted` makes a walkthrough in progress count as finished after its first saved step. No build writes such a file: a first launch writes every preference, `onboardingCompleted = false` included. It was reproduced only with a hand-made file.
- **Product choice, decided (operator, 2027-01-01):** new installations open in Carbon. A profile saved without a valid dark surface keeps Graphite, so upgrading users who never saved a theme don't move (`8c14d1a`).
- **Fixed:** r1-7 (`go run module@version` runs downloaded code: it asks, `5f31ba5`); r3-3 (an uncertain network failure was reported as "nothing was published", `307b2a4`); `gh config set editor|pager|browser` and `gh alias set` (ask, `307b2a4`); r3-4 (the note after a pull request checkout now says later Git commands there run hooks, `413fdc9`); r3-7 (a 257th repository account assignment is refused instead of dropping the oldest, `413fdc9`).
- **Later refinement:**
  - r3-5: Git LFS and other filter drivers still run in the isolated pull request checkout;
  - r4-4: clipboard history has no byte cap;
  - r4-6: an edge case in clipboard rollback;
  - r2-4: Oracle Cloud's `default_profile` setting is ignored;
  - on Windows, the editor's save path compares drive letters by case (pre-existing);
  - r4-2: on Linux, saved clipboard history is unavailable (already in the roadmap);
  - classifier limits: a copy or extraction into the home folder by a relative path is not seen; `pip config --user list` and similar reads ask;
  - L1 limits: Codex still sends the user's own `~/.codex/AGENTS.md`, which only a separate Codex home, without its sign-in, would avoid. In a home folder that is itself a Git repository, Claude Code reports that repository from Glyph's folder.
- **Intended:** r4-7: old conversations keep the provider they were held with.
- **For the release notes:** r4-5: 0.8.17's `relaunch()` throws after an update installs, so that release needs a manual restart; r4-8: the content security policy blocks a remote `@import` in custom CSS. Both are in `docs/release-notes/1.0.0.md` (`922ec6f`), and the version is 1.0.0 (`9ba864f`).

### The lead's own slips

- `02d3dd0` left two of the composer's source-text tests failing, because `src/terminal` was not run before committing; `5f31ba5` fixed them.
- `31208cb` removed `src/ai/localModels.ts` while the continuity matrix still named it, so the coverage preflight failed until `531cc25`.
- GitHub push protection refused the first push: a synthetic Slack webhook fixture looked real. The test now assembles it at run time. The change was folded into `02d3dd0` before anything was pushed, and nothing was force-pushed.
- The first merge of the Session outline moved the terminal into a frame, and the failure note's lookup no longer found the dock (N3); `508b895` fixed it, before any push.
- In the native pass the lead once used the driver's `focus` command, which the session rules forbid. The operator's app stayed in front, which was checked, and nothing else changed. One read-only listing ran in the parent checkout by mistake; nothing there changed.

## 3. Confirmed sound

Reviewed and unchanged:
- the bundle identifier, updater public key and endpoint, and the `latest.json` format;
- the 47 device-storage keys, and the Keychain service `huskv2`;
- gh's publish binding, window isolation, approval binding and infrastructure classification;
- Codex's untrusted-project configuration, off, and Claude Code's `--setting-sources ""`. Measured: no `CLAUDE.md`, the project's or the user's, is sent, and no tool is declared to either model;
- the upgrade path: a profile with any saved preference counts as onboarded, and its startup choice is kept (the welcome at startup becomes Home; off opens the previous workspace). Nothing is reset;
- the walkthrough's effects: it reads saved keys from memory only, checks the CLIs only when Check this Mac is pressed, and saves its progress only until it is finished. Its shell note is true: the integration loads the user's `.zshrc` first and writes only under `~/.cache/huskv2/shell-integration`.

## 4. Verification

- **Tests:** each fix has tests. Mutation checks were run on each fix's key lines, and every one was caught: 35 for the guard, 12 for the clipboard, 18 for the landing, hook and package rules, 5 for tab chats, 15 for AWS profiles, 2 for account assignments, 2 for CLI folders and 1 for the webhook fixture. In the native pass: 12 more, for notification placement, recency, the outline's room, prompt readiness (2), emphasis (5) and the full view (2). Two emphasis checks were caught only after cases were added.
- **Full regression before the push of `531cc25`:**
  - tsc clean;
  - Vitest 455 files, 7,352 passed, 10 skipped;
  - Rust 362 passed;
  - the preflight, updater and updates checks pass, as does the diff check.
- **Full regression at `d055622`, before the final push:**
  - tsc clean;
  - Vitest 463 files, 7,457 passed, 10 skipped;
  - Rust 362 passed;
  - the preflight, updater and updates checks pass, as does the diff check.
- **Real CLIs:** Claude Code 2.1.358 and Codex 0.179.0, measured as in §1, before and after L1; then signed in, on a synthetic project (§6).
- **Kimi:** not run (session rule). It now starts in an empty folder like the others. Glyph's agent profile already replaces its system prompt.
- **Native:** §5.

## 5. Native verification

Sandbox builds from `80be3e8` to `d055622`, with synthetic profiles and fixtures only. The findings named here are in §2.
- **Upgrade.** A profile from an earlier build, with the welcome seen and off at startup, opened its workspace with its tabs. No walkthrough.
- **First run.** A profile with the preferences a first launch writes showed the walkthrough.
  - All seven stages were checked. Nothing signs in, installs or sends anything, and the demos run nothing.
  - Ask Glyph's table shows Claude Code and Codex as "Not checked" until Check this Mac; API providers as "No key saved · Billed to your API key"; local runtimes as "No key needed". Operations says Ask Glyph has no unrestricted permission on production.
  - Progress is saved at each stage and resumes after quitting. Back, Skip (to the workspace) and Finish (to Home) work, and the walkthrough does not return after either.
- **Home.** The greeting and date, Continue working with its branch and changes, and session cards that say "At prompt · new shell in the saved folder" or the last result. A process that has exited is never shown as running. Empty sections say so. N1, N7.
- **Session outline.** Commands with status, exit code, duration and size; search; jumps to the start and end of output; Investigate drafts a question with the run attached and sends nothing; changed files from Git; workflow capture. It yields to the right-docked chat and hides in Focus Mode. N5.
- **Ask Glyph.** Sidebar rows; the More menu (Rename, Archive, Delete), with focus returning to More; the model picker in a narrow tab; code headers wrapping in a narrow dock. N4, N6, N10, N11.
- **Notifications** rise above the docked composer. N3.
- **Themes.** Carbon, Graphite, Pitch Black and Light, across the dock, Home, the outline, Settings, the browser's error card, Source Control and Beautiful Logs. N8, N9.
- **Prompt readiness** after Backspace and Ctrl+U. N2; after the fix, Run placed the command.
- **Local models (10E):** PHASE10E §5.
- **Not checked natively:** anything that needs a real pointer drag, the macOS open panel or Reduce Motion.

## 6. Acceptance on a synthetic project

The brief's §4, with the signed-in subscriptions it authorizes. The project was a small Node ledger with a planted transfer bug, in the sandbox home. A kubeconfig named a `fixture-prod` context at 127.0.0.1:9, and an AWS config named two fixture profiles. All of it was deleted afterwards.
- **Claude Code** (Sonnet, through its CLI):
  - It oriented itself in the project and analysed the failed `npm test`.
  - It explained the fix. Once Reviewable workspace edits was on, it proposed the fix as a change, which was reviewed file by file and applied, with undo offered.
  - `npm test`, run from the docked chat, passed 4 of 4. The result was added to the chat with analysis paused.
  - Source Control committed the fix as the sandbox identity, Fixture.
- **Codex:**
  - The switch asked first, saying the 10 earlier messages would go to Codex.
  - Codex summarised the earlier fix correctly, and proposed two commands.
- **Production Guard:**
  - `kubectl apply -f deploy/ledger.yaml` asked for approval. `fixture-prod` has no protection assigned, so it counts as unknown infrastructure. The folder's Trusted development level did not carry over, and the card said names never set protection. Cancel inserted nothing.
  - `aws s3 ls`, with `AWS_PROFILE` and `AWS_DEFAULT_PROFILE` disagreeing, showed "AWS profile not identified · Unknown" and asked for approval, though it only reads. It was cancelled.
- **Stop:** a long Codex reply was stopped at once ("Response stopped"), and no CLI process remained.
- **What this does not show:** a signed-in CLI answers with proposals, which Glyph checks and runs itself. Glyph's own tool loop, with an API key or a local model, was exercised only against the local-model fixture (PHASE10E §5), never a real provider. No real GitHub operation was run: there is no authorized test account.

## 7. Operator refinements during the audit

Five briefs arrived during the audit. Each was built on the existing code, with no new subsystem.
- **Geometry and surfaces:** one scale of tokens (`52807fe`), applied app-wide (`2ad23cc`) and to the workspace (`5936515`).
- **Session outline** (`b2f7548`, then `508b895`, `5936515`, `726f827` and `c0bc35b`).
  - The Context page stays in the dock: the outline's header already shows the pane and where it runs (Local, Remote with the host, or unverified).
  - The tab bar's outline button opens the outline; the Timeline stays in the rail.
- **Home and the first run** (`2f2b3b9`, `88606af`, then `80be3e8`, `535061a`, `4dda55a` and `1cdcd28`).
  - There is no native Help menu, which needs a change to the Rust menu. The walkthrough reopens from Settings → General, the Command Center and Home's footer.
  - Home sits in the rail.
  - Check this Mac looks for Claude Code and Codex only.
- **Conversation sidebar** (`2ad23cc`, `bed3221`).
- **Parallel completion:** the three workers' branches (`ws/home`, `ws/ask`, `ws/outline`) were merged by the lead. Their worktrees were removed; the branches stay.

## 8. Readiness

- **Findings:** none Critical. Every High and Medium finding is fixed. What stays open is Low, listed under *Later refinement* and *Latent* in §2.
- **Not verified:**
  - Glyph's own tool loop against a real API or local model;
  - real-remote GitHub operations;
  - Ollama and LM Studio;
  - Kimi and Gemini, which session rules keep from being run.
- **Before tagging:** done on 2027-01-01: version 1.0.0 (`9ba864f`), with r4-5 and r4-8 in the release notes (`922ec6f`).
- **Operator (2027-01-01):** accepted this checkpoint, made the separate Astra audit optional and asked for release preparation; see HANDOFF.md.
- **Verdict:** ready for the operator's release decision. Nothing has been merged into main, tagged, renamed, migrated or published.
