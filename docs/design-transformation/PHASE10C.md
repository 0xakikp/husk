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

**The strictest wins** across the terminal's location, every folder the command moves to or names (a path inside a stricter folder raises the level, never lowers it), and every target. A trusted folder therefore never makes an unassigned cluster trusted. A name that looks like production adds a hint ("names never set protection; assign it…") and never a level.

A name typed in the command (`--context staging`) means the same target only on this computer and with the default configuration. On an SSH host, in a container, or with another kubeconfig or profile file, it is marked ambiguous: a Trusted development assignment does not apply to it, so it is Reviewed execution. Protected and reviewed assignments still apply.

## 3. Command classification

`src/guard/{shellParse,classify,classifyArgs,classifyTools,classifyInfra}.ts`. A supplementary safeguard that only adds caution: the policy decides, and nothing here can skip a review.

- It reads which programs a command would run through pipes, chains, subshells, command substitution, redirections, here-docs and wrappers (`sudo`, `env`, `xargs`, `watch`, `timeout`, `sh -c`, `ssh`, `kubectl exec`, `docker exec` and others), and labels each read-only, mutating, destructive or unknown. The worst part decides.
- It knows Kubernetes (kubectl, kubectx/kubens, Helm and tools that use the current context), containers, AWS, Azure, Google Cloud, Oracle Cloud, OpenStack, Terraform/OpenTofu/Terragrunt, Pulumi, Ansible, common Linux tools, SSH, databases and Git. A dry run or check mode lowers the risk only when every argument is literal.
- Unknown is never safe: a program it does not know, an alias or function, a program chosen at run time, a script, history expansion, text it cannot fully read and text with no command are unknown.
- It reports the infrastructure targets the command names or would use by default, the folders it moves to and the paths it names, whether the output can show secrets or customer data, and whether it runs elevated.
- It interprets tables and regular expressions only; it never generates code, so the strict CSP (no eval) holds.

## 4. The execution review

`src/guard/executionReview.ts`, `executionTarget.ts`, `ExecutionReviewCard.tsx`. `prepareExecutionReview(command, options)` reads only state Glyph already observes and never runs or sends anything. The card states the decision, the level in words and every fact with its status:

| Fact | Status |
|---|---|
| Command | Verified: exactly what will be sent |
| Terminal | Verified with its session token; a restart or reconnect needs a new review |
| Runs on | Verified for this computer or the SSH host the terminal reported; Unknown otherwise |
| Folder | Verified locally; Unverified over SSH (the remote shell's report) and for folders read from the command |
| Kubernetes context and namespace | Unverified: the terminal's default kubeconfig through the status bar's reader, or the command's own flags. Verified adapters are 10D |
| Cloud account, Terraform workspace, other targets | Unverified when read from the command; Unknown for a default Glyph cannot read |
| Resources, operation, potential impact | Unverified: read from the command text |
| Output goes to | Verified (the Pilot's provider and model) |

**Decision.** No running terminal: blocked, nothing can run or be staged. Production protected: blocked; *Insert at prompt* only for a verified terminal, its session and a single line. Reviewed execution: approval. Trusted development: approval when any trigger in §2 applies, or when the caller requires it (the Pilot over SSH); otherwise it runs.

Contexts are read only for a verified local terminal and only when the command uses a default context; an answer read while the terminal changed is discarded. Docker's built-in `default` context is this computer's engine and not a target.

## 5. Approval binding and invalidation

An approval binds the exact command, the terminal, its PTY, its session token (session, PTY and generation), the status bar's connection scope, local or SSH host, the folder, the prompt revision, the contexts in play with the namespace, the level and a fingerprint of the reasons. `checkApproval` names every difference ("The folder changed.", "The terminal showed a new prompt since the review, so something else may have run.", "The Kubernetes, Docker or cloud context changed.", "Protection assignments changed." …).

`reconfirmExecutionReview(review, options)` is the one re-check every path uses when Run or Approve is selected: it prepares the review again, compares the bindings, refuses a blocked review, refuses a Run that now needs approval, and ends with the synchronous `isBindingCurrent` right before the write. Anything that changed shows the fresh review with "Nothing ran." and what changed; nothing runs.

## 6. The four paths

- **A1 Ask Glyph's Run command** (`TerminalAiComposer.tsx`, `composerTerminalRun.ts`). The review is prepared before anything is written. A command the guard lets run at once is written only while the binding is current (`nextComposerRunStep`); anything else shows the card in the conversation, where *Approve and run* reconfirms. The separate SSH card is gone: an SSH host is a target like any other. Production protected offers *Insert at prompt* in the reviewed session and *Copy*. The Run control names where it goes and at which level ("This computer · /srv/app · Trusted development"). Output that may show secrets or data is never analysed automatically after the run (`mayAnalyzeAutomatically`). "Needs you" lists the level with the review.
- **A2 Suggest command** (`AssistDialogs.tsx`). The review is prepared when the suggestion arrives. Run reviews it again and submits to exactly the reviewed session (`submitTrackedTerminalCommand` with the scope it was reviewed in). Approval and blocked decisions show the card; Production protected offers *Insert at prompt* and *Copy* only. Insert now uses the verified, scope-bound staging instead of the active terminal's typer.
- **A3 Terminal Pilot** (`TerminalPilot.tsx`). Every step gets the review. Over SSH no step runs without approval, even on a trusted host. A step that Production Guard blocks stops the Pilot with *Insert at prompt* and *Copy*. A step is never offered when the Pilot's terminal, connection or folder changed while the model was choosing it. Approve reconfirms; the composer writes a step only with its current, unblocked review (`supervisedWriteAllowed`). The Pilot's local read-only allowlist still applies on top, and a step whose output can show secrets or customer data asks first, since that output goes to the provider.
- **A4 Workflows** (`execution.ts`, `WorkflowRunner.tsx`). The reviewed-command, target and scope-token checks stay. `executeWorkflow` now runs only what the guard allows: an approved review is reconfirmed, and without one only a run that needs no approval proceeds. The runner shows the review for the compiled command with each step classified, names the level next to Run, labels the button *Approve and run workflow* in Reviewed execution, and offers no Run for Production protected (*Insert at prompt* when it is one line, and *Copy*). Secret inputs never appear in the review.

## 7. AI edit auto-apply

`src/guard/autoApply.ts`. Auto-apply writes files, so it follows the policy: it works only where the workspace and every file it would write are Trusted development. A Production protected or Reviewed execution folder sends every edit to review, and the composer turns the toggle off with the reason ("Change it in Settings → Permissions"). Hook, CI, infrastructure, build and credential files never auto-apply under any level (`subscriptionAutoApplySafety.ts`, unchanged).

## 8. Settings → Permissions

The Production Guard section explains the three levels and the defaults. Protection assignments lists each target with its level, which can be changed in place, and *Remove*. *Assign* takes the kind, the provider or category, the folder, host or name, and the level. An invalid value is explained next to the field and the draft is kept; every change is announced. Settings search finds "Production Guard" and "Protection assignments". Settings reads only the policy and the stored assignments, so the Settings window reaches no new native command.

## 9. Suggest command focus

Closing Suggest command hands the keyboard back to where it was opened from, or to the active terminal when that is gone (the Command Center has closed by then), never to `<body>`. Escape closes it.

## 10. Hooks for the other 10C streams

- **External CLI agents (gap 6).** `autoApplyPolicy(workspace).level` (or `resolveProtection` with the workspace folder) tells the CLI launcher the workspace's level; in Production protected it should refuse unrestricted agent execution.
- **MCP (gap 8).** An approval can carry an `ApprovalBinding`-like fingerprint of the server's command, arguments and environment and be compared with `checkApproval`'s pattern before the call.
- **Remote file operations (gap 9).** `componentAssignment({ kind: "ssh-host", value })` gives an SSH host's level for remote edits.
- **User-initiated writes** (Retry on the failure strip, Tools hub installs, explorer and workspace `cd`, Remotes `ssh`) are not routed through the guard: the person starts each one. Retry re-submits a failed command, which may have come from AI, in the same verified scope.

## 11. Tests

Counts are from the full run on 2026-12-25 (below), with the one test added after it.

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

96 mutations, all caught. Each broke one rule by hand; the targeted tests ran, and the file was restored from its backup and compared byte for byte.

- **Policy (15):** the strictest level winning; a repeated target keeping its strictest level; the Reviewed execution default for an unassigned SSH host, an unverified location, a folder chosen at run time, and unidentified or unassigned infrastructure; an ambiguous name inheriting Trusted development; the most specific folder; raising assignments matching without regard to case, and trusted ones only exactly; a path in a stricter folder; a name setting the level; `user@host` and case for SSH; a cloud profile across providers.
- **Classification (10):** an unknown program and one chosen at run time; `rm` and `kubectl delete`; the worst part deciding; elevation; history expansion; text with no command, or that cannot be read fully; output that may show secrets or data.
- **Review, binding and reconfirmation (35):** Production protected blocking every AI run; staging only one line, and only on a verified terminal; nothing without a terminal; Reviewed execution asking; the caller's own requirement (the Pilot over SSH); each trigger under Trusted development (destructive, unknown, infrastructure changes, secrets in the output, a credential in the text, elevation, both older pattern lists, and output that can hold customer data on its way to a provider); the older check calling a production-looking name protection; each bound fact (command, terminal, PTY, session token, connection scope, local or SSH, folder, prompt revision, contexts and namespace, level, assignments) and the synchronous re-read; ambiguous names; Docker's `default`; the discarded context race; reconfirmation refusing a blocked review and a Run that now needs approval, and ending with the synchronous check; a credential making the output sensitive.
- **Auto-apply (4):** Reviewed execution, every file an edit writes, a local workspace folder, and the pending-edit gate.
- **The four paths (29):** A1's next step, the current binding, a blocked Pilot step, automatic analysis, the review before every write, reconfirmation, protected staging and the auto-apply toggle; A2's review before Run, Run offered only when allowed, reconfirmation, staging in the reviewed session and the focus return; A3 over SSH, the protected stop, its own allowlist, a stale approval and a step chosen for another terminal; A4 running only through the guard, never without the approval it needs, never when protected, never for another command or session, never on a stale review with or without an approval, no Run when protected, the review passed on, hidden secret inputs and protected staging.
- **Assignments (3):** an invalid assignment refused with its reason, the limit refusing instead of dropping, and validation on load.

The first round caught 86. Eight of the nine it missed now have tests (`classify.test.ts`, `executionReview.test.ts`): history expansion inside a harmless command; a protected command staged on an unverified terminal; a credential in otherwise read-only text, which also makes the output sensitive; a different PTY under the same session token; a new connection scope when the terminal looks local again; another SSH host within the same scope; a context named for an SSH host when both are trusted. The ninth removed the Pilot's own sensitive-output rule unnoticed: the guard already asks for secrets, and customer data had no test. That rule now lives in the guard, which asks before output that can hold customer data goes to a provider (caught), and the Pilot's copy is gone. `TerminalPilot.test.ts` also pins the Pilot's allowlist on its own: a change the guard would allow still waits.

## 13. Verified only by tests; native checks for the lead

Nothing here was run natively: this stream had no app build or launch. Every rule above is verified by tests and the mutations in §12 only. Native steps, on synthetic fixtures only (PRODUCTION_GUARD §7): the sandbox, the AI fixture `design/phase07/tools/fixture-ai.mjs` with its request log, a fake kube context in a synthetic `KUBECONFIG`, and an `ssh` stand-in shell function that starts a local subshell. No real infrastructure or credentials.

1. **Permissions** in Carbon, Graphite, AMOLED Black and Light: the three levels, the defaults, an empty list; assign a fixture folder Production protected (one reached through no symbolic link, for example `$HOME/guard-fixture` in the sandbox profile; on macOS `/tmp` is a link, §14), a fake context `fixture-staging` Reviewed execution and the stand-in host `fixture-relay` Trusted development; change a level in place; remove one; an invalid relative folder shows its reason. Keyboard only, then with VoiceOver. Settings search: "production guard", "kubernetes context".
2. **A1.** In the protected fixture folder, ask the fixture for a command and select Run: the card says Glyph will not run it, *Insert at prompt* stages it without Enter, *Copy* copies it, and nothing runs. Unassign the folder: `ls` runs at once and the Run control names "This computer · … · Trusted development"; `rm -rf build` (with an empty `build` folder in the fixture) shows the card. With the card showing, press Enter once in the terminal, then select *Approve and run*: nothing runs, and the fresh card says the terminal showed a new prompt. *Approve and run* on the fresh card runs it.
3. **Contexts.** Point `KUBECONFIG` at a synthetic file whose `current-context` is `fixture-staging` (server `https://example.invalid`), and define a `kubectl` stand-in function that only echoes, so nothing real runs even if a step is approved by mistake. When the status bar shows `fixture-staging`, ask for `kubectl get pods`: the card names `fixture-staging` Unverified, at Reviewed execution. Change the file's `current-context` to another fixture context with an editor, then select *Approve and run*: nothing runs, and the fresh card says "The Kubernetes, Docker or cloud context changed." Do not approve the fresh card.
4. **A2.** Suggest command from the Command Center: the target line, Run, the card for a destructive suggestion, protected Insert and Copy; close with Escape and with ×: the keyboard is back in the terminal.
5. **A3.** Diagnose in the trusted local folder: `pwd` runs without a card; a step such as `mkdir x` waits; in the protected folder the first step stops with Insert and Copy. Over the `ssh` stand-in (if Diagnose can start, PRODUCTION_GUARD §7 limits): every step waits, even for `fixture-relay` assigned Trusted development.
6. **A4.** A saved workflow in each level: Run, *Approve and run workflow*, and no Run with Insert and Copy; a secret input stays hidden in the card. Press Enter in the target terminal after the review, then Run: nothing runs, and the fresh review names the new prompt.
7. **Auto-apply.** In a protected workspace the composer's auto-apply toggle is off with the reason.

## 14. Known limits

- **Contexts are unverified until 10D.** Kubernetes comes from the terminal's default kubeconfig as the status bar reads it, or from the command's flags; cloud accounts and Terraform workspaces only from the command and its environment assignments. A default Glyph cannot read is unidentified, so Reviewed execution: in a trusted folder, plain `aws`, `gcloud`, `az` or `terraform` commands without explicit flags always ask.
- **Names are not unique across configurations.** A context or profile name typed for another kubeconfig, profile file, host or container is ambiguous (§2).
- **Docker.** Any context other than `default` (Docker Desktop's `desktop-linux`, for example) is an unassigned target and asks until it is assigned.
- **Folders match lexically.** A symbolic link into a protected folder is not resolved, so assign the path the terminal reports (on macOS `/tmp` is a link to `/private/tmp`).
- **The prompt revision** invalidates an approval at every new prompt, an empty Enter included.
- **Time of check and time of use.** The synchronous check runs right before the write; the native write itself does not re-check (gap 10).
- **The classifier cannot see** aliases, shell functions, scripts or `git` aliases; they are unknown and ask. Some names read stricter than they are (`git checkout feature/x` reads as possibly discarding work).
- **Assignments propagate** from the Settings window through the preferences sync; an approval made before the change is invalidated by the level and assignment fingerprint.
- **Retry and user-initiated writes** (§10) are not reviewed.
- **Workflows in Production protected** offer no Run, even one the person wrote; *Insert at prompt* (one line) and *Copy* remain. Allowing an explicit approval for the person's own workflows is the alternative, and a decision for the lead.
