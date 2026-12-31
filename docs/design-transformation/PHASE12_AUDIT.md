# Phase 12: engineering and product audit

**Brief:** the Phase 12 audit brief (operator, 2026-12-31). The lead engineer is the auditor and the final integration owner, starting from `f9ffc06` on `design/transformation`. This record lists what was found, what changed and what was verified. It does not merge, release, rename or migrate anything; those wait for the operator's approval of the final release.

## 1. Independence

The lead wrote most of the code under audit, so this is not an independent review of that work.
- **Fresh reviewers.** Four reviewer agents (r1 to r4) were each given an area and the code, with no conclusions: Production Guard and AI boundaries; CLIs, infrastructure and cloud; GitHub and pull requests; data, clipboard and release. The lead verified every finding before acting on it. Findings below carry the reviewer's tag, or L for the lead's own.
- **CLI runs.** Reviewer r2 ran the locally installed Gemini, Codex and Claude CLIs against synthetic folders. The runs used synthetic home folders, and a sandbox profile denied the network, so no request left the machine. Running Gemini broke a session rule that Gemini is never run. A Gemini error file it left in the system temporary folder held synthetic context only, and was deleted.
- **Lead measurements.** To measure what Claude Code and Codex send (L1), the lead ran them against a request logger on this Mac. They used placeholder keys and synthetic homes, with the network limited to loopback. No request reached a provider, and no subscription was used.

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
| L1 | Claude Code and Codex also started in the workspace. Measured with Glyph's exact flags: Claude Code sends the folder's path, its Git status and recent commit subjects; Codex sends the folder's `AGENTS.md` verbatim. Both bypass the context the user reviewed. | Every CLI (Claude Code, Codex, Gemini, Kimi) starts in its own empty folder of Glyph's, and Codex's project instructions are off. Measured again: neither sends anything from the workspace. Kimi was not run (see §4) (this commit) |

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

### Low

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
- **For the release notes:** r4-5: 0.8.17's `relaunch()` throws after an update installs, so that release needs a manual restart; r4-8: the content security policy blocks a remote `@import` in custom CSS. The version is still 0.8.17 and must be bumped before tagging.

### The lead's own slips

- `02d3dd0` left two of the composer's source-text tests failing, because `src/terminal` was not run before committing; `5f31ba5` fixed them.
- `31208cb` removed `src/ai/localModels.ts` while the continuity matrix still named it, so the coverage preflight failed until `531cc25`.
- GitHub push protection refused the first push: a synthetic Slack webhook fixture looked real. The test now assembles it at run time. The change was folded into `02d3dd0` before anything was pushed, and nothing was force-pushed.

## 3. Confirmed sound

Reviewed and unchanged:
- the bundle identifier, updater public key and endpoint, and the `latest.json` format;
- the 47 device-storage keys, and the Keychain service `huskv2`;
- gh's publish binding, window isolation, approval binding and infrastructure classification;
- Codex's untrusted-project configuration, off, and Claude Code's `--setting-sources ""`. Measured: no `CLAUDE.md`, the project's or the user's, is sent, and no tool is declared to either model.

## 4. Verification

- **Tests:** each fix has tests. Mutation checks were run on each fix's key lines, and every one was caught: 35 for the guard, 12 for the clipboard, 18 for the landing, hook and package rules, 5 for tab chats, 15 for AWS profiles, 2 for account assignments, 2 for CLI folders and 1 for the webhook fixture.
- **Full regression before the push of `531cc25`:**
  - tsc clean;
  - Vitest 455 files, 7,352 passed, 10 skipped;
  - Rust 362 passed;
  - the preflight, updater and updates checks pass, as does the diff check.
- **Real CLIs:** Claude Code 2.1.358 and Codex 0.179.0, measured as in §1, before and after L1.
- **Kimi:** not run (session rule). It now starts in an empty folder like the others. Glyph's agent profile already replaces its system prompt.
- **Native:** pending; see §5.

## 5. Native verification

Pending.
