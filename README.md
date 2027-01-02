<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/glyph-readme-paper.png" />
    <img src="docs/assets/glyph-readme-ink.png" alt="Glyph" width="260" />
  </picture>
</p>

<p align="center">
  <strong>The terminal-first workspace for developers and infrastructure.</strong><br />
  Real shells at the centre, with Git, SSH, AI and operational tools beside them, and clear boundaries around everything that acts.
</p>

---

Glyph is a desktop application for people who spend their day in a terminal. The terminal is the centre of the window, not a panel under an editor. Git, SSH, logs, workflows and an AI assistant sit around it when they help and stay out of the way when they don't.

Glyph was called **HUSK** until version 1.0. Existing installations update to Glyph and keep their settings, history, conversations and saved keys (see [Updating from HUSK](#updating-from-husk)).

Glyph is free and open source under the MIT license. There is no account, sign-up or cloud service behind it.

## Download

Get the latest version from [Releases](https://github.com/0xakikp/glyph/releases/latest).

| Platform | Installers | Updates in the app |
| --- | --- | --- |
| macOS 10.15 or later, Apple Silicon or Intel | `.dmg` | Yes |
| Windows 10 or 11, x64 | `-setup.exe` or `.msi` | Yes |
| Linux, x86_64 | `.AppImage`, `.deb` or `.rpm` | AppImage only; `.deb` and `.rpm` update through your package manager |

Updates are signed, and Glyph checks each download's signature before installing it. The installers themselves are not code-signed or notarized yet:

- **macOS:** if macOS says it can't verify Glyph, open **System Settings → Privacy & Security** and choose **Open Anyway**.
- **Windows:** if SmartScreen appears, choose **More info → Run anyway**.

## What Glyph does

### Terminal and sessions

- Tabs, split panes and a Focus Mode that leaves only the terminal.
- Sessions come back after a restart with their layout and working folders. Glyph never replays a command to get there.
- Shell integration marks where each command starts and ends, with its exit status, so you can move between command blocks and act on one.
- Optional saved terminal history keeps bounded, local plain-text output between launches. It is off until you turn it on.
- Reopen a closed terminal, and get a warning before quitting with commands still running.

### Autosuggestions and Glyph Recall

- Inline suggestions come from your saved commands, the current session and shell history, plus offline subcommand and flag completion for `git`, `docker`, `kubectl`, `ssh`, `npm`, `pnpm` and `cargo`. Tab inserts a suggestion; Enter still runs exactly what you typed.
- **Glyph Recall** (Ctrl+R) searches your history with how often each command ran in this workspace and whether its last run succeeded. Choosing one only places it at the prompt.

### Command Center

Press ⌘K (Ctrl+K on Windows and Linux) for every action in one place: app commands, files, settings, Git, AI actions, remote connections, workflows and tools. Each command shows its shortcut.

### Ask Glyph

An assistant docked beside the terminal (⌘⇧L), in a full window or in a window of its own. Each conversation can be given one workspace folder, and everything it does stays inside that folder.

- **You choose the context.** Terminal output, files, selections and attachments go to the model only when you include them. Likely secrets are blocked before sending; review sensitive text yourself as well.
- **Changes wait for review.** Proposed file edits show the full diff and can be undone. A command runs only in a terminal you can see, after you approve it.
- **Task Mode** tracks longer work through context, changes and checks, using only evidence it observed.
- **MCP** integrations are added in Settings. Calls that could change something need your approval.

Supported engines:

| Engine | What you need | Notes |
| --- | --- | --- |
| Claude Code, Codex, Gemini CLI, Kimi Code | The vendor's CLI, installed and signed in to your plan | Glyph never reads the CLI's credentials and gives it no tools of its own; Glyph checks and runs what it proposes. |
| Anthropic, OpenAI, Google, Groq, DeepSeek, OpenRouter, xAI, Mistral, Moonshot | An API key, stored in the system keychain | Native tool calls go through the same review. |
| Local models | LM Studio, Ollama or another OpenAI-compatible server | Glyph lists the server's models and can test one. It never downloads models itself. |

### Git and pull requests

- Source Control with staged and unstaged changes, hunks, branches, stashes, worktrees and conflict resolution. Checkpoints let you restore or undo a change.
- Source Control shows the commit author Git will record, where it comes from and whether the commit will be signed.
- Several GitHub accounts, assigned per repository, with the account named before every push and request.
- AI review of staged, uncommitted or outgoing changes and of single commits. Findings quote the change they refer to.
- Pull requests through the GitHub CLI: browse, read checks and diffs, comment, review, merge and create. Every action that changes GitHub names the account, repository and commit first. A pull request can be checked out in its own worktree with its hooks disabled.

### SSH and infrastructure

- Saved SSH connections and your `~/.ssh/config`, SFTP and port forwarding.
- The Context Bar shows the Kubernetes context, AWS, Google Cloud, Azure and Oracle Cloud profiles, the Terraform workspace and the Python environment, each with where it came from. Nothing is presented as signed in.
- Views for Docker, Kubernetes and Tailscale where those tools are installed.

### Production Guard

Assign a protection level to a folder, an SSH host, a Kubernetes context, a cloud profile or a Terraform workspace.

- **Production protected:** the assistant can analyze and suggest, but never runs anything.
- **Reviewed execution:** each command needs your approval.
- **Trusted development:** narrowly scoped automation.

Environments you haven't classified are treated cautiously. An approval covers one exact command and target and lapses when either changes. Signed-in CLI engines don't start where a Production protected target applies, because Glyph can't keep their own tools switched off there; API and local models still work. Commands you type yourself are never blocked.

### Beautiful Logs

A formatted, filterable view of a terminal's live output. **Highlights** asks the assistant about a frozen sample you review first. **Explore** turns CSV and JSON output into sortable tables and charts, locally.

### Workflows

Save single commands and multi-step workflows with inputs. Before each run you see the exact commands, folder and terminal. Glyph can suggest a workflow when you repeat the same routine. Workflows import and export as JSON, and local scripts can be linked.

### Appearance Studio

Carbon, Pitch Black (AMOLED) and Light, with fonts, terminal palettes, cursor and spacing, wallpapers and custom CSS. Every change previews live and is saved only when you apply it. Carbon is the default. Saved Graphite selections open in Carbon with your accent, fonts and wallpaper preferences preserved.

### Home and first run

Home lists live sessions apart from saved layouts, with your recent workspaces and conversations. It never previews terminal output. On first launch a short, skippable walkthrough sets your name, appearance, terminal and AI preferences. It runs no commands. People updating from HUSK skip it.

### Also included

A code editor with language servers that you install and trust per folder, Markdown notes in the Vault, clipboard history (⌘⇧V, encrypted on disk), and a preview pane for local pages that is isolated from Glyph and your credentials.

## Optional tools

Glyph works on its own. These tools unlock the features that use them:

| Feature | Needs |
| --- | --- |
| Signed-in AI engines | Claude Code, Codex, Gemini CLI or Kimi Code |
| API models | An API key for the provider |
| Local models | LM Studio, Ollama or another OpenAI-compatible server |
| Source Control | Git |
| Pull requests and GitHub accounts | GitHub CLI (`gh`), signed in |
| Infrastructure views and context | `kubectl`, `docker`, `tailscale`, `aws`, `gcloud`, `az`, `oci`, `terraform`, as you use them |
| Editor language features | A language server per language. Glyph never installs one on its own. |

## Privacy and your data

- Settings live in `~/.husk/config.toml`, custom agents in `~/.husk/agents/` and notes in `~/.husk/notes/`. The `husk` folder name is kept so HUSK installations carry over.
- API keys and integration secrets are stored in the system keychain.
- Conversations, history and sessions stay on this device.
- Crash reports are off until you turn them on in **Settings → Privacy**. When on, they send error messages, stack traces and app and version details, and the error text can include diagnostic information. A choice you made in HUSK is kept.

## Updating from HUSK

Glyph keeps HUSK's application identifier, data folders and keychain entries, so nothing needs to be moved.

- **In the app:** HUSK 0.8 finds the update on its own. After it installs, HUSK may report an error when it tries to restart. The update is installed: quit and open the app again.
- **macOS:** an updated copy keeps the file name `husk.app`; you can rename it to `Glyph.app` while it is closed. If you install from the `.dmg` instead, quit HUSK and move `husk.app` to the Trash first.
- **Windows:** the `.msi` replaces HUSK. The `-setup.exe` installs Glyph beside HUSK. Remove HUSK afterwards in **Settings → Apps**, and leave **Delete the application data** unticked, because Glyph uses the same data.
- **Linux:** the `.deb` and `.rpm` packages are now called `glyph` and replace the `husk` package. Install them with your package manager.

Once you have opened Glyph, don't go back to an older HUSK build: it can overwrite newer settings.

## Known limitations

- Installers are not code-signed or notarized (see [Download](#download)).
- `.deb` and `.rpm` installations don't update in the app.
- Internal names stay `husk`: the shell helper command, `~/.husk` and the application identifier. Renaming them would break existing installations.
- Each release's notes say what was and wasn't tested for it.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| ⌘K / Ctrl+K | Command Center |
| ⌘⇧L / Ctrl+Shift+L | Open or hide Ask Glyph |
| ⌘⇧V / Ctrl+Shift+V | Clipboard history |
| ⌘T / Ctrl+T | New terminal tab |
| Ctrl+R | Glyph Recall, in a local shell |
| F6 | Move focus to output navigation |

The Command Center shows the shortcut for every command.

## Build from source

You need [Node.js](https://nodejs.org/) 22, [pnpm](https://pnpm.io/) 9, [Rust](https://www.rust-lang.org/tools/install) stable and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

```bash
git clone https://github.com/0xakikp/glyph.git
cd glyph
pnpm install
pnpm tauri dev
```

Tests: `pnpm test` and `cargo test --manifest-path src-tauri/Cargo.toml`. A production build (`pnpm tauri build`) writes to `src-tauri/target/release/bundle/`.

Glyph is built with Tauri, Rust, React, TypeScript, xterm.js and Monaco.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md), branch from `main` and use Conventional Commits.

## License

[MIT](LICENSE)
