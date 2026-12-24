# Production Guard · audit of AI execution paths (2026-12-24)

Requirement: [ENGINEERING_ROADMAP](ENGINEERING_ROADMAP.md) §Production Guard and AI execution safety (mandatory; a Phase 12 security gate and a release condition).

**Status:**
- The read-only audit of today's paths is complete (§2–§4). It changed nothing.
- §5 lists the interim fixes, scheduled straight after Focus Mode. They cover the paths that run a command or send data without the approval the requirement asks for.
- Everything else is assigned to 10C, 10D or 11.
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
| **Every gate is in the TypeScript renderer.** `pty_write`, `ai_cli_start`, `write_file` and `ssh_write_file` make no origin or content check of their own. All native commands are exposed to the main and Settings windows. A compromised renderer would bypass every gate | `src-tauri/src/pty.rs`, `ai_cli.rs`, `lib.rs` handler list, `capabilities/default.json` | sweep |
| **Content Security Policy is off** (`"csp": null`) | `src-tauri/tauri.conf.json` | re-read |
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

### Files

| Path | Gate today | Checked |
|---|---|---|
| **B1 Broker edits** (API tools; CLI `husk-action` and `husk-edit`) | Needs the conversation's workspace edit access, off by default. Edits are queued for review; applying re-checks access and the workspace or SSH host; a change set takes a Git checkpoint first | sweep |
| **B2 Auto-apply** | Opt-in per conversation and folder, off by default, local only. Excludes overwrites, remote files, more than 4 files or 100,000 characters, and protected paths. **The protected list misses files that run code or configure infrastructure:** Git hook managers (`.husky`), Makefiles, Terraform, CI configuration other than `.github`, `.npmrc`, cloud and Kubernetes credentials folders | re-read |
| **B3 Project Lens `git status`** (model-requested inspection) | Runs without approval, and without the `core.fsmonitor` and `core.hooksPath` overrides that checkpoints and patches use. Source Control runs the same status on the same repository, so this adds no new surface; the hardening belongs to Git as a whole | re-read |

### Integrations and agents

| Path | Gate today | Checked |
|---|---|---|
| **C1 MCP spawn** | With MCP tools on (the default), every enabled server is connected on each send. The environment is cleared to an allowlist that keeps `HOME` and Docker settings. No sandbox | sweep |
| **C2 MCP calls** | Queued for approval, bound to the conversation. **Exception:** the built-in GitHub integration marked read-only runs inline (a Phase 09 decision, relying on the server's own read-only mode). The card shows "server · tool" and the input; execution does not re-check the server's command, arguments or environment | re-read (exception), sweep (rest) |
| **D External CLI agents** (Claude, Codex, Gemini, Kimi) | Started with each CLI's own flags for no tools, no MCP and no user configuration. Codex also runs read-only with a deny-all hook and is stopped if it reports a tool event. **The process inherits Glyph's whole environment**: Kubernetes, cloud and SSH-agent variables and tokens pass through. It runs in the workspace with no OS sandbox, so tool denial rests on each CLI honoring its flags | re-read (environment), sweep (flags) |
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

1. **One-click execution without target facts.** A1 and A2 show the command but not where it will run. A2 has no checks at all.
2. **Pilot runs steps without per-step approval**, over SSH too, where it also skips the SSH card.
3. **Auto-apply can write files that run later** (hooks, build and CI configuration) or that hold infrastructure configuration.
4. **Approvals are not bound** to generation, Kubernetes, cloud, Terraform or environment; a context switch or reconnect in the same terminal keeps them valid.
5. **Protection is inferred from names**, with no explicit assignments.
6. **External CLI agents inherit credentials**, and Glyph cannot constrain them.
7. **Data reaches a provider without review or against the pin:** follow-up, Explain and Suggest.
8. **MCP:** servers spawn on every send; approvals are not bound to the server's configuration.
9. **Remote file operations** can reach a different endpoint than the terminal.
10. **The renderer is the only enforcement point**, and CSP is off.

## 5. Decisions

**Interim fixes, straight after Focus Mode and its visual refinement** (each with tests and mutation checks):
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
- external agents: environment scrubbing that keeps each CLI's own model sign-in, restricted credentials, and disabling unrestricted agent execution in protected environments (gap 6);
- MCP: spawn on demand, and bind each approval to the server's configuration (gap 8);
- remote file operations reuse the terminal's connection options (gap 9);
- Git runs with `core.fsmonitor` and hook overrides wherever Glyph runs status for itself (B3).

**10D:** verified Kubernetes, cloud and Terraform target facts for the review.

**11:** CSP and per-window command scoping (gap 10), and the infrastructure acceptance project on synthetic fixtures.

## 6. Enforceable boundaries and limitations (draft)

- **Enforceable:** what Glyph itself writes to a terminal, writes to a file, sends to a provider, and calls through MCP. These are the paths in §3.
- **Not enforceable today:**
  - an external CLI agent beyond the flags it honors, since there is no OS sandbox;
  - an MCP server process once it runs;
  - anything a compromised renderer does.
- **Classification** is a supplementary safeguard, never the boundary.
- **Manual typing** is never governed.

This section is completed, and checked by the Phase 12 audit, before any release.
