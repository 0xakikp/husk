# Husk

<p align="center">
  <img src="public/logo.png" alt="Husk logo" width="88" />
</p>

<p align="center">
  <strong>A terminal-native workspace for code, context, and calm focus.</strong><br />
  Keep your shell, editor, AI, notes, and operational tools in one place.
</p>

---

Husk is a desktop workspace built for people who spend their day close to a terminal. It does not treat the shell as an afterthought beneath an editor: the terminal is the centre of the application, with the surrounding tools there when they help and out of the way when they do not.

Open a folder, run a command, inspect its output, edit a file, ask a focused question, save a note, or check an integration—without turning your work into a trail of browser tabs and disconnected windows.

## Why Husk

Most developer tools make you choose a primary surface: an editor with a hidden terminal, a terminal with a few panes, or an AI chat that has no real awareness of your working environment. Husk is designed as one workspace instead.

- **The terminal stays first-class.** Tabs, pane splits, searchable history, command context, and live output are part of the main flow.
- **AI belongs beside the work.** It can use the context you deliberately attach, explain terminal output, work with workspace files when permitted, and guide people through Husk itself.
- **The workspace remains yours.** Preferences, project memory, notes, and connection setup are local by default; every powerful integration is visible and configurable.
- **The interface stays quiet.** Husk favours a compact, keyboard-first, terminal-native visual language over a dashboard full of decorative cards.

## What you can do

### Work from the terminal without losing context

- Run multiple terminal tabs, split a tab into panes, and restore sessions and working directories between launches.
- Ordinary shell clears keep previous output in scrollback. **Clear screen** redraws a verified shell prompt without submitting its draft; **Erase scrollback…** is a separate confirmed action. Optional **Restore terminal history** saves bounded, local plain-text output between launches—not running processes or commands. Search for it in Settings to opt in, set retention, or delete saved output. See [terminal history](docs/TERMINAL_HISTORY.md) for privacy and recovery limits.
- Use shell integration to understand command boundaries, current working directory, exit status, and recent command output.
- Search terminal history and terminal output, get command suggestions, and ask AI to explain a failure or propose a command.
- Browse long output with the right-edge **scrollbar**: dragging scrolls immediately. For optional look-before-jumping navigation, enable **Preview** or **Alt/Option-drag**, pull left for finer movement, and release to jump. **Latest** follows incoming output; **Reading place** returns after a jump. Press **F6** for keyboard navigation and **?** for help. Command jumps use observed, retained shell boundaries; nothing executes. See [terminal history](docs/TERMINAL_HISTORY.md#navigate-long-output).
- Start a **Task**, then choose **Terminal steps** when the objective needs investigation in the shell. On an SSH terminal, where a local workspace Task is intentionally unavailable, use **Diagnose** for the same supervised command loop. With an API-backed model or signed-in CLI subscription, Husk runs one narrow, observable command at a time in the terminal you selected, waits for the real result, and adapts the next step. Every command and output remain visible; anything outside the diagnostic allowlist, any protected environment, and any state-changing action stops for explicit approval. The model only plans—Husk owns and validates terminal execution.
- Open **Beautiful Logs** from `⌘/Ctrl K`: formatted live terminal output appears in a lower inspector split, with filters for all, info, warnings, and errors. It is a focused view of the active terminal—not an endless, separate log archive.
- Read the bottom bar at a glance: current command state, workspace folder, Git branch and status, CPU, memory, system load, battery, and clock.

### Keep code and workspace tools close

- Browse files, open and pin editor tabs, and work in a Monaco-based code editor with find/replace, syntax support, Vim mode, minimap, sticky scroll, line controls, and configurable typography.
- Search recursively with **Files / Contents**, show hidden files, reveal the active file, and refresh without collapsing folders. Workspace search works without external search CLIs; limits and errors stay visible. See [Files and search](docs/FILES_AND_SEARCH.md) for scope, keyboard controls, Trash support, and remote-operation requirements.
- Review diffs and proposed changes without leaving the workspace.
- Use Source Control, workspace bookmarks, clipboard history, quick switching, and the `⌘/Ctrl K` command palette to move through work quickly.
- Store Markdown notes in the **Vault**. Recently opened notes and folders are easy to scan, while the rail stays compact enough to leave open.
- Connect saved SSH hosts, browse with SFTP, and configure port forwarding from the same workspace.
- Open **Tools** in the sidebar for utilities, infrastructure integrations, and local JSON plugins. Custom views require explicit command review, refresh only with opt-in, and offer reviewed, local-only staging for row actions. See [Tools and custom plugins](docs/TOOLS.md) for the format, limits, and safety boundaries.

### Use AI with clear boundaries

Husk AI is available as a docked terminal composer and as a dedicated full-screen AI workspace with named sessions. It can include the active terminal, the current file, a selection, attachments, or a particular command result—only when those context chips are enabled.

Conversations and drafts are saved locally in a transactional archive, with token updates batched per chat. Existing history migrates automatically; failed saves remain queued with a visible retry action, and normal window closure waits for pending saves. Chat attachments and action reviews remain associated with the conversation that requested them. Long requests reserve space for the model's response and show when older messages are left out of the context.

Image attachments are sent as image inputs to API models that support vision. Signed-in CLI chat does not currently forward images; use a vision-capable API model for screenshot questions.

**Project Lens** gives a selected workspace a reliable first introduction. Husk prepares a bounded local snapshot from the root structure, known manifests, package commands, a short README excerpt, and Git state; it never crawls the repository or opens credential files. The snapshot is visible as removable context before it reaches a model. Use **Understand project** in an empty workspace chat or `/project` in an existing conversation to ask either an API-backed or signed-in subscription model for a grounded orientation.

**Task Mode** turns a clear request into a persistent, supervised piece of work. Enter an objective in a workspace-scoped composer and choose **Task**. Husk pins the task to that folder, keeps a compact progress card above the conversation, and advances its Context, Work, Changes, and Checks stages only from evidence it actually observed. When shell investigation is useful, **Terminal steps** uses Husk's supervised terminal engine inside the Task rather than presenting a competing mode. Tool calls, proposed and applied edits, terminal commands, and real exit codes are recorded; Husk does not invent completion percentages or claim that an unseen check passed. Tasks can be paused, resumed, finished, or stopped, and unfinished work returns paused after an app restart. Terminal steps follow the same pause boundary, while file changes and risky commands retain their existing review gates.

Every normal Husk AI conversation receives the same product-aware context. This means the selected agent can explain Husk features, point to the right settings area, describe the current model mode accurately, and answer “who are you?” as a Husk AI persona rather than as an anonymous generic chatbot.

Choose the access mode that fits your workflow:

| Mode | Best for | What it can do in Husk |
| --- | --- | --- |
| **API-backed model** | Native tool-call loops | Chat, scoped workspace actions, configured MCP integrations, and supervised terminal steps inside a Task. API tool calls enter the Husk Action Broker. |
| **Signed-in CLI subscription** | Using an existing CLI plan | Chat, code questions, terminal help, supervised terminal-step planning, and the same scoped workspace and integration actions without an API key. The CLI returns a validated action proposal; Husk runs it through the same broker. |

Signed-in CLI modes are available for Claude Code, Codex, Gemini CLI, and Kimi Code. API-backed providers include OpenAI, Anthropic, Google, Groq, DeepSeek, OpenRouter, xAI, Mistral, Moonshot, and compatible local endpoints such as LM Studio or Ollama. The configured provider, model, and access mode are always visible in the AI interface.

#### Small AI tools, beside the work

- **AI Peek:** select terminal or editor text and right-click **Explain here** for a compact explanation with links to the selected source lines. **Ask more** prepares a chat draft; **Save to Vault** keeps the explanation and excerpt as a note.
- **Tweak command:** right-click a selected command or an existing prompt draft and choose **Modify command with AI…**. Describe a change, inspect the original and proposal, then explicitly **Stage in terminal**. Staging requires a verified empty, idle prompt in the same terminal/directory/host and never presses Enter; it will not overwrite existing input. If shell metadata or prompt decoration makes that uncertain, use **Copy** and paste manually after reviewing the destination.
- **Log Highlights:** in **Beautiful Logs**, select lines or filter the output, then choose **Highlights**. Review the frozen sample before **Analyze**. Each finding links to its captured lines, even while live output continues.
- **Find that command:** press **Ctrl+R** in a local shell (or right-click **History…**), switch from the default local search to **Ask AI**, and describe a remembered command. Review the bounded history sample, uncheck anything you do not want sent, then choose **Find matches**. Results are actual saved commands, not generated suggestions, and are staged without execution. Local shell history is not remote-host history; unavailable dates or hosts are labelled as unrecorded. SSH's native Ctrl+R remains available to the remote shell.
- **Selection actions:** selecting terminal text reveals a small **Explain / Review command / Save to Vault** bar. It leaves shell input and copy/paste alone; press **F6** while it is visible to focus its buttons. Review is available for one plain command; larger selections can still be saved locally.
- **Review before running:** right-click a selected command or prompt draft to see local text hints and the captured shell scope. **Explain effects with AI** is a separate explicit request. No command runs, no server inspection is performed, and neither the local hints nor the AI interpretation certify safety or know which resources would be affected.
- **Remember this fix:** when an observed failed command later succeeds in the same verified terminal scope, review the captured successful steps and explicitly confirm/save a fix. Optionally include a bounded error excerpt; successful output is never saved. A future matching command/error in the same directory and host can show **Previous fix found**. Only relevant suggestions occupy a compact terminal strip; saving shows a brief confirmation and removes it. Right-click the terminal → **Saved fixes…** to open the local library (up to 30 fixes / 64 KB), including when AI is disabled or no text is selected. Close with **×** or **Escape** without losing records; there is no permanent library row. Reuse is copy-only and nothing is sent to AI. **Storage & retention** explains local-only storage and no automatic expiry: records remain until deleted or Husk’s app data is cleared. Missing shell markers, unknown scope or partial captures cannot establish a fix.
- **Needs you:** a compact **Review · N** pill in the AI composer counts this chat's pending file edits, integration actions and composer terminal approvals. Choose an item to reveal its existing approval card, not approve it. Ordinary suggestions and Task's internal supervised-step proposals are not counted.
- **Explore output:** in **Beautiful Logs**, choose **Explore** for a frozen, local-only inspector. CSV/TSV and flat JSON arrays can become sortable/filterable tables; compatible numeric columns can become source-linked bar charts. A clickable outline uses actual captured headings. Unsupported, ambiguous or clipped data stays text-only. This does not generate diagrams or send output to a model.

Actions that request AI use the configured provider without attaching a workspace, project memory or unrelated terminal output. Logs and history show the sample before sending; Peek sends the selected excerpt when you choose **Explain here** or **Explain**. Likely credentials block a request (sensitive history entries are excluded), but detection is not exhaustive: review text before sending or saving. No SSH/SFTP workspace is required. Stopping, closing or changing the relevant terminal cancels pending analysis where applicable, and late answers are ignored.

#### Workspace scope and reviewed actions

Each AI chat can be given its own workspace folder from the composer header. This is a deliberate per-chat boundary: terminal-originated chats begin with that terminal’s current workspace, while a general chat stays unscoped until you choose a folder. Workspace actions and selected context stay inside that folder.

The **Husk Action Broker** is the local permission boundary for every model. API models use native tool calls; signed-in CLIs return small action proposals. Both go through the same workspace validation, including the native symlink boundary for searches. Reads, listings, searches, and bounded Project Lens inspections can complete in place. The workspace's edit switch applies to every provider: turning it off makes workspace actions read-only. With edits enabled, new files and existing-file edits enter review; only eligible changes can bypass review when the user explicitly enables auto-apply. Complete proposed diffs can be expanded before approval, and every applied change is recorded with Undo while the file remains unchanged. Generic MCP tools are treated as potentially mutating unless the integration is explicitly read-only, so non-read-only calls appear in the requesting chat's approval queue before Husk contacts the remote service.

#### AI that adapts to the person and project

- Select a built-in persona—such as Code, Debug, Architect, or Ask—or create a custom agent with its own instructions.
- Set global instructions, response style, personal memory, default context attachments, and file/MCP tool access in **Settings → Agents**.
- Give an agent an optional model override while retaining a global model default.
- Add workspace-specific project memory for a stack, conventions, or constraints that should follow that project.
- Set an optional display name during first-run setup or later in Settings. It is stored locally and only included with normal AI conversations when set, so replies can be personal without becoming repetitive.

### Connect the tools around your work

- Add custom MCP servers in **Settings → Integrations** without leaving the settings workspace.
- Connect GitHub MCP with a personal access token stored in the OS keychain; start read-only and enable broader access only when you intend to.
- Use Docker, Kubernetes, Tailscale, workflows, jobs, bookmarks, and an authenticator from dedicated workspace views where those tools are configured. Workflows can begin as reviewable suggestions when Husk notices the same safe command routine repeatedly, then evolve through reviewed updates when that routine consistently gains steps. Detection stays in the local workspace Timeline: terminal output, file contents, and separate environment state are not analysed, and credential-bearing commands are redacted.
- Timeline entries expand into local details: copy a recorded command or file path, inspect exit code/duration when available, and search loaded events. Nothing executes when opening or copying an entry. New bounded single-line commands preserve exact spacing; older normalized records are labeled, and summary-only, sensitive, truncated, or multiline commands are not offered for reuse. The view covers the last 90 days, loads 200 entries at a time (up to the latest 1,000 per filter), and confirms workspace-specific deletion. Safe command selections become a reviewable workflow draft in chronological order, up to 100 steps.
- Git source control follows the local workspace and shows the real branch/upstream, staged and working-tree changes separately (including partially staged files), conflicts, filtered file lists, and bounded read-only diff previews. Actions are scoped to the displayed repository and rechecked before mutation; commit shortcuts respect busy/staging guards. Pull is fast-forward only, with no automatic rebase or stash; Push explicitly targets the tracked branch, without force, matching-branch pushes, or automatic tags. Remote operations require a click—status refreshes are local and stop while the sidebar is hidden. Commit history supports search/load-more and copying hashes; GitHub issues open their actual repository links, including enterprise HTTPS links, through the browser. No reset/discard/force-push actions are added.
- Create/switch branches, review publish/upstream destinations, inspect incoming/outgoing commits, save/apply-kept stashes, expand colored diffs, stage individual supported text hunks, and review conflict versions. GitHub.com PR/check reads are explicitly requested through `gh`; GitLab.com supports browser review handoff. See [Git workflows and safety limits](docs/GIT_WORKFLOWS.md).
- Install and manage command-line helpers through the setup assistant instead of hunting for install commands yourself.
- Collect commands using **Add to workflow…** on terminal selections or through **Save…** on completed AI shell-code blocks. **Choose commands…** offers individual commands from simple AI examples without preselecting alternatives; complex shell blocks stay intact. Highlighting text inside the active code block captures just that text. Husk AI can also suggest a named, multi-step workflow with **Review workflow…**. Create a new draft or append to a current/saved workflow—nothing saves or runs automatically. Edit in the Workflows sidebar, collapse without losing the window-local draft, and expand optional inputs when needed. Import/export versioned JSON from the Workflows menu, preview conflicts, and review the exact terminal, directory, and expanded commands before every run. See the [workflow guide](docs/WORKFLOWS.md) for the JSON format and execution boundaries.

### Make the workspace feel like yours

Husk’s first-run defaults are deliberately opinionated: Iosevka typography, the Husk terminal palette, a frosted workspace, 11px panel gaps, subtle shadows, active-panel glow, neon borders, and a softened AI composer. Every part is adjustable later.

- Switch terminal theme, font, cursor behaviour, scrollback, editor preferences, and Vim controls.
- Choose wallpapers, folder-based wallpaper cycling, opacity, blur, and background fit.
- Tune panel gaps, animations, frosted glass, shadows, active glow, neon borders, and AI composer appearance independently.
- Search individual controls in Settings, check live save status, and review encrypted backups before importing. See the [Settings guide](docs/SETTINGS.md) for draft protection, backup exclusions, and privacy behavior.
- Start from the **HUSK / READY** boot screen on a clean install, then revisit it any time through `⌘/Ctrl K` → **Welcome to Husk**.

## First five minutes

1. Launch Husk and choose **Open folder** from the boot screen.
2. Open `⌘/Ctrl K` and try **Open beautiful logs**, **Open settings**, or a workspace search.
3. In **Settings → AI & Models**, select an API-backed provider or a signed-in CLI subscription mode.
4. In **Settings → Agents**, choose an agent, set a response style, and decide what context a new AI chat should attach.
5. In a Husk AI chat, choose a workspace folder from the header, then use **Understand project** or `/project` for a grounded Project Lens overview before asking it to inspect or change files.
6. For longer work, describe the outcome and select **Task**. The task stays pinned to that workspace and shows evidence-backed progress until you finish or stop it.
7. For a multi-step diagnosis, choose **Terminal steps** inside the Task, or **Diagnose** in a docked SSH composer. Commands outside the diagnostic allowlist require approval before execution.
8. If you use integrations, add them in **Settings → Integrations**. Read-only calls can run in place; other calls are shown for approval before they reach the service.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘/Ctrl K` | Open the command palette |
| `⌘/Ctrl B` | Toggle the sidebar |
| `⌘/Ctrl F` | Find in terminal output |
| `F6` | Focus output navigation; selected text keeps its selection actions |
| `⌘/Ctrl T` | Create a terminal tab |
| `⌘/Ctrl Shift W` | Close a terminal tab |
| `⌘/Ctrl Tab` / `⌘/Ctrl Shift Tab` | Move to the next / previous tab |
| `⌘/Ctrl 1–9` | Switch to a tab by position |
| `⌘/Ctrl S` | Save the active editor file |
| `⌘/Ctrl Shift B` | Move to the next wallpaper in the chosen folder |
| `Esc` | Close the active dialog or search surface |

The in-app keyboard-shortcuts panel remains the source of truth as shortcuts evolve.

## Privacy and permissions

Husk makes the important boundaries explicit.

- API keys and integration secrets are stored in the operating system keychain rather than in project files.
- Your durable non-secret settings are written atomically to `~/.husk/config.toml`; the previous valid version is retained as `~/.husk/config.toml.bak` during an update.
- Custom agents and edits to built-in agents are readable Markdown files in `~/.husk/agents/`. The default Vault lives in `~/.husk/notes/` unless you choose another notes directory.
- These user-home files are kept when Husk is normally removed and reinstalled. Deleting `~/.husk/` deliberately removes them.
- Chat history and drafts use a local transactional IndexedDB archive, separate from the readable config and agent files. Terminal session restoration, project memory, recents, and other workspace state also remain local application data.
- Terminal output, file contents, attachments, project memory, personal memory, and display name can be sent to the selected AI provider when included in an AI request. Review context chips before sending sensitive output.
- File and MCP action access can be disabled in **Settings → Agents**. Every provider sends Husk action requests through the same broker: APIs use native tool calls, while signed-in CLIs return validated proposals. Husk never forwards its filesystem-write, terminal-execution, keychain, or MCP credentials to a provider.
- Workspace actions are restricted to the folder selected by the current chat; the native layer checks the boundary again, including symlink escapes. New files and existing-file changes require edit access and review unless explicitly eligible for auto-apply. Non-read-only MCP calls require approval, and Undo refuses to overwrite a file that changed after Husk’s edit.

## Run from source

### Prerequisites

- [Node.js](https://nodejs.org/) 20 or later
- [pnpm](https://pnpm.io/) 9 or later
- [Rust](https://www.rust-lang.org/tools/install) stable, plus the platform dependencies required by Tauri

### Development

```bash
git clone https://github.com/0xakikp/husk.git
cd husk
pnpm install
pnpm tauri dev
```

### Production build

```bash
pnpm tauri build
```

The platform bundle is written beneath `src-tauri/target/release/bundle/`.

## Technical overview

Husk is a desktop application built with React, TypeScript, Vite, Tauri, Monaco Editor, xterm.js, and the AI SDK. The technical stack supports the product; the intended experience is a fast, local workspace that keeps terminals, files, AI, and operational tooling in one coherent place.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), create a focused branch from `main`, test with `pnpm tauri dev`, and use Conventional Commit messages where practical.

## License

[MIT](LICENSE)
