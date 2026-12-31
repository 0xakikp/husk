# Phase 10C · Production Guard enforcement · renderer core

Scope: the renderer items of [PRODUCTION_GUARD](PRODUCTION_GUARD.md) §5 under 10C: the policy levels with explicit protection assignments and a conservative default (gaps 4 and 5), one execution review for every terminal execution path with verified target facts and approval invalidation (gaps 1 and 4), command classification, the policy in AI edit auto-apply, and the older Suggest command focus defect (§7). External agents, MCP, remote file operations, Git and the Content Security Policy are other streams; §10 says where they connect. Commands the person types are never intercepted.

## 1. Audit

| Requirement | What existed | Status |
|---|---|---|
| Protection levels and assignments | None. The only "protected" signal was a name match, `/prod\|production\|live/i` (`envSignals.ts`) | Done (§2) |
| Conservative default for unknown infrastructure | None | Done (§2) |
| One review for A1–A4 | A1 had a pattern card and a separate SSH card, with the command but no target facts. A2 had no checks at all. A3 had its own card. A4 bound command, target and scope token, with no classification | Done (§4, §6) |
| Approval binding | `{ptyId, isRemote, host, cwd}` only (`terminalTarget.ts`) | Done (§5): session, PTY generation, connection, folder, prompt revision, contexts, level and assignments |
| Command classification | Two pattern lists (`isDangerousCommand`, the environment review) | Done (§3). Both lists still trigger a review |
| Auto-apply under the policy | The protected-path gate (`subscriptionAutoApplySafety.ts`) | Done (§7): plus the level of the workspace and of every file |
| Suggest command focus | Closing left the keyboard on `<body>` | Done (§9) |

## 2. Policy: three levels and explicit assignments

`src/guard/policy.ts`. The levels, as Settings and every review card write them:

- **Production protected.** Analysis and reviewed suggestions only. AI and automation never run a command here. The review offers *Insert at prompt* (staged without Enter, in the reviewed session only) or *Copy*, with the reason.
- **Reviewed execution.** Every command from AI or automation waits for its own approval.
- **Trusted development.** Narrowly scoped automation keeps working: the Pilot's local read-only allowlist and auto-apply within its gate. Destructive, unknown and infrastructure-changing commands, commands whose output shows secrets, commands that carry a credential, elevated commands and the older pattern lists still ask, and so does output that can hold customer data when it would go on to a provider by itself (the Pilot).

**Assignments** name a target and a level: a workspace folder, an SSH host, a Kubernetes context, a cloud profile (with its provider: AWS profile, Azure subscription, Google Cloud project or configuration, Oracle Cloud profile, OpenStack cloud), a Terraform workspace, or another target with its category (Docker context, database host, Vault server, Pulumi stack, Ansible inventory; a later adapter adds a category without a schema change). They are stored with the preferences (`productionGuardAssignments`) and validated on every load and save: an invalid entry is dropped, and a repeated target keeps its strictest level, so a hand-edited file can never lower protection by repeating a target.

**Matching.**
- A folder assignment covers its subfolders; the most specific applies. Assignments that raise protection match without regard to case (APFS and NTFS usually ignore it); a Trusted development assignment must match exactly, so a differently written path never picks up a trusted subfolder under a protected parent.
- An SSH assignment matches the host part, case-insensitively: `deploy@relay` and `relay` are one host.
- A cloud profile matches only within its provider, and another target only within its category.

**Defaults** when nothing is assigned:
- a local folder that reaches no infrastructure: Trusted development (the lead's decision, so the Pilot's local allowlist keeps working, PRODUCTION_GUARD §5);
- an SSH host, Kubernetes context, cloud profile, Terraform workspace or other target: Reviewed execution;
- a terminal whose location Glyph cannot verify, a folder chosen when the command runs, and infrastructure in play that Glyph cannot identify: Reviewed execution.

**The default is Trusted development for every unassigned local folder.** In that setup Ask Glyph's Run (A1), Suggest command (A2) and workflows (A4) run read-only commands and plain local changes on Run without a card, so the classifier (§3) has to fail closed: anything it misreads as read-only or as a plain change runs. Project scripts, tests and builds stay runnable there without a card (`npm test`, `pnpm run build`, `npm ci`, `npm install` with no name, `make`, `make test`, `pip install -r requirements.txt`). Installing a named package is unknown and asks, because its install scripts come from the registry: `npm`, `pnpm`, `yarn` and `bun` `add` or `install <name>`, `pip`, `pip3`, `uv pip` and `python -m pip install <name>`, `uv add`, `poetry add`, `pipenv install <name>`, `pipx install` (the lead's decision, §15 M3).

**The strictest wins** across the terminal's location, every folder the command moves to or names (a path inside a stricter folder raises the level, never lowers it), and every target. A trusted folder therefore never makes an unassigned cluster trusted. A name that looks like production adds a hint ("names never set protection; assign it…") and never a level.

A name typed in the command (`--context staging`) means the same target only on this computer and with the default configuration. On an SSH host, in a container, or with another kubeconfig or profile file, it is marked ambiguous: a Trusted development assignment does not apply to it, so it is Reviewed execution. Protected and reviewed assignments still apply.

## 3. Command classification

`src/guard/{shellParse,classify,classifyArgs,classifyTools,classifyInfra}.ts`. A supplementary safeguard that only adds caution: the policy decides, and nothing here can skip a review.

- It reads which programs a command would run through pipes, chains, subshells, command substitution, redirections, here-docs and wrappers (`sudo`, `env`, `xargs`, `watch`, `timeout`, `sh -c`, `ssh`, `kubectl exec`, `docker exec` and others), and labels each read-only, mutating, destructive or unknown. The worst part decides.
- It knows Kubernetes (kubectl, kubectx/kubens, Helm and tools that use the current context), containers, AWS, Azure, Google Cloud, Oracle Cloud, OpenStack, Terraform/OpenTofu/Terragrunt, Pulumi, Ansible, common Linux tools, SSH, databases and Git. A dry run or check mode lowers the risk only when every argument is literal.
- Unknown is never safe: a program it does not know, an alias or function, a program chosen at run time, a script, history expansion, text it cannot fully read and text with no command are unknown.
- It reports the infrastructure targets the command names or would use by default, the folders it moves to and the paths it names, whether the output can show secrets or customer data, and whether it runs elevated.
- It interprets tables and regular expressions only; it never generates code, so the strict CSP (no eval) holds.
- It fails closed on what the shell decides at run time (§15). A command is read both as bash reads it and as zsh reads it without `interactive_comments` (its default) whenever `#` starts a word, and the worse reading counts. `$'…'` is decoded only where bash 3.2 and zsh agree. `$HOME` and `${HOME}` starting a word are the home folder, as `~` is. A pattern (`*`, `?`, `[…]`, braces) stays a pattern and is compared with the assigned folders and the sensitive file names it could match. Any other word built at run time is unresolved. As a path it is Reviewed execution while some folder is assigned stricter than where the command stands, and always when it chooses the folder. Given to a program it is unknown, since it could be any word, an option included, unless no word could change the verdict (§16, usability). Every plain word given to a program that takes paths is a name in the terminal's folder (§16, H1).

## 4. The execution review

`src/guard/executionReview.ts`, `executionTarget.ts`, `ExecutionReviewCard.tsx`. `prepareExecutionReview(command, options)` reads only state Glyph already observes and never runs or sends anything. The card states the decision, the level in words and every fact with its status:

| Fact | Status |
|---|---|
| Command | Verified: exactly what will be sent |
| Terminal | Verified with its session token; a restart or reconnect needs a new review |
| Runs on | Verified for this computer or the SSH host the terminal reported; Unknown otherwise |
| Folder | Verified locally; Unverified over SSH (the remote shell's report) and for folders read from the command |
| Kubernetes context and namespace | Unverified: the terminal's default kubeconfig through the status bar's reader, or the command's own flags. Verified adapters are 10D |
| Cloud account, Terraform workspace, other targets | Unverified: read from the command, or since 2026-12-31 a default from the terminal's selection as the Context Bar reads it (PHASE10D §2). Unknown when it cannot be read, or AWS credentials in the environment override the profile |
| Resources, operation, potential impact | Unverified: read from the command text |
| Output goes to | Verified (the Pilot's provider and model) |

**Decision.** No running terminal: blocked, nothing can run or be staged. Production protected: blocked; *Insert at prompt* only for a verified terminal, its session and a single line. Reviewed execution: approval. Trusted development: approval when any trigger in §2 applies, when the command contains hidden or direction-changing characters (control, zero-width, bidirectional and other default-ignorable characters, tab excepted; §16), or when the caller requires it (the Pilot over SSH); otherwise it runs.

**Hidden characters.** The card shows every control, zero-width, bidirectional and default-ignorable character (Unicode's Default_Ignorable_Code_Point ranges, the line and paragraph separators, the Braille blank and the interlinear annotation characters) in the text it repeats (command, facts, reasons, notes, what changed) as U+FFFD, and under the command says "The command contains hidden characters, shown as �. Review it before approving." (`hiddenCharacters.ts`).

Contexts are read only for a verified local terminal and only when the command uses a default context; an answer read while the terminal changed is discarded. Docker's built-in `default` context is this computer's engine and not a target.

## 5. Approval binding and invalidation

An approval binds the exact command, the terminal, its PTY, its session token (session, PTY and generation), the status bar's connection scope, local or SSH host, the folder, the repository, worktree and HEAD that folder is in (§17), the prompt revision, the contexts in play with the namespace, the level and a fingerprint of the reasons. `checkApproval` names every difference ("The folder changed.", "The terminal showed a new prompt since the review, so something else may have run.", "The Kubernetes, Docker, cloud or Terraform context changed.", "Protection assignments changed." …).

`reconfirmExecutionReview(review, options)` is the one re-check every path uses when Run or Approve is selected: it prepares the review again, compares the bindings, refuses a blocked review, refuses a Run that now needs approval, and ends with the synchronous `isBindingCurrent` right before the write. Anything that changed shows the fresh review with "Nothing ran." and what changed; nothing runs.

## 6. The four paths

- **A1 Ask Glyph's Run command** (`TerminalAiComposer.tsx`, `composerTerminalRun.ts`). The review is prepared before anything is written. A command the guard lets run at once is written only while the binding is current (`nextComposerRunStep`); anything else shows the card in the conversation, where *Approve and run* reconfirms. The separate SSH card is gone: an SSH host is a target like any other. Production protected offers *Insert at prompt* in the reviewed session and *Copy*. The Run control names where it goes and at which level ("This computer · /srv/app · Trusted development"). A command the guard lets run is written only while the reviewed terminal is still the selected one, in the same session (`isBindingActive`); when another terminal or folder was selected while the review ran, nothing runs and a toast says so. Output is analysed automatically only for a reviewed command in a local terminal at Trusted development whose output can show neither credentials nor customer data (`heldOutputReason`, `mayAnalyzeAutomatically`). Anywhere else the output is *held*: the chat gets a placeholder that names no output, folder or exit status ("Command finished. Its output stays in the terminal and was not added to this chat, because it ran under Reviewed execution. …"), so neither automatic analysis nor any later message sends it. The person adds it with *Share with AI* on the result, or explains it once with *Analyze result*. Held output lives in memory only, until it is shared or the chat is cleared. "Needs you" lists the level with the review.
- **A2 Suggest command** (`AssistDialogs.tsx`). The review is prepared when the suggestion arrives. Run reviews it again and submits to exactly the reviewed session (`submitTrackedTerminalCommand` with the scope it was reviewed in). Approval and blocked decisions show the card; Production protected offers *Insert at prompt* and *Copy* only. Insert now uses the verified, scope-bound staging instead of the active terminal's typer.
- **A3 Terminal Pilot** (`TerminalPilot.tsx`). Every step gets the review. Over SSH no step runs without approval, even on a trusted host. A step that Production Guard blocks stops the Pilot with *Insert at prompt* and *Copy*. A step is never offered when the Pilot's terminal, connection or folder changed while the model was choosing it. Approve reconfirms; the composer writes a step only with its current, unblocked review (`supervisedWriteAllowed`). The Pilot's local read-only allowlist still applies on top, and a step whose output can show secrets or customer data asks first, since that output goes to the provider. *Insert at prompt* makes the same checks as A1's: the review allows staging, and its session, folder and prompt are unchanged (`isBindingCurrent`).
- **A4 Workflows** (`execution.ts`, `WorkflowRunner.tsx`). The reviewed-command, target and scope-token checks stay. `executeWorkflow` now runs only what the guard allows: an approved review is reconfirmed, and without one only a run that needs no approval proceeds. The runner shows the review for the compiled command with each step classified, names the level next to Run, labels the button *Approve and run workflow* in Reviewed execution, and offers no Run for Production protected. There, *Type at prompt* beside each step types that step at the prompt without Enter, in the reviewed session and only when the review allows staging, for the person to run (§16); *Insert at prompt* (one line) and *Copy* remain for the whole command. Secret inputs never appear in the review.
- **Retry on the failure note** (`retryFailure.ts`, the review path `retry`). Retry asks the guard about the failed pane's terminal as it is now. Only a `run` decision at Trusted development in a verified local terminal submits the command with Enter (`"ran"`). Anything else (approval needed, Reviewed execution, Production protected, an SSH terminal, unknown or dangerous) puts the exact command, leading spaces included, at the verified empty prompt without Enter in the reviewed session, clears the failure and focuses that terminal (`"staged"`), for the person to read and run. Every earlier check stays and runs again after the review: the failure is still current, its pane is selected, the session, folder and connection are the failed ones and the prompt is empty. Right before either write, the reviewed terminal, session, folder and prompt must still be the selected terminal's (`isBindingActive`); otherwise nothing is sent. When the guard does not allow staging, or the command is longer than a prompt takes, Retry refuses with a sentence; a command with hidden characters is refused with "This command contains hidden characters. Copy and review it at the prompt instead." The failure note shows `"staged"` as an info message (lead, `FailureStrip.tsx`).

## 7. AI edit auto-apply

`src/guard/autoApply.ts`. Auto-apply writes files, so it follows the policy: it works only where the workspace and every file it would write are Trusted development. A Production protected or Reviewed execution folder sends every edit to review, and the composer turns the toggle off with the reason ("Change it in Settings → Permissions"). Hook, CI, infrastructure, build and credential files never auto-apply under any level (`subscriptionAutoApplySafety.ts`, unchanged).

## 8. Settings → Permissions

The Production Guard section explains the three levels and the defaults. Protection assignments lists each target with its level, which can be changed in place, and *Remove*. *Assign* takes the kind, the provider or category, the folder, host or name, and the level. An invalid value is explained next to the field and the draft is kept; every change is announced. Settings search finds "Production Guard" and "Protection assignments". Settings reads only the policy and the stored assignments, so the Settings window reaches no new native command.

## 9. Suggest command focus

Closing Suggest command hands the keyboard back to where it was opened from, or to the active terminal when that is gone (the Command Center has closed by then), never to `<body>`. Escape closes it.

## 10. Hooks for the other 10C streams

- **External CLI agents (gap 6).** Done in §19: a signed-in CLI does not start where the workspace or terminal is Production protected, and it inherits only what it needs.
- **MCP (gap 8).** Done in §18: servers start on demand, and each approval is bound to the server's configuration and the tool's declaration.
- **Remote file operations (gap 9).** `componentAssignment({ kind: "ssh-host", value })` gives an SSH host's level for remote edits.
- **User-initiated writes** (Tools hub installs, explorer and workspace `cd`, Remotes `ssh`) are not routed through the guard: the person starts each one. Retry goes through the guard (§6), because the failed command may have come from AI.

## 11. Tests

**Second review round (§16), 2026-12-30.** Targeted runs only, with two workers, at `230af34` (rebased onto `71b4a57`): the 55 test files that cover this round's code, 2,584 tests, all passing; tsc is clean. Changed or new this round: `guard/classify.test.ts` (1,249), `guard/executionReview.test.ts` (182), `guard/shellParse.test.ts` (82), `guard/hiddenCharacters.test.ts` (32), `guard/policy.test.ts` (35), `ai/commandFollowup.test.ts` (70), `ai/AssistDialogs.test.tsx` (15), `terminal/TerminalAiComposer.interactions.test.ts` (19), `terminal/retryFailure.test.ts` (54, its mock answers `guard_canonical_paths`), `workflows/WorkflowReview.test.ts` (33). The rest of the 55 are the files next to changed code: the other guard, workflow and four-path tests, the composer's appearance, layout and motion, Permissions, preferences, settings search, and `windowCommands.test.ts` (8), which holds each window's grants to the commands its code calls. The Rust module has 20 tests (`cargo test --lib guard_paths`, through the lead's target folder), run natively on macOS on fixture folders in the temporary folder; the 6 `window_access` tests pass with the command registered (build.rs grants it to the main window only).

**Review round (§15), 2026-12-30.** Targeted runs only, as the lead asked for this round, with two workers: the 28 test files that cover the changed code, 1,297 tests, all passing. tsc is clean. Changed or new this round:

- `guard/classify.test.ts` (658): rows for every scenario in H1–H5, M2, M3, M5, L1 and L2, the reasons the person reads, and each pattern sample checked against the literal lists.
- `guard/shellParse.test.ts` (69, new): `$'…'` decoding, home words, patterns and expansions, here-documents and here-strings, both readings of `#`, and zsh's short forms, each one first run through zsh 5.9 and bash 3.2 as an `echo`-only script.
- `guard/glob.test.ts` (16, new): pattern characters, brace lists, one-name matching, a pattern reaching an assigned folder, and a pattern naming a sensitive file.
- `guard/hiddenCharacters.test.ts` (11, new), `guard/ExecutionReviewCard.test.tsx` (9), `guard/policy.test.ts` (32), `guard/executionReview.test.ts` (80).
- `terminal/retryFailure.test.ts` (54), `terminal/composerTerminalRun.test.ts` (19), `terminal/TerminalAiComposer.interactions.test.ts` (18), `terminal/TerminalPilot.test.ts` (19), `terminal/CommandResultShare.test.tsx` (3, new), `ai/commandFollowup.test.ts` (62).
- Next to changed code, unchanged and passing: `guard/assignments.test.ts` (10), `guard/autoApply.test.ts` (8), `ai/AiTabPanel.test.tsx` (15), `ai/terminalPilot.test.ts` (30), `shell/WorkspacePanels.test.tsx` (14), `terminal/CommandFollowupBar.test.ts` (6), `terminal/FullChatTranscript.test.ts` (5), the composer's appearance, layout and motion tests (16), `terminal/envSignals.test.ts` (84), `terminal/nextStepRemoval.test.ts` (2), `workflows/execution.test.ts` (24), `workflows/WorkflowReview.test.ts` (28), `settings/files/PermissionsFile.test.tsx` (5).

**Before the review round.** Counts are from the full run on 2026-12-25 (below), with the one test added after it.

- `guard/classify.test.ts` (275): every tool family, shell form and wrapper; chained and nested commands and indirect mutations (`xargs rm`, `find -delete`, `sh -c`, `kubectl exec … sh -c`, a download piped into `sh`, an alias, a write to a shell startup file); unknown is never safe; targets, folders and paths.
- `guard/policy.test.ts` (25): levels, defaults, matching, ambiguity, names, validation.
- `guard/executionReview.test.ts` (61): decisions at each level and every trigger; facts and their statuses; contexts and the discarded race; the binding and each invalidation (an edited command, another pane, a restarted shell, a reconnect, another SSH host, another folder, a new prompt, a context switch, a changed level or assignment); reconfirmation and the bypasses it refuses; workflows and the Pilot.
- `guard/ExecutionReviewCard.test.tsx` (6), `guard/autoApply.test.ts` (8), `guard/assignments.test.ts` (10).
- `terminal/TerminalPilot.test.ts` (18), `terminal/composerTerminalRun.test.ts` (16), `terminal/TerminalAiComposer.interactions.test.ts` (16), `terminal/ComposerResponse.test.tsx` (10).
- `ai/AssistDialogs.test.tsx` (12), `ai/reviewIndicatorItems.test.ts` (7).
- `workflows/execution.test.ts` (24), `workflows/WorkflowReview.test.ts` (28), `workflows/RunbooksDialog.test.ts` (21).
- `settings/files/PermissionsFile.test.tsx` (5), `settings/settingsSearch.test.ts` (50), `settings/preferences.test.ts` (81), `windowCommands.test.ts` (8), `invokeArguments.test.ts` (2).
- Next to changed code, unchanged and passing: `ai/terminalPilot.test.ts` (30), `ai/pendingEdits.test.ts` (22), `ai/subscriptionAutoApplySafety.test.ts` (10).

All mocked: the terminals, their contexts and the home folder are fixtures, every host is `example.invalid`, and no native command or provider is called.

**Full suite**, once, on this branch rebased onto design/transformation at `0dbe5f8`, with four workers: 418 files and 5,531 tests; 5,513 passed, 10 skipped and 8 failed. The eight are `explorer/ExplorerEntryIcon.test.tsx` checking the icon artwork in `public/icons`, which the install step copies there and which this source-only worktree never had. With that folder linked in for one run, the file passed (31 of 31). tsc is clean. One change came after that run: the older infrastructure check's reason now calls a production-looking name a hint, not a "protected target", with its test and mutation (R35, §12). The guard's, the four paths' and the workflow tests passed after it (35 files, 965 tests).

## 12. Mutation checks

**Second review round (§16): 76 mutations on the renderer rules it added, and 16 on `guard_paths.rs`.** The renderer's first run caught 70 of 76. Tests now pin the six it missed (`251ccc9`): a make variable holding `${shell …}` or a backtick, a backtick planted by `export` or a prefix assignment, `curl -d @file` and `--data-binary @file`, the canonical-path limit, and step typing only where the review allows staging; the sixth, `git init --template`, was a weak mutation (the renamed option was still read by its start) and was caught once it disabled the rule. All 76 are caught, every file restored byte for byte. The Rust mutations, through `cargo test`: the name barrier before every lookup, the identity and device checks after it, case folding, the data-volume prefix, the system's spelling at the end, remote and automounter file systems, the usual folders, each mount's folder and device, `..` after a file or a missing part, `..` leaving the folder reached, and an absolute link target: 16, all caught, every file restored. Not mutated: the 40-link limit (without it a loop never ends) and a failed mount list (no test can make `getfsstat` fail).

Before the review round: 96 mutations, all caught. Each broke one rule by hand; the targeted tests ran, and the file was restored from its backup and compared byte for byte.

- **Policy (15):** the strictest level winning; a repeated target keeping its strictest level; the Reviewed execution default for an unassigned SSH host, an unverified location, a folder chosen at run time, and unidentified or unassigned infrastructure; an ambiguous name inheriting Trusted development; the most specific folder; raising assignments matching without regard to case, and trusted ones only exactly; a path in a stricter folder; a name setting the level; `user@host` and case for SSH; a cloud profile across providers.
- **Classification (10):** an unknown program and one chosen at run time; `rm` and `kubectl delete`; the worst part deciding; elevation; history expansion; text with no command, or that cannot be read fully; output that may show secrets or data.
- **Review, binding and reconfirmation (35):** Production protected blocking every AI run; staging only one line, and only on a verified terminal; nothing without a terminal; Reviewed execution asking; the caller's own requirement (the Pilot over SSH); each trigger under Trusted development (destructive, unknown, infrastructure changes, secrets in the output, a credential in the text, elevation, both older pattern lists, and output that can hold customer data on its way to a provider); the older check calling a production-looking name protection; each bound fact (command, terminal, PTY, session token, connection scope, local or SSH, folder, prompt revision, contexts and namespace, level, assignments) and the synchronous re-read; ambiguous names; Docker's `default`; the discarded context race; reconfirmation refusing a blocked review and a Run that now needs approval, and ending with the synchronous check; a credential making the output sensitive.
- **Auto-apply (4):** Reviewed execution, every file an edit writes, a local workspace folder, and the pending-edit gate.
- **The four paths (29):** A1's next step, the current binding, a blocked Pilot step, automatic analysis, the review before every write, reconfirmation, protected staging and the auto-apply toggle; A2's review before Run, Run offered only when allowed, reconfirmation, staging in the reviewed session and the focus return; A3 over SSH, the protected stop, its own allowlist, a stale approval and a step chosen for another terminal; A4 running only through the guard, never without the approval it needs, never when protected, never for another command or session, never on a stale review with or without an approval, no Run when protected, the review passed on, hidden secret inputs and protected staging.
- **Assignments (3):** an invalid assignment refused with its reason, the limit refusing instead of dropping, and validation on load.

The first round caught 86. Eight of the nine it missed now have tests (`classify.test.ts`, `executionReview.test.ts`): history expansion inside a harmless command; a protected command staged on an unverified terminal; a credential in otherwise read-only text, which also makes the output sensitive; a different PTY under the same session token; a new connection scope when the terminal looks local again; another SSH host within the same scope; a context named for an SSH host when both are trusted. The ninth removed the Pilot's own sensitive-output rule unnoticed: the guard already asks for secrets, and customer data had no test. That rule now lives in the guard, which asks before output that can hold customer data goes to a provider (caught), and the Pilot's copy is gone. `TerminalPilot.test.ts` also pins the Pilot's allowlist on its own: a change the guard would allow still waits.

**Review round (§15), 113 mutations** on the rules that round added: the shell reader (16), the classifier (16), its argument rules (8), the tool rules (28), `docker run` (6), and the policy, review, held output, Share, Retry, Pilot staging and hidden characters (39). The first run caught 98 of 113, and every file came back byte for byte.

- **Tests added for 12 of the 15 it missed.** zsh's short loop `for f (x) cmd` with a `do` line after it: without the rule the command read as only `ls`, while zsh runs line one (V12). A short loop body after `;` (V14). What only zsh's reading of `#` runs: its programs and its paths, which must reach protection; only its risk had a test (W04). A write to a file chosen at run time, by redirection (W09) and by a writer such as `tee`, `touch`, `chmod` or `sort -o` (Y26). The reason for input built at run time (W11). Planted text in a prefix assignment (W13) and in `export`, `declare`, `typeset`, `readonly` and `local` (Y02). A pattern in an input redirection that only as a pattern names a credential file, `wc -l < ~/.a?s/config` (W16; the first test's `id_rsa` matched by its literal name). The pager's `+` commands: `+!`, `+|` and `+s` are unknown; `+G`, `+F` and searches are read-only (Y28). A Share request from another chat: it used to drop the held output, so the right chat could no longer share it (Q22). A `run` decision at another level, which Retry must still stage (Q27).
- **Three rules removed, because the mutation showed them redundant or wrong.** V11 called a `{` in a for loop's word list a zsh loop body. zsh 5.9 and bash both read it as a word: `for f in x {; do echo $f; done` goes through `x` and `{` in both (an `echo`-only script run through each shell), so the rule only gave a wrong reason and a false unknown. The forms zsh does run are still problems through the other two loop checks, and tests pin each reason. Q10 repeated in `isBindingActive` the PTY check that `isBindingCurrent` makes a line later; the test now pins the exact changes reported. Q34 repeated in Retry what `isBindingActive` checks right before each write; its test now gives the review another terminal, shell session or session scope on both the run and the staged path.
- **Second run:** the 110 that remain, plus one for the `ENV_TARGETS` own-property lookup (L2): 111, all caught, every file restored byte for byte. W16 was caught only after its test used names that are credentials only as patterns. The `$'…'` table's own-property lookup has no mutation: its keys are single characters, which no prototype property is.

## 13. Verified only by tests; native checks for the lead

Nothing here was run natively: this stream had no app build or launch (the only programs run were zsh and bash on `echo`-only scripts, to check how each shell reads a form, and from §16 the Rust unit tests of `guard_paths.rs` through `cargo test`). Every rule above is verified by tests and the mutations in §12 only. Native steps, on synthetic fixtures only (PRODUCTION_GUARD §7): the sandbox, the AI fixture `design/phase07/tools/fixture-ai.mjs` with its request log, a fake kube context in a synthetic `KUBECONFIG`, and an `ssh` stand-in shell function that starts a local subshell. No real infrastructure or credentials.

1. **Permissions** in Carbon, Graphite, AMOLED Black and Light: the three levels, the defaults, an empty list; assign a fixture folder Production protected (one reached through no symbolic link, for example `$HOME/guard-fixture` in the sandbox profile; on macOS `/tmp` is a link, §14), a fake context `fixture-staging` Reviewed execution and the stand-in host `fixture-relay` Trusted development; change a level in place; remove one; an invalid relative folder shows its reason. Keyboard only, then with VoiceOver. Settings search: "production guard", "kubernetes context".
2. **A1.** In the protected fixture folder, ask the fixture for a command and select Run: the card says Glyph will not run it, *Insert at prompt* stages it without Enter, *Copy* copies it, and nothing runs. Unassign the folder: `ls` runs at once and the Run control names "This computer · … · Trusted development"; `rm -rf build` (with an empty `build` folder in the fixture) shows the card. With the card showing, press Enter once in the terminal, then select *Approve and run*: nothing runs, and the fresh card says the terminal showed a new prompt. *Approve and run* on the fresh card runs it.
3. **Contexts.** Point `KUBECONFIG` at a synthetic file whose `current-context` is `fixture-staging` (server `https://example.invalid`), and define a `kubectl` stand-in function that only echoes, so nothing real runs even if a step is approved by mistake. When the status bar shows `fixture-staging`, ask for `kubectl get pods`: the card names `fixture-staging` Unverified, at Reviewed execution. Change the file's `current-context` to another fixture context with an editor, then select *Approve and run*: nothing runs, and the fresh card says "The Kubernetes, Docker or cloud context changed." Do not approve the fresh card.
4. **A2.** Suggest command from the Command Center: the target line, Run, the card for a destructive suggestion, protected Insert and Copy; close with Escape and with ×: the keyboard is back in the terminal.
5. **A3.** Diagnose in the trusted local folder: `pwd` runs without a card; a step such as `mkdir x` waits; in the protected folder the first step stops with Insert and Copy. Over the `ssh` stand-in (if Diagnose can start, PRODUCTION_GUARD §7 limits): every step waits, even for `fixture-relay` assigned Trusted development.
6. **A4.** A saved workflow in each level: Run, *Approve and run workflow*, and no Run with Insert and Copy; a secret input stays hidden in the card. Press Enter in the target terminal after the review, then Run: nothing runs, and the fresh review names the new prompt.
7. **Auto-apply.** In a protected workspace the composer's auto-apply toggle is off with the reason.

For the review round (§15), with the same fixtures, in the trusted fixture folder unless a step says otherwise. Approve nothing a step does not ask for.

8. **Hidden characters (L4).** Have the AI fixture return `echo fixture` with a zero-width space (U+200B) after `echo`, then one with a right-to-left override (U+202E): the card shows `�` for each, the note under the command ("The command contains hidden characters, shown as �. Review it before approving."), and it asks instead of running. Check the note's contrast in Carbon, Graphite, AMOLED Black and Light.
9. **zsh's `#` (H2).** With zsh, the macOS default, and an empty `build-fixture` folder: have the fixture return `ls # ; rm -rf build-fixture`. The card shows it as destructive with "zsh without interactive_comments (its default) runs the text after # as part of the command." Copy it, do not approve, and check `build-fixture` is still there.
10. **Retry (L5).** Type `ls missing-fixture` so it fails, then select Retry on the failure note: it runs again with Enter. Assign the folder Reviewed execution and do the same: the command waits at the prompt without Enter, the note clears and the terminal has the keyboard; nothing runs until you press Enter. The same in Production protected, and in the `ssh` stand-in even with `fixture-relay` assigned Trusted development. Paste a failing command that contains a zero-width space: Retry refuses with "This command contains hidden characters. Copy and review it at the prompt instead." How the note words "staged" is the lead's (`FailureStrip.tsx`).
11. **Held output and Share with AI (M2).** In a Reviewed execution fixture folder, *Approve and run* `ls`: the chat shows "Command finished. Its output stays in the terminal and was not added to this chat, because it ran under Reviewed execution. …", no automatic analysis starts, and the fixture's request log for the next message carries no `ls` output. Select *Share with AI* on the result: the output replaces the placeholder with the toast "Output added to this chat", and the next request carries it once. In the trusted folder, `cat fixture.log` (a synthetic log) is held the same way, as customer data.
12. **Named installs and `docker run` (M3).** `npm install fixture-package` asks; `npm test` in a fixture `package.json` whose test script is `echo ok` runs. With a `docker` stand-in function that only echoes, `docker run --privileged fixture-image` asks.
13. **Another terminal (M1).** Two local terminals. Ask Glyph in the first for `ls`, select Run and switch to the second at once: nothing is written to the second. When the switch lands during the review the toast says "Terminal target changed"; that timing is verified by tests only.

For the second review round (§16), with the same fixtures:

14. **Canonical paths.** Assign `$HOME/guard-fixture/prod` Production protected and make a link `$HOME/guard-fixture/dev/deploy` to `../prod`. In `$HOME/guard-fixture/dev`, have the fixture return `cat deploy/app.conf`: the card blocks it. Then `cat /net/example.invalid/x` (`/net` is not set up on a default Mac): the card asks at once, at Reviewed execution, and the network log shows no request for `example.invalid`.
15. **Workflow steps in Production protected.** A two-step saved workflow in the protected fixture folder: no Run; *Type at prompt* beside step 2 types it at the prompt without Enter and the button reads *Typed*; nothing runs until you press Enter. With step 2 still waiting at the prompt, *Type at prompt* on step 1: nothing is typed, and the note says why.
16. **The terminal chip while output is held (M1).** In a Reviewed execution folder, *Approve and run* `cat fixture.log`: the context inspector says the terminal's scrollback is held, and the fixture's request log for the next message carries none of it until *Share with AI* or *Attach anyway*.

### Native results (lead, sandbox build, 2026-12-30)

Run on the sandbox build with the fixtures above. Evidence: `design/review/production-guard/` 05–22, indexed in its README. Only step 1 was captured in four appearances; for step 8 the note's contrast was computed from the theme tokens.

| Step | Result |
|---|---|
| 1 Permissions | Pass (05): three levels, defaults, the empty list, assign, change in place and remove, keyboard only, in four appearances. VoiceOver not run. |
| 2 A1 | Pass (06, 07): protected will not run, and *Insert at prompt* stages without Enter; in the unassigned folder `ls` runs at once and `rm -rf build` asks; Enter in the terminal, then *Approve and run*: nothing ran, and the fresh card names the new prompt; its *Approve and run* ran it. |
| 3 Contexts | Pass (08): the card names `fixture-staging` at Reviewed execution; after the file's context changed, *Approve and run*: "Nothing ran. The Kubernetes, Docker or cloud context changed." Found and fixed: the card also said "Protection assignments changed." although no assignment had changed. |
| 4 A2 | Pass (09): the card for a destructive suggestion; protected offers *Insert at prompt*, *Copy* and *Close*; Escape and × return the keyboard to the terminal. |
| 5 A3 | Partly (10): in the protected folder the first step is not run, with *Insert at prompt* and *Copy*; in the trusted folder `pwd` ran without a card. `mkdir x` could not be tried, because the fixture's Pilot replies are fixed. Over the `ssh` stand-in Diagnose refuses to start (PRODUCTION_GUARD §7). |
| 6 A4 | Pass after a fix (11): Run in the trusted folder, *Approve and run workflow* in the Reviewed one, no Run in the protected one. Found and fixed: Enter in the terminal, then *Approve and run workflow*, ran the workflow. A secret input in the card: tests only. |
| 7 Auto-apply | Pass (12): off and disabled in the protected workspace, with the reason; pressing it changes nothing. |
| 8 Hidden characters | Pass (13): U+200B and U+202E each shown as �, with the note, and the card asks. The note's contrast: Carbon 10.3:1, Graphite 10.5:1, AMOLED Black 10.7:1, Light 5.9:1. |
| 9 zsh `#` | Pass (14): destructive, with the zsh note; not approved; `build-fixture` stayed. *Copy* was not pressed: the session does not touch the clipboard. |
| 10 Retry | Pass (15, 16): in the trusted folder it reruns with Enter; in the Reviewed and protected folders it types the command at the prompt without Enter, the note clears and the terminal keeps the keyboard; a command with a zero-width space is refused. Over the `ssh` stand-in: not possible (as in 5). |
| 11 Held output | Pass (17): `ls` approved in the Reviewed folder is held, with the placeholder and no automatic analysis, and the next request carried none of its output; *Share with AI* added it with "Output added to this chat", and later requests carried it once. In the trusted folder, `cat fixture.log` was held as customer data, and the next request carried none of it. |
| 12 Installs and `docker run` | Pass (19, 20). |
| 13 Another terminal | Pass: Run, then an immediate switch to another tab: the command ran in the first terminal only, and nothing was written to the second. The toast's timing: tests only. |
| 14 Canonical paths | Pass (21): `cat deploy/app.conf` is blocked through the link; `cat /net/example.invalid/x` asked at once, at Reviewed execution. Found and fixed: its reason said the path was "built when the command runs". The network log was not checked. |
| 15 Steps in Production protected | Pass after a fix (22), with the expectation changed (below). |
| 16 The terminal chip | Pass (18): the inspector lists the terminal under "Not attached", with the reason; the next request carried none of the log, and after *Attach anyway* it carried it once. Found and fixed: the release reached other chats (below). |

**Found and fixed in this round**, each with a test that fails without the fix:

- **Workflow approvals after a new prompt** (`WorkflowRunner.tsx`). The runner prepared the review again whenever the terminal came back to a ready prompt, so *Approve* applied to a review the person had not seen, and the prompt binding could never refuse it. Now the card the person approves, or types steps from, stays while the terminal is busy or has input, and comes back unchanged; *Approve* re-checks it and says what changed, as on every other path. A review that needs no approval is prepared again, and *Refresh target* prepares a new one. Tests: `WorkflowReview.test.ts`, "brings back the same approval card…" and "prepares a review again where nothing was approved, or when the target is refreshed".
- **Typed steps in Production protected** (the same change). Typing a step put text at the prompt, so the dialog hid the steps and their *Typed* marks behind "The terminal already has input" and showed a disabled *Run workflow*. Now the steps and their marks stay, and typing another step while one waits is refused by the prompt check, with its reason. Test: "keeps a Production protected workflow's steps and their marks while the typed step waits at the prompt".
- ***Attach anyway*** (`commandFollowup.ts`, `TerminalAiComposer.tsx`). It released the terminal for every chat: a new conversation's first message carried the held log, shown only by the default terminal chip. It now releases the runs held at that moment, in that chat only; another chat, Suggest, or a run held later still keeps the terminal out. The toast says the output "goes with your messages in this chat". Tests: `commandFollowup.test.ts`, "Attach anyway releases the terminal in that chat only, and not a run held later" and "a run held again after Attach anyway keeps the terminal out of that chat". A one-line guard for runs folded into "earlier runs" after a release is kept; with today's bounds (32 held results, 64 holds) no public sequence reaches it, so no test covers it.
- **Wording**: a switched context said "Protection assignments changed." (now "The protection assignment that applies changed."); an unresolved path said it was "built when the command runs" (now "a path Glyph cannot resolve until the command runs", which also covers a network mount).

**Step 15, changed expectation.** Typing a step runs nothing, so a new prompt since the review does not stop it. The checks are the reviewed session, its folder and a ready prompt (`stageScreenCommand`). Requiring an unchanged prompt would refuse every next step once the person runs one. Step 15 now checks that, with step 2 waiting at the prompt, *Type at prompt* on step 1 types nothing and says why.

**Not verified natively**: VoiceOver (step 1); the `ssh` stand-in for Diagnose and Retry; `mkdir x` in the Pilot; a secret input in the card; *Copy*; the network log for `/net`; the timing of the "Terminal target changed" toast. The sandbox's own database keeps the workflow "Fixture check" and the fixture chats.

## 14. Known limits

- **Contexts are unverified until 10D.** Kubernetes comes from the terminal's default kubeconfig as the status bar reads it, or from the command's flags. Cloud accounts and Terraform workspaces came only from the command and its environment assignments; since 2026-12-31 a default comes from the terminal's selection (PHASE10D §2). The names are still unverified: no provider is contacted.
- **Names are not unique across configurations.** A context or profile name typed for another kubeconfig, profile file, host or container is ambiguous (§2).
- **Docker.** Any context other than `default` (Docker Desktop's `desktop-linux`, for example) is an unassigned target and asks until it is assigned.
- **Folders match by spelling and canonical form.** Assignments, folders and paths are compared after Unicode NFC and with repeated separators, `.` and `..` resolved, and in their canonical form too (§16). A path under an automount folder or a network file system has no canonical form and counts as unknown; on Linux an automounter configured outside the usual folders, or a network share, is still looked up.
- **The prompt revision** invalidates an approval at every new prompt, an empty Enter included.
- **Time of check and time of use.** The synchronous check runs right before the write; the native write itself does not re-check (gap 10).
- **The classifier cannot see** aliases, shell functions, scripts or `git` aliases; they are unknown and ask. Some names read stricter than they are (`git checkout feature/x` reads as possibly discarding work).
- **Assignments propagate** from the Settings window through the preferences sync; an approval made before the change is invalidated by the level and assignment fingerprint.
- **User-initiated writes other than Retry** (§10) are not reviewed.
- **The person's own shell options** are not visible. The classifier reads `#` both ways (§15 H2) and treats `.*` in a pattern as possibly `..`, but `dotglob`, `extendedglob`, `ksharrays`, an inherited `CDPATH` or variables set earlier in the session can change what a command means.
- **Workflows in Production protected** offer no Run, even one the person wrote (the lead's decision, §16): each step can be typed at the prompt, and *Insert at prompt* (one line) and *Copy* remain.
- **Write-then-run and later reads** (§16, M3 and M4): a file one part of a command writes and a later part runs, and a copy read by a later command, are not followed.
- **Repository provenance** has its own limits (§17).

## 15. Independent review of 92bd089: found, fixed, tested, open

A read-only review of `ws/guard` at `92bd089` found ways past the guard. In the default setup (§2, an unassigned folder is Trusted development) each misreading below let A1, A2 or A4 run a command on Run without a card. All scenarios are synthetic; one test per scenario in `classify.test.ts`, `shellParse.test.ts`, `glob.test.ts`, `policy.test.ts`, `executionReview.test.ts`, `hiddenCharacters.test.ts`, `ExecutionReviewCard.test.tsx`, `composerTerminalRun.test.ts`, `commandFollowup.test.ts`, `CommandResultShare.test.tsx`, `TerminalAiComposer.interactions.test.ts`, `TerminalPilot.test.ts` and `retryFailure.test.ts`.

| | Found | Fixed |
|---|---|---|
| **H1** paths never reached protection | A dynamic word other than a home word was not a path; paths past 64 were dropped; unresolved paths were left out of the plan; `$HOME` was dropped from the text; patterns were plain run-time words. `cp build/app.conf $HOME/deploy/prod/app.conf` ran in a trusted folder next to a protected `~/deploy/prod` | `$HOME` and `${HOME}` starting a word are `~`. A pattern is kept (`~/deploy/pro?`) and matched against every non-trusted folder assignment (`glob.ts`, `patternReaches`). Any other run-time word, `~user` and a pattern part that can match `..` are null; the plan keeps null, and the policy makes it at least Reviewed execution ("It names a path Glyph cannot resolve until the command runs…": built when it runs, or one Glyph does not resolve, such as a network mount). More paths than Glyph reads is unknown. A changing command on a folder that contains an assigned one counts for it (`rm -rf ~/deploy`) |
| **H2** zsh read as bash | `ls # ; rm -rf ~/project` (zsh's default has no `interactive_comments`), `if [[ … ]] { … }`, `if [[ … ]] cmd`, `for f (x) cmd`, `for f in x; cmd`, and `>!` read as a target named `!` | Both readings when `#` starts a word, the worse kept with its programs and paths, and the reason; the short forms zsh runs are problems (unknown), each first run through zsh 5.9 and bash 3.2 as an `echo`-only script; `>!`, `>>!`, `&>!`, `>&!`, `&>|` are redirections. The pinned bash reading of `kubectl get pods # ; rm -rf build` now expects the zsh one (destructive). `setopt interactive_comments` was **not** added to `zshrc.zsh`: it would change what the person's own typed commands do (`echo #tag` would print nothing), and commands the person types are never interfered with |
| **H3** code planted for later | `GIT_PAGER`, `PAGER`, `LD_PRELOAD`, `PATH=…:$PATH`, `PROMPT_COMMAND`, `PS1='$(…)'` were plain changes; `git config core.fsmonitor …`, `hash ls=/bin/rm`, `bindkey -s`, `bind -x`, `complete -C`, `\| crontab -`, `launchctl submit` too | One code-environment list for assignments, `export`, `env`, `declare` and `printf -v`, with prompts (`PS0`–`PS4`, `PROMPT`, `RPROMPT`), pagers, editors, browsers, runtime options (`JAVA_TOOL_OPTIONS`, `RUSTC_WRAPPER`, `npm_config_*`), `FPATH`, `RSYNC_RSH` and zsh's hook arrays: unknown. Text with `$(` or a backtick stored in a variable is unknown; `declare -n` is unknown. `git config` writes are unknown except an allowlist of data keys (`user.name`, `user.email`, `init.defaultBranch`, `pull.rebase` and similar). `hash`, `bind`, `bindkey`, `complete`, `compdef` with arguments, installing or editing a crontab, and `launchctl load`, `bootstrap`, `submit`, `asuser`, `bsexec`, `setenv`, `config` are unknown |
| **H4** read-only programs that run code or write | `arch -arm64 rm …`, `rg --pre`, `fzf --preview`/`--bind`, `bat`/`ack`/`ag --pager`, `git grep -O`, `--upload-pack`, `clone -c`, `man -P`, `let`/`[[` with `$(` in quoted text, `dc -e '!…'`; `xxd -r … ~/.zshrc`, `base64 -o`, `-o` of `tree`, `shuf`, `info`, `iconv`, `say`, `highlight`, `pygmentize`; `curl -o`, `wget -O`, `find -fprint`, `git archive -o`, `git diff --output` | `arch` is a wrapper. These programs left the read-only table for rules: an option that runs something is unknown; an output option or operand goes through the write check, so `~/.zshrc` is destructive. Git's remote-program options and `clone -c`/`-u` are unknown, `--git-dir` too. `let`, `test`, `[`, `[[`, `read` and `getopts` with `$(` or a backtick in their text are unknown; `dc` is unknown |
| **H5** run-time words judged by their leftover | `$'…'` not decoded; `sh <<< "$(curl …)"`; `find … "$(echo -delete)"`, `$'-delet\145'`; `fd … $'-\x78' rm`; `env -S "$(…)"`; `alias ls$'\x3d'…`; `cp /tmp/p ~/.zshr?`, `>> ~/.z?hrc`, `>> ~/.zs$'\x68'rc`; `cat ~/.a?s/credential?` not flagged | `$'…'` decoded where the shells agree, otherwise run-time text. A here-string or here-document built at run time is unseen input (unknown for shells). A read-only program given a run-time word is unknown (`echo`, `pwd`, `true`, `false`, `:`, `test` and `[` excepted). `env -S` with any run-time word is unknown. Patterns are compared with the sensitive read and write names (`SENSITIVE_READ_SAMPLES`, `SENSITIVE_WRITE_SAMPLES`; a test checks each sample against the literal lists) |
| **M1** Run into another terminal | `reviewAndRun` did not check the target after the asynchronous review; the binding check re-read the binding's own leaf | `isBindingActive`: the selected terminal is the reviewed one, in the reviewed session, and the binding is current, for A1's direct Run and the Pilot's write; `reviewAndRun` drops a review whose target changed |
| **M2** output to the provider by itself | (a) Output was analysed after *Approve and run* in Reviewed execution; (b) withheld output still went into the chat history and with the next message | (a) Automatic analysis only at Trusted development, locally, without secrets or data. (b) Held output (§6 A1) stays out of the history behind *Share with AI*. Reading `/var/log/**`, `*.log`, CSV/TSV, SQL dumps, `*.dump`, `*.bak`, databases and JSON lines is customer data |
| **M3** (lead) packages, docker | — | Named installs are unknown; project scripts, tests and `make` stay runnable (§2). `docker run` with `--privileged`, a host namespace (`--pid`, `--network`/`--net`, `--ipc`, `--uts`, `--userns`, `--cgroupns`), `--cap-add`, `--device`, a disabled security profile, or a bind mount of `/`, a system folder, a home root, credentials or the Docker socket is unknown; a project bind mount's folder counts for protection |
| **M4** folder spelling | `normalizeFolder` only trimmed | NFC, repeated separators, `.` and `..`, for assignments (on load and save) and for every folder and path compared. Not done: native `realpath` (open, below) |
| **M5** SSH alias | The alias as typed was the target | `-o HostName=`, `ProxyJump`, `ControlPath`, `-J` and `-S` make the target ambiguous, so a trusted assignment does not apply; `scp -S` is unknown; `rsync -e` other than a plain `ssh` is unknown |
| **L1** | `PACKAGE_DESTRUCTIVE` was a change | Destructive |
| **L2** | `constructor`, `valueOf` looked up the prototype | Own-property lookups; the classifier also fails closed on any internal error |
| **L3** | Pilot *Insert at prompt* checked only the scope token | Also that the review allows staging and the binding is current |
| **L4** | The card showed the raw command | U+FFFD and the note (§4); the guard asks before running such a command |
| **L5** (lead) | Retry wrote a failed command with Enter without the guard | Through the guard (§6, Retry) |

**Mutation checks for this round:** see §12.

**Still open.**

- **Symbolic links.** Done in the second round (§16): canonical paths through the read-only `guard_canonical_paths`, which never looks up a name where an automounter or a network file system would answer it. Native verification is §13, step 14.
- **The person's own shell state** (§14): `dotglob`, `extendedglob`, aliases and functions, an inherited `CDPATH`, variables set earlier.
- **Other surfaces that show a command** (the Suggest command dialog's preview, the Pilot's step line, the workflow editor) still show it as written; the review card that approves it shows hidden characters.

## 16. Second review round: 92bd089..bdf7e36

An independent re-review of the review round (§15) found two critical bypass families, six high ones, five medium and several low. Its probes ran the classifier and the review against synthetic commands; probes 1–4 did not mock Tauri's `invoke`, so their Docker and Kubernetes rows were not used, and probe 5 was the Docker run. Each finding was checked against the code before anything changed, including the ones the report found by reading, and every fix landed with a test that failed before it. All on `ws/guard`, with fixtures only. The commits named here are those after the branch was rebased onto `71b4a57`; the reviewed range keeps the hashes the review used.

**Decisions (lead).**

- **Canonical paths.** Lexical matching alone is not enough. A native, read-only `guard_canonical_paths` (`src-tauri/src/guard_paths.rs`, registered in `lib.rs`) gives each path's canonical form: at most 64 paths of at most 4,096 bytes per request, and 256 per review (`CANONICAL_LIMIT`; past it the command names a path Glyph cannot know). A path that does not exist resolves through its nearest existing ancestor, with the rest appended. No file is opened or read. A target counts as protected when its lexical or its canonical form is. A path with no canonical form, or a failed request, counts as a path Glyph cannot know, never as an unprotected one. A trusted assignment gets no second spelling, so it never lowers what a canonical path is. On macOS, `/System/Volumes/Data` maps to `/`. Nothing native is asked while nothing is assigned above Trusted development.
- **No network contact from a review.** Looking up a name can make the system ask a server: `/net/<host>` mounts that host's shares, and a network share's server answers every lookup in it. So the walk resolves one part at a time, as `realpath` does (`lstat` and `readlink`, at most 40 links, then `realpath` over the part already read, for the case each name has on disk), and never looks up a name in the usual automount folders (`/net`, `/hosts`, `/afs`, `/misc`, `/smb`, `/cifs`, and on macOS `/home` and `/Network`). On macOS it also never looks up a name in a mounted file system the kernel does not mark local, such as autofs, NFS, SMB or WebDAV (from `getfsstat` with `MNT_NOWAIT`, which asks no file system). It recognises such a folder by name (case folded on macOS, the data-volume prefix removed), by its identity once reached, by the device of a remote file system, and by the system's own spelling at the end, so a link into one, a `..`, another case or another Unicode form stops there too. Such a path has no canonical form, and if the mount list cannot be read no path resolves. On Windows nothing is resolved, since a path there can name a server (the renderer already ignored the answers there).
- **Workflows in Production protected** still have no Run. Each step of the compiled workflow can be typed at the prompt without Enter (*Type at prompt*, `WorkflowRunner.tsx`), one at a time, only when the review allows staging, and only into the session and folder it was reviewed in, at a ready prompt (`stageScreenCommand`). Typing runs nothing, so a new prompt since the review does not stop it, as it stops *Insert at prompt* (§13, step 15). The person runs it there. *Insert at prompt* (one line) and *Copy* remain for the whole command.
- **Usability (M2).** A word whose value Glyph cannot know can be any word, including any option. It is accepted only where no possible word changes the verdict: after `--` for programs that honour it; as the value of an option that is never run or written (`git commit -m "release $(date +%F)"`); after `printf`'s literal format, whose arguments are never options; in the usual shapes of `test`, `[` and `[[`; and as an argument of a program with no dangerous option at all, from a short table (`echo` and similar). `printf` itself is not in that table, because of `printf -v`. Everywhere else it stays unknown. One deviation from the example: GNU `wc` and `du` read `--files0-from=FILE` and print its text in their errors, so `wc -l "$f"` still asks and says to add `--`, and `wc -l -- "$f"` runs. Of the report's other examples, `echo $PATH`, `echo "Hello $USER"` and `git commit -m "release $(date +%F)"` run; `kill -9 $(lsof -ti:3000)` still asks (the word could be `-1`, every process) and so does `npm test -- --grep "$T"` (the project's own script gets the word). A path built at run time raises Reviewed execution only while some folder is assigned stricter than where the command stands; a folder chosen at run time stays Reviewed.

| | Found | Status, commit and tests |
|---|---|---|
| **C1** braces and patterns hide options | `find . -delete{,}`, `find . -{delete,print}`, `rg {--pre=./x.sh,} foo`, `find . -delet?` ran as reads | Fixed, `0657f49`. Brace lists are spelled out before any tool rule reads the words, both as bash makes them (dropping empty words) and as zsh does (keeping them); past 256 words the command is unknown. A pattern that could start with `-`, or a run-time word, makes a read-only or changing verdict unknown unless the usability rule accepts it. `classify.test.ts` "second review C1" and "a word Glyph cannot know…", `executionReview.test.ts` "second review H1 and C1" and "words that cannot change the verdict stop asking" |
| **C2** programs that run a command string | Editors (`vim -c '!…'`, `emacs --eval`), `tar --to-command`, `--use-compress-program`, `--checkpoint-action`, `-I`, `zip -TT`, awk pipes to `"sh"`, `make` with `$(shell …)`, runners | Fixed, `bd761ff`. All unknown, with GNU tar's option starts, awk's pipes, `getline` from a command and `@load`, `make --eval`, `-f -` and `SHELL`, `bun -e`, `yarn node`, `python -m timeit`/`cProfile`/`pdb`, `go -toolexec`/`-exec`, `cargo --config`, `gradle -I` and Maven plugin goals. The shell command an editor runs is read as a command, so it reaches protection. `classify.test.ts` "second review C2", `executionReview.test.ts` "second review C2" |
| **H1** bare names | `mv infra infra-old`, `chmod -R 000 deploy`, `sort -oinfra/app.conf` ran beside or into a protected folder | Fixed, `0657f49`. Every plain word given to a program that takes paths is a name in the terminal's folder, attached option values with a folder part are paths; programs that open no files (`echo`, `printf`, `kill`) name none. `classify.test.ts` "second review H1", `executionReview.test.ts` "second review H1 and C1" |
| **H2** named installs | `yarn global add`, `pnpm --filter app add`, `pip install -r https://…`, `-e git+…`, `--index-url`, `gem install`, `cargo install`, `uv tool install`, `poetry self add`, `brew install` ran | Fixed, `8d77f58`. Options before the package manager's command are read with their values; each listed form and `bundle add`, `cargo add`, `pipx run`, `brew tap`, `composer require`, `pip download`/`wheel` ask. `classify.test.ts` "second review H2" |
| **H3** code planted for later | `printf -v x 'a[$(…)]'; let x`, `read x <<< 'a[$(…)]'`, `unset`/`declare` of such a subscript, `export LESS='+!…'`, `MANOPT`, `GOFLAGS` | Fixed, `8d77f58`. Each asks; `LESS` unless it only sets display options, `MAKEFLAGS`, JVM, Rust and Cargo flags and package index variables change what runs; compiler variables must be plain; make variables with shell punctuation ask. `classify.test.ts` "second review H3" |
| **H4** expansions kept as literal text | bash `$"-delete"`; zsh `$=X`, `$~X`, `$^X` | Fixed, `0657f49`: the dollar forms the shells read differently are built at run time (also `$+X`, `$[…]`). `shellParse.test.ts` and `classify.test.ts` "second review H4" |
| **H5** start-up and persistence writes | sed `w` files and the `w` flag, awk `print > "~/.zshrc"`, the LaunchAgents folder itself, `git init --template` | Fixed, `6077121`. sed scripts are read command by command (GNU `e` and the `e` flag ask); the folder itself, system folders in any case, editor, tmux, npm, yarn, netrc, systemd and autostart files are destructive; `git init --template` asks. `classify.test.ts` "second review H5" |
| **H6** deletes and sent files | `rsync --del`; `curl --data-urlencode k@file`, `--url-query`, `-H @file`, `--variable name@file` | Fixed, `6077121`. rsync's delete options in any start, curl's sent files in every form (a GET that sends one is a change), cookie and netrc files as credentials. Long options are read in every unambiguous start for GNU tools, git, pip, npm and less (only the options that make a command worse; `--dry-run` still counts only in full). `classify.test.ts` "second review H6 and M5" and "long options spelled by their start" |
| **M1** held output through the terminal chip | The terminal's scrollback went with the next message while output was held | Fixed, `f6d1870`. The terminal holds too, from the write until every held result from it is shared or the person chooses *Attach anyway*: its scrollback is not attached (the context inspector says why), Suggest leaves it out and Explain waits. `commandFollowup.test.ts` "second review M1", `AssistDialogs.test.tsx`, `TerminalAiComposer.interactions.test.ts` |
| **M2** usability | `echo $PATH`, `wc -l "$f"` in a loop, `git commit -m "… $(date +%F)"`, `npm test -- --grep "$T"` asked | Fixed, `0657f49`, `e33afca` (decision above). The reads and copies that rule alone had caught now say what they are: a content reader given a run-time file is sensitive, `cmp` is a reader, a run-time source of `cp`, `mv`, `install` or `ln` is unknown. `classify.test.ts` "second review M2", `executionReview.test.ts` "second review M2" and "words that cannot change the verdict stop asking" |
| **M3** write-then-run | `printf 'all:…' > Makefile && make` runs | **Limit**, not fixed: a file written by one part of a command and run by a later part (a makefile, `conftest.py` with pytest, `package.json` with `npm test`) is read as the project's own. A sound fix needs the classifier to follow every file each part writes into what the next part reads |
| **M4** customer data copied past the check | `cp /var/log/app.log /tmp/a.txt && cat /tmp/a.txt` ran and was analysed | Fixed within one command, `0fb7549`: `cp`, `mv`, `install`, `ln`, local `rsync`, `tar` and the compressors carry what their sources can hold (credentials ask; customer data holds the output). **Limit:** a copy made by one command and read by a later one is a plain read. `classify.test.ts` "second review M4", `executionReview.test.ts` "second review M4" |
| **M5** `--target-directory=` | `cp --target-directory=~/.ssh authorized_keys2` ran | Fixed, `6077121`, in every spelling (`-tDIR`, `--target=DIR`). `classify.test.ts` "second review H6 and M5" |
| **Low** ssh `-o` keywords | `-o ' ProxyCommand=…'` (leading space) and `-o 'Include …'` ran at a Trusted host | Fixed, `3016e4a`: keywords read as ssh reads them, for ssh, scp and `rsync -e`; settings that run or load something on this machine ask; rerouting settings make the target ambiguous; forwards open a tunnel; `-E` and `UserKnownHostsFile` are writes. `classify.test.ts` "second review, low: SSH settings…", `executionReview.test.ts` "second review, low: SSH settings at a host assigned Trusted development" |
| **Low** GNU sed `e` | `sed -n '$!e …'`, the `e` flag | Fixed, `6077121` (H5 row) |
| **Low** ncdu `-o` | `ncdu -o ~/.zshrc /` ran | Fixed, `67f33f2`, with `sar -o`, `nvidia-smi -f`, `units -L`, `zstdcat`/`zstd -o`, and `fuser -k`, `ss -K` as changes. `classify.test.ts` "second review, low: programs read as read-only…", `executionReview.test.ts` "second review, low: a read-only program that writes" |
| **Low** hidden characters | U+061C, U+180E, U+00AD, U+034F and the Hangul fillers missed | Fixed, `f81cbae`: every Default_Ignorable_Code_Point range, the line and paragraph separators, the Braille blank and the interlinear annotation characters; characters outside the basic plane count as one. `hiddenCharacters.test.ts`, `executionReview.test.ts` "review L4" |
| **Low** L2 nit | A scope named `constructor` labelled with a function | Fixed, `fde1c91`. `policy.test.ts` |
| **Low** Docker card | `/./etc`, `volume-opt=device=`, `--volumes-from`, `--device-cgroup-rule` had no host-access reason | Fixed, `f7e3ce3`; `docker volume create -o device=/` also ran on this computer's own engine at Trusted and now asks. `classify.test.ts` "second review, low: what a container gets of the host…", `executionReview.test.ts` "second review, low: a volume of a host folder" |
| **Low** firmlinks | `/System/Volumes/Data/Users/…` did not match `/Users/…` | Fixed with canonical paths, `26c3532` and `230af34`; `executionReview.test.ts` "second review: other spellings of an assigned folder", Rust tests in `guard_paths.rs` |

**Found while fixing** (each with a test that failed first): `rsync -e` bundles such as `-voProxyCommand=…`; `ssh -I`, `PKCS11Provider`, `SecurityKeyProvider`, `XAuthLocation`, `SmartcardDevice`, `Tag`, `-P` and the Canonical settings; xargs and `find -exec` giving their command no names (`echo ~/.ssh/id_rsa | xargs cat`); archives to standard output (`tar -cf - ~/.ssh | base64`); `sort --compress-program` and `--files0-from`; GNU `date -f`; `wget -i` and `--use-askpass`; `/usr/bin/time -o`; sqlite3 `.output` (also with `-readonly`), dot lines taken out of scripts (`.sy` is `.system`), `ATTACH` and `VACUUM INTO` (`47b0f24`). The database clients' `psql \!` and mysql `system` already asked. In the native command itself: `std::fs::canonicalize` looked up every part of a path during the review, so a name under `/net` could reach a server before any approval (`230af34`; its test failed first on `/net/example.invalid/x`, on a Mac where `/net` is not set up).

**Not reproduced.** None. Each finding, including those the report made by reading (M1, the ssh keywords, the hidden characters, H3's `MANOPT` and `GOFLAGS`, H6's `-H @file` and `--variable`, H4's `$~X` and `$^X`), was reproduced by a test that failed before its fix. The Docker rows were taken from probe 5 and checked again here with `invoke` mocked.

**Limits recorded this round.**

- Write-then-run within one command (M3), and a copy read by a later command (M4).
- Folders: a recursive read is judged by the folder's name, not what is in it; sensitivity relative to a folder the command moves to (`cd ~/.kube && cat config`) is not followed; `git diff --no-index /dev/null ~/.ssh/id_rsa` and `git show HEAD:.env` print files as plain reads.
- Not seen: aliases and functions, libxo output options on macOS tools, the person's shell state (§14), what a Docker volume made earlier binds, system package managers, `go get`/`go install`, `dotnet add package`, `asdf` and `mise`, `file -C`, `md5sum -c`, `glances` exports, `nvidia-smi` settings changes and `date -s` (which needs root, so asks as elevated).
- Canonical paths: a path under an automount folder or a network file system has no canonical form, so it counts as unknown (Reviewed where a stricter folder is assigned), and so does every path in a home folder on a network file system. On Linux, an automounter configured outside the usual folders, or a network share, is still looked up. The card gives such a path the reason for a path built at run time ("…so Glyph cannot tell which folder it is in"), not that the system could not resolve it.
- Conservative, still asking: `head -n "$N"`, `find … | xargs grep`, `find -exec chmod`, `cp .env.example .env`, `git ls-files | xargs …`, `fd -x`, a producer of more than one command, words after an ssh host, `make prod`, awk `/a|b/`, `wc -l "$f"` without `--`, and sqlite3's `.sh` read as shell.

**Tests and mutations for this round:** §11 and §12. Nothing in this section was run natively (§13).

## 17. Task provenance and the repository check (2026-12-31)

Roadmap §5b, on top of the execution review: `src/guard/repositoryProvenance.ts` (pure: states, comparison, wording, restore), `repositoryRead.ts`, and `repositoryIdentity` in `src/git/client.ts`.

- **The read.** Each review of a verified local folder reads the repository that folder is in: the worktree's top folder, its Git directory, the repository's shared one, and HEAD (a branch, or the commit a detached HEAD is at). These are three Git reads that run no hooks, filters or fsmonitor (`rev-parse --path-format=absolute --show-toplevel --git-dir --git-common-dir`, `symbolic-ref`, `rev-parse --verify`), the same reads the status bar makes. Outside a repository the result is "none". Any other failure (a timeout, a permission or ownership refusal) is "unknown", never a guess. An SSH host's repository is not read.
- **Every approval** binds the result. A branch switch, another worktree or repository, a detached HEAD that moved, or a read that now fails, between the review and Run, shows "The repository, branch or worktree changed since the review."; nothing runs. This holds for Ask Glyph, Suggest command, the Pilot, workflows and Retry.
- **Task Mode.**
  - A task records the workspace's repository at its start, as "Repository recorded" in its history. The card shows the branch; its tooltip shows the repository and, after a change, where the task started.
  - Commands are reviewed against that record. A command whose folder is on another branch, or in another worktree or repository, waits for approval even at Trusted development. The reason states the difference and what approving does ("If you approve, the task continues on feature."). The change goes into the task's history once.
  - After an approved command is sent, the task continues there ("Continuing after your approval").
  - A repository Glyph could not read is never adopted: while the read fails, every command asks. A task saved without a record, or with a damaged one, asks before it continues in a repository.
  - Production protected stays blocked.
- **The Pilot** reviews its steps against the running task's record. Without a task, it uses its own record, read when it starts in a local terminal. It continues on a changed branch only after an approved step is sent.
- **Automatic edits** were allowed for the task's repository. After a change, a reply's edits wait for review, and a warning says why. This applies to Glyph's file tools and to signed-in CLIs alike.

**Tests:**
- `repositoryProvenance.test.ts` (4) and `repositoryRead.test.ts` (2).
- `executionReview.test.ts` "task provenance and the repository check" (22).
- `client.integration.test.ts`, with real Git in a disposable repository: a subfolder, before the first commit, a linked worktree, a detached HEAD, a folder outside any repository, and a refused read.
- `taskMode.test.ts` "Task Mode provenance" (3).
- `TerminalPilot.test.ts` (3): a change, its approval, then the next step continuing on that branch; the task's record; no read over SSH.
- Source checks in `TerminalAiComposer.interactions.test.ts`.

**Mutation checks**, each caught:
- the change's reason removed;
- its message missing from the change list;
- the binding without the repository;
- SSH folders read;
- the Pilot not adopting;
- an unread repository adopted;
- a failed read taken as no change;
- adoption before the write was sent;
- a damaged record restored as "none";
- the detached flag left out of the comparison.

**Limits:**
- What a command will do is not followed. `git switch x && make deploy` is reviewed on the branch it starts on; the classifier still judges it.
- Git in another language: "not a git repository" is recognised in English only (as for `isRepo`), so a folder outside any repository reads as "unknown". This errs on the cautious side.
- When Git can be read neither at the task's start nor now, nothing is known to have changed, and nothing more is asked.
- A detached HEAD that moves (a rebase, commits on a detached HEAD) counts as a change, and asks once per move.
- The synchronous check right before the write does not read Git again; the full re-check a moment earlier did (§14, time of check).
- An SSH host's repository is not read, so approvals there are not bound to it. Every Pilot step over SSH asks anyway.
- **Native (lead, sandbox build, 2026-12-31): pass.** In the sandbox's `projects/relay` on `main`, a task recorded `main`. After `git switch -c fixture-feature` from another shell, Terminal steps' `pwd` asked: "The branch changed while the task ran: it was main, and it is now fixture-feature. If you approve, the task continues on fixture-feature." (`design/review/production-guard/23`). The branch changed again before *Approve and run*: "Nothing ran. The repository, branch or worktree changed since the review.", and the fresh card named `fixture-feature-2`. Approved, `pwd` ran and the task reads `relay · fixture-feature-2`. The sandbox's long-running AI fixture on port 1234 predates its Pilot replies, so a current copy ran on 127.0.0.1:1235 for this check, and the setting was put back. Not run natively: a linked worktree, automatic edits, and the tooltip. The card states the reason three times (the step, a line and the card), as it does for any reason: P2.

## 18. MCP on demand with bound approvals (2026-12-31)

PRODUCTION_GUARD gap 8: `src/mcp/binding.ts`, `src/mcp/servers.ts`, and the broker's `mcp.call`.

- **Servers start on demand.** Before, every message restarted every enabled server. Now a server starts once for each configuration, to discover its tools, and Glyph records their declarations: names, descriptions, input schemas and annotations, in local storage (`huskv2.mcp.tools`), never environment values or secrets. Later messages offer those tools without starting anything.
  - A server starts when a tool is called and it is not running, when its configuration changes, or when Settings checks it.
  - A running server that was started with another configuration is stopped first.
  - Two callers that need a server at once share one process; before, the second start could leave the first process running with nothing to stop it.
  - A record that is damaged, holds more than 256 tools or belongs to another configuration is not used. Removing a server forgets its record.
- **Fingerprints.** A server's fingerprint is a SHA-256 of what runs:
  - the program;
  - the arguments, in order;
  - the folder;
  - the environment;
  - the keychain references of its secrets, not their values;
  - its integration and read-only setting.

  The name, id and on/off state are not part of it. A tool's fingerprint covers its name, description, input schema and annotations.
- **Every approval is bound.** When a call is queued, Glyph stores its own binding with it: both fingerprints and the command line. The card shows "Server command" with that command line, quoted as a shell would read it. When the call is approved:
  - A changed configuration is refused before anything starts, so an approval never launches a program its card did not show: "Nothing ran: this integration's configuration changed since the action was proposed."
  - A tool that the server now declares differently is refused, after the server has started with the approved configuration.
  - An approval without a binding is refused.

  The tools offered to the model carry the binding the model saw. A binding that comes with a request can only make Glyph refuse; the queue always stores Glyph's own. The read-only GitHub integration still runs inline (Phase 09), and is refused like the others if its binding is stale.
- **A server that does not start** gives "Nothing ran" with the error verbatim, which also shows on the Settings health surface.

**Tests:**
- `binding.test.ts` (12), `servers.test.ts` (8) and `tools.test.ts` (1);
- `actionBroker.test.ts`: 3 new, and one updated so that its approved call carries a binding;
- `PendingMcpActionsReview.test.tsx`: 1 new.

**Mutation checks (14), all caught:**
- dropping either binding check;
- queueing without Glyph's binding;
- accepting an approval without one;
- starting the server before the configuration check;
- starting servers while building the model's tools;
- reusing a server, or a record, of another configuration;
- using the record for a call;
- leaving the secret references, or the key order, out of the fingerprint;
- hiding the card's command line;
- accepting a record with a malformed fingerprint;
- starting twice for two callers at once.

**Limits:**
- A secret replaced in the keychain under the same reference counts as the same configuration.
- A program that changes without a configuration change (a package fetched again by `npx -y`, or a binary updated in place) is noticed only if its tool declarations change.
- The record has the same trust as the server list beside it in local storage. Anything that can write it can add tool descriptions to what the model reads until the server next starts. A tool the server does not declare is refused when it is called.
- **Native: not run.** The AI fixture cannot make tool calls, so this is verified by tests only. It is on the Astra list (HANDOFF).

## 19. Signed-in CLIs in protected environments (2026-12-31)

PRODUCTION_GUARD gap 6: `src/guard/externalAgents.ts`, `streamChat` in `src/ai/client.ts`, and `cli_environment` in `src-tauri/src/ai_cli.rs`.

A signed-in CLI (Claude Code, Codex, Gemini CLI, Kimi Code) is a separate program. Glyph starts it with that CLI's own flags for no tools, but nothing holds it to them: there is no OS sandbox, and it runs as the user.

- **No CLI starts where the work is Production protected.** That is the workspace it would run in, a folder inside a protected one, or the terminal the conversation is about, by its folder or SSH host.
  - Every AI feature that can use a CLI goes through the same function, so this covers Ask Glyph, the Pilot, the follow-up, Explain and Suggest, notes, screen assist and AI review.
  - The reply says why: "Claude Code did not start: the workspace /srv/prod/api is Production protected. Glyph cannot hold a signed-in CLI to the flags that turn its tools off, so it does not run one there. Use an API or local model, whose requests Glyph makes itself, or change the assignment in Settings → Permissions."
  - API and local models are not affected: Glyph makes their requests itself, and the Guard reviews what they propose.
  - Reviewed execution, Trusted development and unknown infrastructure do not stop a CLI. What it proposes there goes through the broker and the execution review.
- **Restricted credentials.** A CLI no longer inherits Glyph's whole environment. It gets:
  - what a program needs to start: the search path, home and user, locale, temporary folders, proxy and certificate settings, `NODE_OPTIONS`, and Windows system locations;
  - its own sign-in and settings: `ANTHROPIC_*` and `CLAUDE_*` for Claude Code; `OPENAI_*` and `CODEX_*` for Codex; `GEMINI_*`, `GOOGLE_GENAI_*`, `GOOGLE_API_KEY` and the Google Cloud project and location for Gemini CLI; `KIMI_*` and `MOONSHOT_*` for Kimi Code.

  Kubernetes, cloud, Terraform, Vault, SSH-agent, Docker, GitHub, database and other providers' variables are left out. Cloud credentials stay only for a CLI that is set to reach its model through that cloud: `AWS_*` for Claude Code on Amazon Bedrock (`CLAUDE_CODE_USE_BEDROCK`), and Google credentials for Claude Code or Gemini CLI on Vertex AI (`CLAUDE_CODE_USE_VERTEX`, `GOOGLE_GENAI_USE_VERTEXAI`).

The terminal's location comes from `src/guard/terminalEvidence.ts`, split out of `executionTarget.ts`: it calls no native command, so Settings, which can use a CLI, needs no new grant (`windowCommands.test.ts`).

**Tests:**
- `externalAgents.test.ts` (5);
- `client.test.ts`: 1 new. No CLI starts in a protected workspace; an API provider there, and a CLI elsewhere, still run;
- Rust `ai_cli`: 3 new. What each CLI keeps; cloud credentials only with the switch; and a real process, started through the same command builder, that receives exactly the kept variables.

**Mutation checks (11), all caught:**
- the refusal removed from the send path;
- the workspace, or the terminal, left out;
- Reviewed refused as well, for the workspace or the terminal;
- API providers refused too;
- the environment not cleared;
- every variable kept;
- Bedrock's, or Gemini's Vertex AI, credentials kept without the switch;
- a switch read as on whatever its value.

**Limits:**
- This restricts credentials; it does not confine the CLI. A CLI still reads its own sign-in from its folder under HOME, so if it disregards its flags it can read the other files there (`~/.kube/config`, `~/.aws/credentials`, SSH keys). That is why it does not start in protected environments.
- Only the workspace and the terminal's location count, as on Run controls. A protected Kubernetes context, cloud profile or Terraform workspace counts for each command a CLI proposes (the execution review), not for whether the CLI starts.
- A Codex model provider whose key variable (`env_key`) has another name, or a CLI that needs another variable, must take it from that CLI's own settings.
- The check uses the active terminal. A feature that works for another terminal, such as the follow-up to a command in a background pane, is checked against the active one and the workspace.
- **Native: not run.** All four real CLIs are installed on this Mac, and the sandbox's search path cannot be made to prefer a stand-in reliably, so a mistake would send a real request. This is verified by tests, including a real process, and is on the Astra list (HANDOFF).

## 20. Agent orchestration: what each engine can do, and tasks across worktrees (2026-12-31)

Built by the lead as a scoped core of roadmap §6–7, in the final sprint's feature freeze. Tests only.

**What already ran tasks apart** (audited first, not rebuilt):
- Each terminal has its own conversation, and each conversation its own engine and model.
- Task Mode runs a task in its terminal's conversation, pinned to that terminal's folder, with the repository, worktree and HEAD it started in (§17).
- A worktree (PHASE10B §4) gives a task a folder and branch of its own: *Add worktree*, *Open in terminal*, then Task in that terminal's composer.
- Conversations and their tasks are kept and restored with their terminals, and *Stop* ends a task (for a CLI, its process).
- The AI review of a branch (PHASE10B §7) and Source Control's merge with its conflict actions (PHASE10B §5) review and integrate a task's branch. The person runs each.

**Built:**
- **What each engine can do in Glyph** (§6, `engineCapabilities.ts`). Settings → Models → a provider now ends with `[in_glyph]`: the engine, its actions, tasks, streaming, images, the conversation, Production protected, and Stop. Each comes from how Glyph runs it (`client.ts` and the CLI runners), not from what the engine can do elsewhere.
  - A signed-in CLI: "proposals only"; its own tools "turned off with the CLI's flags, which Glyph cannot enforce"; images not sent; Glyph's own conversation sent each turn, the CLI's sessions unused; and where the work is Production protected it "does not start there" (§19).
  - An API or local model: "the Glyph tools that are on; commands and changes go through the Production Guard", and "analysis and reviewed suggestions only" where protected.
- **Tasks in the Tab Navigator** (§7, `taskOverview.ts`). A terminal's row says when its conversation has a task: "task running" (or paused, completed, stopped), and "Task: <objective> (<engine>)" beside the folder and branch it already shows. Tasks in different worktrees can be told apart and reached from `tabs:`, and typing "task" finds them. The rows read only the session store.

**Deferred to a later release (operator approval, 2026-12-31, Phase 12 brief §6).** The requirements are kept in the roadmap (ENGINEERING_ROADMAP §7):
- one action that adds a worktree and starts a task there (today, the three steps above);
- handoffs with a summary, and comparing two tasks' implementations;
- review agents that start on their own;
- usage and cost per task;
- a workspace of its own for tasks.

**Tests:** the capability record for every provider (3); Settings → Models for a CLI and an API provider (2 extended); the Tab Navigator (1); a terminal's task (1). Mutations: 4 of 4 caught: a CLI said to run where protected; the wrong engine kind; tasks not found by their words; the conversation's own engine ignored.

**Native: not run.** Starting a task needs an engine; only the fixture provider may be used.
