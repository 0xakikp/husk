# Production Guard · audit of AI execution paths (2026-12-24)

Requirement: [ENGINEERING_ROADMAP](ENGINEERING_ROADMAP.md) §Production Guard and AI execution safety (mandatory; a Phase 12 security gate and a release condition).

**Status:**
- The read-only audit is complete (§2–§4). It changed nothing; §3 and §4 describe the paths as they were audited.
- The six interim fixes in §5 are done (2026-12-24). §7 gives what changed, the tests and mutations, the native checks and the limits found. They covered the paths that ran a command or sent data without the approval the requirement asks for.
- Everything else is assigned to 10C, 10D or 11. The guard itself is built in [PHASE10C](PHASE10C.md) (2026-12-30): three protection levels (§2), the classifier (§3) and one execution review for A1–A4 and Retry (§6). Retry runs with Enter only where the review allows it at Trusted development in a verified local terminal; elsewhere it types the command at the prompt, and the failure note says so (a toast). The limits are in §14 and §16.
- §6 is the first draft of the enforceable boundaries and limitations that must be documented before any release.

**Method:** a full read-only sweep of the renderer and the native commands, with file and line references. The writer then re-read every claim that drives a decision. In the tables, **re-read** marks those claims and **sweep** marks the rest. No command was run against any infrastructure, and nothing destructive was tried.

## 1. What Production Guard must govern

AI-originated and automated actions:
- Ask Glyph replies, Terminal Pilot, Task Mode and auto follow-up;
- workflows and MCP integrations;
- external CLI coding agents;
- AI file edits.

Commands the user types are never intercepted.

## 2. Where enforcement lives today

| Finding | Evidence | Checked |
|---|---|---|
| **Every gate is in the TypeScript renderer.** `pty_write`, `ai_cli_start`, `write_file` and `ssh_write_file` make no origin or content check of their own. All native commands are exposed to the main and Settings windows (since PHASE11 §1, the Ask window, browser pages and remote origins reach none, and Settings reaches what its code imports). A compromised renderer would bypass every gate | `src-tauri/src/pty.rs`, `ai_cli.rs`, `lib.rs` handler list, `capabilities/default.json` | sweep |
| **Content Security Policy is off** (`"csp": null`); strict since PHASE11 §2 | `src-tauri/tauri.conf.json` | re-read |
| **No environment tiers or protection assignments.** The only "protected" signal is a name match, `/prod\|production\|live/i`: exactly the inference from names alone that the requirement rules out as a basis | `src/terminal/envSignals.ts` | sweep |
| **A terminal approval is bound to `{ptyId, isRemote, host, cwd}` only.** It does not include the session generation, Kubernetes context or namespace, cloud profile, Terraform workspace or environment | `src/ai/terminalTarget.ts` | sweep |
| **Remote identity** is the SSH alias parsed from the typed command, or an optional shell-integration marker. `kubectl exec`, `gcloud compute ssh`, `aws ssm`, `tsh` and nested hops are not recognized as remote | `src/terminal/remoteShell.ts`, `src/terminal/registry.ts` | sweep |
| **The Context Bar only reads** (kubeconfig path, Docker context, cloud flags seen in commands). Switching a Kubernetes context in Glyph changes in-app state only, and the `kubectl config use-context` helper has no callers | `src-tauri/src/terminal_context.rs`, `src/kubernetes/client.ts` | sweep |

## 3. Inventory

### Commands written to a terminal

| Path | Trigger and gate today | Binding at execution | Checked |
|---|---|---|---|
| **A1 Ask Glyph "Run command"** on a code block | One click sends the command. A review card appears only when a pattern flags it (environment review, dangerous-command check), or for a folder mismatch or an SSH terminal without a remote workspace. The card shows the message and the command, but no terminal, host, folder, Kubernetes or cloud facts | Re-validates session, task and the four target fields; refuses a busy terminal, a prompt that is not ready, or a typed draft | sweep |
| **A2 Suggest command (AI) → Run** | Runs the suggestion in whatever terminal is active (`runInActiveTerminal`). There is no pattern check, no target binding and no card; Insert stages it without Enter | Runner readiness only | re-read |
| **A3 Terminal Pilot / Diagnose** (SSH diagnosis and local task steps) | The user starts it. Each step the model proposes runs **automatically, with no per-step approval**, if it matches a read-only allowlist (`pwd`, `ls`, `cat`/`head`/`tail` of relative non-sensitive paths, `git status`/`branch`/`remote -v`/`rev-parse`, toolchain `--version`), up to 8 steps. Other steps wait for "approve & run", whose card shows no host, folder or terminal. Over SSH the step skips the SSH confirmation card (`supervisedRemote: true`) | Re-checks pty, host, folder and busy state | re-read |
| **A4 Workflows** | The review shows Local or SSH host, terminal, folder and the exact command. AI workflow proposals are inert drafts | The compiled command must equal the reviewed one; the target and a scope token (session, pty, generation) are re-checked. This is the best-bound path, but it has no infrastructure classification | sweep |
| **A5 Staging and retry** | Staging never sends Enter. Retry is an explicit user action | Scope-bound | sweep |
| **A6 Interrupts** | Ctrl+C from the follow-up bar (with a confirmation) and the task strip | Active terminal | sweep |
| **A7 User-initiated typing** (tools hub, `cd` from the explorer, remotes) | User clicks, not AI | The raw typer has no checks | sweep |
| **A8 Terminal output** (Glyph's shell reports: OSC 7, 133, 777, 778, 779, 781) | Neither the person nor AI: anything a terminal displays. `husk cp` typed a command built from output into the shell; **removed** (`844ec56`). The same unauthenticated reports also moved the folder, ended commands and SSH, set the command line, said a terminal was local again, replaced cluster context and opened files (PHASE11 §7). **Now each shell gets a key; once it has reported with it, unkeyed reports that change state are ignored, and any other bridge request is offered with a button.** The key guards against displayed text, not against programs the shell runs | A keyed report, or the person's click | native |

### Files

| Path | Gate today | Checked |
|---|---|---|
| **B1 Broker edits** (API tools; CLI `husk-action` and `husk-edit`) | Needs the conversation's workspace edit access, off by default. Edits are queued for review; applying re-checks access and the workspace or SSH host; a change set takes a Git checkpoint first | sweep |
| **B2 Auto-apply** | Opt-in per conversation and folder, off by default, local only. Excludes overwrites, remote files, more than 4 files or 100,000 characters, and protected paths. **The protected list misses files that run code or configure infrastructure:** Git hook managers (`.husky`), Makefiles, Terraform, CI configuration other than `.github`, `.npmrc`, cloud and Kubernetes credentials folders | re-read |
| **B3 Project Lens `git status`** (model-requested inspection) | Runs without approval. Since 2026-12-25 every status read Glyph runs for itself (Project Lens, Source Control, the status bar) turns `core.fsmonitor` and hooks off and takes no optional locks, as checkpoints and patches do (PHASE10B §11). Clean filters still run, for Git LFS | re-read |

### Integrations and agents

| Path | Gate today | Checked |
|---|---|---|
| **C1 MCP spawn** | With MCP tools on (the default), every enabled server is connected on each send. The environment is cleared to an allowlist that keeps `HOME` and Docker settings. No sandbox. Since 2026-12-31 a server starts once for each configuration to discover its tools, then only for a call when it is not running (PHASE10C §18) | sweep |
| **C2 MCP calls** | Queued for approval, bound to the conversation. **Exception:** the built-in GitHub integration marked read-only runs inline (a Phase 09 decision, relying on the server's own read-only mode). The card shows "server · tool" and the input; execution does not re-check the server's command, arguments or environment. Since 2026-12-31 each approval is bound to the server's configuration and the tool's declaration, the card shows the server's command line, and a changed configuration is refused before anything starts (PHASE10C §18). Since the Phase 12 audit, a call is refused, with nothing run, where the conversation's workspace or the tool's own is Production protected, links resolved; the read-only GitHub integration is the one exception ([PHASE12_AUDIT.md](PHASE12_AUDIT.md)) | re-read (exception), sweep (rest) |
| **D External CLI agents** (Claude, Codex, Gemini, Kimi) | Started with each CLI's own flags for no tools, no MCP and no user configuration. Codex also runs read-only with a deny-all hook and is stopped if it reports a tool event. **The process inherits Glyph's whole environment**: Kubernetes, cloud and SSH-agent variables and tokens pass through. It runs in the workspace with no OS sandbox, so tool denial rests on each CLI honoring its flags. Since 2026-12-31 a CLI gets only what it needs to start and its own sign-in, and none starts where the workspace or terminal is Production protected (PHASE10C §19). Since the Phase 12 audit, that check resolves links before it compares folders, and no CLI starts in the workspace. Each starts in an empty folder of Glyph's, because each adds what it finds where it starts to every request, outside the context the user reviewed. Measured against a local request logger: Claude Code sends the folder's path, Git status and recent commit subjects; Codex sends AGENTS.md verbatim; Gemini sends a listing. Codex's project instructions are also off. Codex still sends the user's own `~/.codex/AGENTS.md`, and inside a home folder that is a Git repository Claude Code reports that repository ([PHASE12_AUDIT.md](PHASE12_AUDIT.md)) | re-read (environment), sweep (flags), measured (start folder) |
| **E Remote files** | A fresh `ssh <alias>` per operation, with paths contained by `realpath`. It does not reuse the terminal's port, jump host, identity or config options, so it can reach a different endpoint than the terminal | sweep |

### Data sent to providers

| Path | Today | Checked |
|---|---|---|
| Normal sends | Terminal tail, current file and selection, re-scanned; sensitive or oversized items wait behind "Send anyway" | sweep |
| **Auto follow-up** (on by default) | Sends the command's result automatically, through the **global default provider, not the provider the conversation pinned**, which conversations promise never to change silently | re-read |
| **Explain last error** | The dialog can hold sensitive output for review, but neither of App's callers says when output is sensitive, so it sends at once | re-read |
| **Suggest command** | Sends the active terminal's tail without the sensitivity scan | re-read |
| Pilot steps, command results, MCP receipts | Sent or re-sent as conversation history | sweep |
| Detection | Pattern-based, with no redaction. Tool results that match secrets are withheld | sweep |

## 4. Gaps

1. **One-click execution without target facts.** A1 and A2 show the command but not where it will run. A2 has no checks at all. (10C. The Pilot's card now names its target, §7.)
2. **Pilot runs steps without per-step approval**, over SSH too, where it also skips the SSH card. **Closed over SSH (§7).** Locally, allowlisted read-only steps still run without a card, as §5 decided.
3. **Auto-apply can write files that run later** (hooks, build and CI configuration) or that hold infrastructure configuration. **Closed (§7).**
4. **Approvals are not bound** to generation, Kubernetes, cloud, Terraform or environment; a context switch or reconnect in the same terminal keeps them valid.
5. **Protection is inferred from names**, with no explicit assignments.
6. **External CLI agents inherit credentials**, and Glyph cannot constrain them. **Restricted (PHASE10C §19, 2026-12-31):** a CLI gets only what it needs to start and its own sign-in, and none starts where the workspace or terminal is Production protected. It is still not confined.
7. **Data reaches a provider without review or against the pin:** follow-up, Explain and Suggest. **Closed (§7).**
8. **MCP:** servers spawn on every send; approvals are not bound to the server's configuration. **Closed (PHASE10C §18, 2026-12-31):** servers start on demand, and each approval is bound to the server's configuration and the tool's declaration.
9. **Remote file operations** can reach a different endpoint than the terminal.
10. **The renderer is the only enforcement point.** Since PHASE11 the CSP is on and other windows' reach is cut, but the main window's commands still take caller-chosen arguments.

## 5. Decisions

**Interim fixes, straight after Focus Mode and its visual refinement** (each with tests and mutation checks; done, §7):
- **Pilot (gap 2):** on an SSH target no step runs without the user's approval. The step card names the host and folder and says that the output goes to the provider.
- **Auto follow-up (gap 7):** uses the conversation's pinned provider and model.
- **Explain last error (gap 7):** sensitive output waits for review before it is sent.
- **Suggest command (gap 7):** a sensitive terminal tail is left out of the request, and the user is told so.
- **Auto-apply (gap 3):** hook, build, CI, infrastructure-as-code and credential paths always go to review.
- **Target identity (found during Focus Mode, 2026-12-24):** the app's active terminal follows the pointer and the pane commands only. Keyboard focus moved into another pane by Tab or by assistive technology leaves the active terminal on the old pane, so Ask Glyph would read and run in a pane the user is not in. The pane takes the active role when its terminal receives focus by any route.

**10C (Production Guard enforcement):**
- the policy levels, explicit protection assignments and the conservative default (gaps 4 and 5);
- one execution review for every path, with the verified target facts and approval invalidation (gaps 1 and 4);
- command classification for the listed tools and shell forms, failing conservatively;
- external agents: environment scrubbing that keeps each CLI's own model sign-in, restricted credentials, and disabling unrestricted agent execution in protected environments (gap 6). Done 2026-12-31 (PHASE10C §19);
- MCP: spawn on demand, and bind each approval to the server's configuration (gap 8). Done 2026-12-31 (PHASE10C §18);
- remote file operations reuse the terminal's connection options (gap 9);
- Git runs with `core.fsmonitor` and hook overrides wherever Glyph runs status for itself (B3). Done 2026-12-25 for every status read (PHASE10B §11).

**10D:** verified Kubernetes, cloud and Terraform target facts for the review. Cloud and Terraform defaults come from the terminal's selection since 2026-12-31 (PHASE10D §2); the names are not checked with a provider.

**11:** CSP and per-window command scoping (gap 10; done in PHASE11 §1–§2), and the infrastructure acceptance project on synthetic fixtures.

## 6. Enforceable boundaries and limitations (draft)

- **Enforceable:** what Glyph itself writes to a terminal, writes to a file, sends to a provider, and calls through MCP. These are the paths in §3.
- **Not enforceable today:**
  - an external CLI agent beyond the flags it honors, since there is no OS sandbox. So none starts in a protected environment, and each gets only its own credentials (PHASE10C §19);
  - an MCP server process once it runs;
  - anything a compromised renderer does.
- **Classification** is a supplementary safeguard, never the boundary.
- **Manual typing** is never governed.

This section is completed, and checked by the Phase 12 audit, before any release.

## 7. The interim fixes, as built (2026-12-24)

All six fixes in §5 are in. Each has tests, and the 42 hand-written mutations across them are all caught, by the harness [FOCUS_MODE](FOCUS_MODE.md) §4 describes.

| Fix | What changed | Code | Tests |
|---|---|---|---|
| **Pilot over SSH** (gap 2) | On an SSH target every step waits for approval, however harmless it looks. Every approval card lists where the step runs (the host, or this computer), the folder, and the provider and model its output goes to. Over SSH the folder is the one the remote shell reported, as the status bar shows it. Otherwise the card says "not reported by the remote shell": a shell without integration reports none, and the local folder would be wrong. The separate SSH card stays skipped, because the Pilot's card is that approval. | `terminal/TerminalPilot.tsx` | `TerminalPilot.test.ts` |
| **Auto follow-up** (gap 7) | Uses the conversation's pinned provider, model and endpoint, as a normal send does. A pinned provider that is gone is reported, never swapped. Until the conversation is pinned it follows Settings. | `ai/commandFollowup.ts` | `commandFollowup.test.ts` |
| **Explain last error** (gap 7) | The dialog scans the output itself, so whoever opens it, output that may hold a secret waits behind "Analyze anyway", which names what was found. An approval covers that output only, never the next one. | `ai/AssistDialogs.tsx`, `ai/assist.ts` | `AssistDialogs.test.tsx` |
| **Suggest command** (gap 7) | A terminal tail that may hold a secret is left out of the request. The request tells the model so, and the dialog tells the user what was found. | `ai/assist.ts`, `ai/AssistDialogs.tsx` | `AssistDialogs.test.tsx` |
| **Auto-apply** (gap 3) | These always go to review: hooks that run code by themselves (Git hook managers, direnv, mise, dev containers), credentials and secrets, CI configuration, infrastructure and deployment configuration, build configuration that can run code, and dependency manifests. The reason names the file and why. Every auto-apply write goes through this one check. | `ai/subscriptionAutoApplySafety.ts` | `subscriptionAutoApplySafety.test.ts` |
| **Target identity** | A pane takes the active role whenever its terminal gets the keyboard, by any route: a click, Tab, a pane command or assistive technology. The pane's overlays sit outside the terminal and do not count. | `Terminal.tsx` | `Terminal.contextMenu.test.ts` |

**Native verification** in the sandbox, against the AI fixture with its request log. Evidence: `production-guard/01`–`04` ([index](../../design/review/production-guard/README.md)).
- **Target identity.** In a three-pane split, keyboard focus moved into pane 1 through the accessibility API, as assistive technology moves it, with no click. The header moved from "Terminal 3 · focused" to "Terminal 1 · focused" (`01`). The next check's command was typed there, and Explain read that pane.
- **Explain.** A failing command printed a synthetic bearer token. Explain held the output ("may contain a token, password, or another secret (bearer token). Glyph has not sent it"), and the fixture received nothing. "Analyze anyway" then sent exactly one request (`02`).
- **Suggest.** With the same output on screen, the dialog said the terminal's output was left out (bearer token). The request carried "(left out: it may contain a secret)" and no token (`03`). The fixture's canned reply has several lines, so the dialog also refused to stage it, as designed.
- **Pilot over SSH: not shown natively.** A stand-in for `ssh`, a shell function that starts a plain local subshell, made Glyph treat the terminal as SSH to `fixture-relay`; no host was contacted. Diagnose then refused to start: "Terminal is busy" (`04`). See the limits below.
- The normal send path held the same terminal output behind "Send anyway" ("Possible bearer token"), as before.

**Limits found while verifying:**
- **Remote Diagnose cannot start in an interactive SSH session.** Glyph sees the `ssh` command as still running, so Diagnose reports a busy terminal. With shell integration on the server, the end-of-command mark that would clear "busy" also ends the remote state and forgets the host, and the Pilot would stop at "The SSH host is unknown". Either way it fails closed, and today no Pilot step reaches an SSH host. The SSH rule and its card are verified by tests and mutations only. A usable remote Diagnose needs verified remote targets (10D).
- **Over SSH the Pilot's prompt gives the model the last local folder** as the working directory when the remote shell reports none. The card does not repeat it. This goes with the verified remote targets in 10D.
- **Closing Suggest command leaves the keyboard nowhere.** The dialog does not return focus to where it was opened from, as the Command Center does. This predates the fixes.
- **Not verified natively:** the follow-up's pinned provider (the sandbox has one provider) and auto-apply (it needs edit access and a model that proposes edits). Both are covered by tests and mutations.
