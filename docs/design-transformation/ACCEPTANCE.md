# Hands-on acceptance checklist

For trying Glyph by hand after the autonomous run. Each item says what to do, what should happen, and where the evidence and tests are. Use the sandbox build unless an item says otherwise: launch it as [RETURN_REVIEW](RETURN_REVIEW.md) §2 describes, and start the AI fixture for anything marked *AI*. Evidence paths are relative to `design/review/`. Updated at each checkpoint; last updated 2027-01-02 (visual refinement).

## Floating Islands · awaiting owner review

- [ ] Compare the detached dock, floating tabs, Files sidebar and bottom tool header across the four native appearance pairs. [Open the preview](../../design/review/floating-islands-preview/README.md)
- [ ] Check the selected navigation circle and keyboard focus with the sandbox window active. Try labels, tab switching, drag-to-reorder and the resize seams at your usual window size.
- [ ] Approve the integrated composition or record the changes needed before the global refinement pass.

## Visual refinement (2027-01-01 and 2027-01-02)

Evidence for every item: `visual-refinement-2027-01-02/` (its README lists each shot). Source: [HANDOFF](HANDOFF.md) §3 and §11.

- [ ] **Selected tab.** In Graphite, select a terminal, a file, Settings and Ask Glyph in turn. The selected tab's surface sits between the tab bar and the content and runs into it with no dark notch; a short accent line sits above the label; there is no underline. Switch tabs: the line fades and grows on the next tab. Change the accent preset: only the line follows. Repeat in Carbon, Light and Pitch Black (Pitch Black keeps a faint accent fill). Turn the wallpaper on and off: the tab bar stays opaque. Evidence: `01`, `01b`, `02`, `03`, `04`, `21`, `25`, `29`, `29b`.
- [ ] **Capsule headers.** Open each sidebar (Files, Source control, Remotes, Tools, Workflows, Notes, Timeline), the Session Outline and the Ask dock. Each heads with a compact left-aligned capsule: its icon in its feature's colour, its name, the controls on the right, and no full-width band. In Timeline and in the Session Outline at its default width the capsule shows only the icon. Evidence: `05`, `07`–`09`, `22`, `26`, `23`, `27`. (`10` shows the Context panel, removed since.)
- [ ] **Folders.** Files tree, Home's workspaces and Open folder, the Ask composer's workspace scope, SFTP: folders are a neutral silver (slate in Light), never blue. The rail's Files icon, the Files capsule and file tabs stay blue. Under Settings › Appearance › Icons › Monochrome every feature icon turns slate; folders, Git letters and the accent do not change. Evidence: `01`, `14`, `17`.
- [ ] **Navigation rail motion** (*hover is not verifiable with the test driver*). Hover a rail icon: it grows a little and takes its colour; its neighbours and the terminal do not move (watch `tput cols`). Press it: it compresses. The selection slides between destinations. Press the `»` toggle above Settings: the rail shows labels at 160px; press again to hide. With the window narrow and the sidebar wide, the toggle refuses with a toast. Turn Animations off: every change is instant. Evidence: `11`.
- [ ] **Context menus.** Right-click the terminal, a pane header, the split divider, a tab, the empty tab strip, a Files row, the editor, a note, a workflow, a remote, an SFTP row, a Source Control row and a Tools row: each ends with "Command Center…" (⌘K) after a separator, once. The terminal, pane header and active terminal tab also offer "Search command history…" (Ctrl+R), which opens Recall. Evidence: `12`, `13`, `28`.
- [ ] **Gaps and seams.** The rail, sidebar, well and contextual panel are parted by one 8px gap (4px under 900px wide). Each resize seam shows a 2×24px grip at rest, and the accent under the pointer, keyboard focus or a drag. Drag and arrow-key the sidebar seam and the contextual panel seam. Evidence: `05`, `22`, `26`.
- [ ] **Working Set and Session Outline.** Open the contextual panel from the rail; switch between Outline and Working Set with the segmented control and the arrow keys; the choice survives a relaunch. Split the terminal: the divider stays inside the well. Hide the sidebar with ⌘B: the terminal refits (`tput cols` grows) and refits back. Evidence: `06`, `19`, `20`.

## Terminal

- [ ] **Terminal DNA.** Run `ls -la`, `git status`, and a command that prints colour in the relay terminal. The font, 1.6 line height, cursor and colours match the original Husk terminal, and no Glyph chrome overlaps the text. Evidence: `phase06/after/terminal-carbon.png`. Source: PHASE06 §5.
- [ ] **A failed command.** Run `false`, then `ls /nonexistent`. Each block shows a failure edge. A note floats in the pane's bottom-right corner with Investigate, Retry, Copy and Dismiss, and the terminal keeps the keyboard. Run a long failing command: it takes a line of its own, and its chip unfolds the whole command. Start typing: the note shrinks to a pill. Split the tab into three panes: a narrow pane's note stacks, and only the active pane shows one. Investigate sends nothing until you send it. Repeat in Carbon, Graphite, Pitch Black and Light, and with Settings › Appearance › Animations off. Evidence: `phase10a/05`, `phase08c/20–23`, `phase11/06–19`. Source: PHASE11 §9.
- [ ] **Reopen Closed Terminal.** Start `sleep 600` in a new tab, close the tab, then press ⌘⇧T within two minutes. The same session comes back, with `sleep` still running, not a fresh shell. After a split pane is closed and reopened, it returns to its place. Evidence: `phase10a/06–08`, `24`.
- [ ] **Quit protection.** With `sleep 600` running, press ⌘Q. A dialog names the running command; Escape keeps Glyph open. Evidence: `phase10a/09`. Not yet tried: a real Dock Quit, logout or restart.
- [ ] **Focus Mode.** Split a terminal into three panes and run `top` in one. Press ⌘⇧Enter (Ctrl+Shift+Enter on Windows and Linux): only the panes and the Focus Capsule remain, and every split stays. Press Escape: `top` gets it, and Focus stays on. Press ⌘⇧Enter again: the sidebar, Ask Glyph and the status bar return as they were, with any unsent Ask Glyph draft intact. Inside Focus, ⌘B ends it and shows the sidebar, and ⌘⇧L ends it and puts you in Ask Glyph. Evidence: `focus/02–05`. Source: FOCUS_MODE §2, §4.
- [ ] **Focus Capsule.** In Focus, the capsule at the top centre shows the tab's icon, its title and "3 panes". While `top` runs it also shows a dot. Click it, or press ⌘⇧A: the Tab Navigator drops from under it, and no pane's `tput cols` changes. Press Escape: typing goes straight back to the terminal. Rename the tab to a long title and narrow the window: the title is shortened with an ellipsis, and the capsule stays centred and clear of the traffic lights. Repeat in Carbon, Graphite, AMOLED Black and Light, and with Settings › Appearance › animations off. Evidence: `focus/20–33`, `focus/capsule-navigator.mp4`. Source: FOCUS_MODE §6.
- [ ] **Split panes fit.** Split a terminal into three panes, quit and relaunch. In each pane `tput cols` prints that pane's own width, not 80, long lines wrap inside the pane, and no inverse `%` sits above the first prompt. Evidence: `focus/01`, `focus/34`. Source: FOCUS_MODE §5.
- [ ] **The keyboard picks the pane.** Split a terminal into three panes and click pane 3. Move the keyboard into pane 1 without clicking, with Tab or VoiceOver: pane 1's header now reads "Terminal 1 · focused", and Ask Glyph, Explain and the Pilot read and run there. Evidence: `production-guard/01`. Source: PRODUCTION_GUARD §7.
- [ ] **Appearance Studio.** Settings › Appearance: preview Graphite, AMOLED Black and Light, then Cancel. The whole window previews each, and Cancel restores the original. Apply a letter spacing of 2 and confirm the terminal changes. Evidence: `phase08a/studio/`.

## Tabs and editor

- [ ] **Unsaved text on close.** Open `src/cache/index.ts`, type a character, and close the tab. Glyph asks first; Cancel keeps the text. Quit with it unsaved: the quit dialog lists the file. Evidence: `tabs/01–03`.
- [ ] **⌘1–9 from the editor.** With the editor focused, ⌘1 switches to the first tab. Evidence: `phase06b/refined/editor-cmd1.png`.
- [ ] **Tab sizing.** Open tabs one at a time with +. The first few stay the same comfortable width without stretching. As more open they narrow evenly, and only then does the strip scroll. Selecting a file tab, or splitting a terminal (*Split* becomes *Switch pane*), moves no tab. Evidence: `tabs/04–10`. Source: TAB_MANAGEMENT §3.
- [ ] **Closing with the pointer** (*not verifiable with the test driver*). With enough tabs that they have narrowed, close several in a row with the pointer. The tabs keep their width, so the next close button arrives under the pointer. Move the pointer off the bar: they widen again. Source: TAB_MANAGEMENT §3.
- [ ] **Tab tooltips** (*not verifiable with the test driver*). Hover a terminal tab whose whole title shows: no tooltip. Rename one to a long title and hover it: the full title appears. A file tab always shows its path. Source: TAB_MANAGEMENT §3.
- [ ] **Tab order and indicators.** Pin a file. ⌘1 now selects it, because it sits first in the strip, and ⌘2 the first terminal. With the editor or the Ask Glyph composer focused, Ctrl+Tab steps to the next tab and wraps at the end. Run `sleep 60` in a tab you then leave: it shows a running dot. Type in a file: it shows an unsaved dot. Evidence: `tabs/11`, `tabs/23`. Source: TAB_MANAGEMENT §5.
- [ ] **Overflow.** Open about 25 terminals with ⌘T. The strip fades on the side with hidden tabs, and the count beside + says how many are hidden. Choosing the count opens the Tab Navigator. Evidence: `tabs/12`. Source: TAB_MANAGEMENT §5.
- [ ] **Tab Navigator.** Press ⌘⇧A: open tabs, most recent first and the current one last. Type `main`, a folder or `local`: only matching tabs remain. Return switches tabs, and typing goes to that terminal. ⌘⇧A then Return, twice, flips between the last two tabs. ⌘K on its own lists no tabs. Evidence: `tabs/13–14`. Source: TAB_MANAGEMENT §6.
- [ ] **Close other tabs.** Run `sleep 300` in one terminal. From another terminal's menu (right-click, or Shift+F10), choose *Close terminals to the right*. Glyph names the running command and says what closing does; *Keep tabs open* closes nothing. Choose it again and close: one notice appears, and its *Reopen* brings them all back in order. On a file tab, with another file unsaved, *Close other files* asks Save, Don't save or Cancel once. Evidence: `tabs/15–19`. Source: TAB_MANAGEMENT §7.
- [ ] **Names across restarts.** Rename a terminal, then close it and reopen it with ⌘⇧T: the name stays. Quit and relaunch: every tab keeps its title, and each terminal's docked chat stays with its terminal. Source: TAB_MANAGEMENT §4.
- [ ] **Language server** (needs `clangd`). Open relay's `native/main.c`. Until the folder is trusted there is only highlighting, and the status bar offers "Trust folder for C, C++ and Objective-C…". Trust it in the native dialog, then introduce an error: a diagnostic appears. A rename across three files is reviewed before it is written, and one Undo reverts all of it. Evidence: `phase10a/33–38`. Source: PHASE10A §17.
- [ ] **Go to symbol.** ⌘K, type `sym:` and part of a function name. The declaration opens. Evidence: `phase10a/29`.

## Command Center and Recall

- [ ] **Command Composer.** Type `git ` in the terminal. Subcommands are suggested, and Tab inserts without running. Evidence: `phase10a/01–03`.
- [ ] **Back to the terminal.** In a terminal, press ⌘K and run *Toggle file explorer*. Typing goes straight back to that terminal. Then turn Settings › Appearance › animations off, press ⌘K and Escape: typing again goes straight back. Source: FOCUS_MODE §5, §6.
- [ ] **Glyph Recall.** Open Recall after a few commands. *Most run here* orders by runs in this workspace, and *Last run succeeded* and *Last run failed* narrow the list. Evidence: `phase10a/04`.

## Ask Glyph (*AI*)

- [ ] **Send and stop.** Ask a question, and press Escape while it streams. The request stops first; a second Escape closes the dock. Evidence: `phase07/recordings/ask-escape-cancel.mp4`.
- [ ] **Dock, detach and full workspace.** Open Ask Glyph docked, then detach it, then open the full-workspace tab. Each shows the same conversation, scope, model and Details. Evidence: `phase08b/completion/14–15`; `phase10a/10–12`.
- [ ] **Details and provenance.** Expand Details under a reply. It names the provider, model, sources and reply limit, in every appearance. Evidence: `phase10a/12-*`.
- [ ] **Conversation library.** Pin a conversation and turn on Group by workspace. Pinned conversations come first, and titles wrap to two lines. Evidence: `phase10a/13`.
- [ ] **Possible secrets stay local.** Make a command fail with a line like `Authorization: Bearer fixture-not-a-real-credential`. Open Explain last error: it holds the output, names a bearer token, and the fixture's log shows no request until you press Analyze anyway. Open Suggest command: it says the terminal's output was left out, and the request it sends has no token. Evidence: `production-guard/02–03`. Source: PRODUCTION_GUARD §7.
- [ ] **Task Mode plan.** Start a task with the fixture. The card shows "N of M done" and keeps the plan through a restart. Evidence: `phase10a/40`, `44`.

## Source Control

- [ ] **Checkpoint and restore.** Source Control › More Git actions › Checkpoints…: take a checkpoint, change a file, then restore that file only. The other changes stay, and Undo puts the file back. Evidence: `phase10b/01–03`. Source: PHASE10B §3.
- [ ] **Worktrees.** Add a worktree for a new branch, open it in a terminal, then remove it. Removal first lists the ignored files Git would delete. Evidence: `phase10b/04–07`.
- [ ] **Conflict actions.** In a scratch copy, create a merge conflict, then choose *Use theirs for this file* for one file and *Abort merge…*. A checkpoint is taken first, and the abort returns the branch to where it was. Evidence: `phase10b/08–13`.
- [ ] **AI review of a change** (*AI*). More Git actions › *Review changes with AI…*. Before you press anything, the panel lists the files it would send, withholds a file that may hold a secret, and says where it would go. After *Review with AI*, it shows only findings that quote the change. Evidence: `phase10b/14–18`. Source: PHASE10B §6.
- [ ] **AI review of a commit or a branch** (*AI*). Choose *One commit*, then *This branch against another*. Only that commit's files, or the branch's changes since it diverged, are listed. The results say which revision the line numbers belong to. Evidence: `phase10b/25–27`. Source: PHASE10B §7.
- [ ] **AI review of editor code** (*AI*). Select lines in the editor, right-click inside the selection, and choose *Review Selection with AI…*. Source Control opens with *Selected code · path:a–b*, widened to whole lines. Evidence: `phase10b/28–29`.
- [ ] **AI turned off.** Settings › AI off. Source Control shows neither *Review changes with AI…* nor *Draft with AI*, and the editor's menu has no AI section. Evidence: `phase10b/33`.
- [ ] **Asking before a push to an important branch.** In a clone whose `origin/HEAD` names `main`, commit on `main` and open Source Control.
  - The upstream line says "asks before push", and the button reads *Push ↑1…*.
  - Press it: a question names the branch and why. *Cancel* or Escape pushes nothing; *Push to origin/main* pushes.
  - With `origin/HEAD` deleted (`git remote set-head origin -d`), Push sends at once.
  - Evidence: `phase10b/34–36`. Source: PHASE10B §8.
- [ ] **Asking before publishing.** On a branch with no upstream, open *Publish & tracking*.
  - With `main` as the destination, the review box says it is origin's default branch, and the button reads *Publish to main*.
  - Under *Ask before publishing to*, name a branch of your own. It is listed in every worktree of the repository, and *Remove* forgets it.
  - Evidence: `phase10b/37–40`.
- [ ] **Branch names stay as typed.** Type `release` as the destination, then click elsewhere. It stays lowercase, and macOS offers no correction. Evidence: `phase10b/41` (the defect, before the fix).
- [ ] **One wording for repository state.** In a scratch clone, compare the status bar, its ··· menu, Source Control and the editor footer.
  - On a branch with an upstream: "main", "1 change", "↑1 ↓0" in the bar and menu; "origin/main · ↑1 ↓0" in Source Control.
  - After `git switch --detach`: "Detached at" and 8 characters, on every surface and in Worktrees.
  - In a new repository: "main · no commits yet". With no upstream, the menu says "No upstream" (Source Control says "Local only · no remote" when there is no remote at all).
  - In a folder made by `git worktree add`, Source Control shows "Linked worktree" and the menu names the folder it shares its history with.
  - Evidence: `phase10b/45–55`. Source: PHASE10B §9.
- [ ] **Commit identity.** In a scratch repository, look under the upstream line in Source Control.
  - It reads "Commits as" your author. Open it: the details say where the name and address come from, and show signing and remotes.
  - Give a remote an address with `user:token@` in it. The line counts a problem, the token is shown nowhere, and *Remove it from the address…* shows the address it will save before asking.
  - In the sandbox, take `email` out of its `.gitconfig`. *Commit staged* now asks before committing with the address Git would guess, and *Set an author…* saves one for this repository only. Put the line back afterwards.
  - Settings → Connections → Git identity says the same. In the Command Center, *Show Git commit identity* opens the details.
  - Evidence: `phase10b/56–71`. Source: PHASE10B §10.
- [ ] **Several repositories in one folder.** In a scratch folder, make two repositories side by side, put a third one folder down, and `cd` the terminal into the scratch folder.
  - Source Control lists them by their paths ("Repositories in … 3"), and says Glyph runs Git only in the repository you open.
  - Open one. "‹ folder / name" appears above it, and History shows its commits. Go back: the list returns at once, and History says the folder is not a Git working tree, without an error.
  - Add a folder with an empty `.git` folder and press *Search again*. Opening it is refused with the reason.
  - `cd ~`: Source Control says it doesn't search the home folder, and what to open instead.
  - Evidence: `phase10b/72–82`. Source: PHASE10B §11.
- [ ] **GitHub accounts, one per repository.** With two accounts signed in to the GitHub CLI (the fake gh in PHASE10B §12 works without a network), open Settings › Connections › GitHub and press *Show accounts*. Both are listed with gh's active account marked; give one a label.
  - In Source Control, the line under the upstream opens the choice. Choose the labelled account: the line says "assigned", and, when a push would sign in as gh's active account instead, "pushes as …" with the reason.
  - Press *Push*: the question names the account the push signs in as. Cancel it.
  - Open GitHub issues: it says which account read them.
  - *Add an account…* and *Remove from Glyph…* only type `gh auth …` commands at the terminal prompt; nothing runs until you press Return there.
  - Evidence: `phase10b/83–90`. Source: PHASE10B §12.
- [ ] **Pull requests, read-only.** In a repository on a GitHub host where gh is signed in (the fake gh in PHASE10B §13 has synthetic pull requests), open the Command Center and choose *Open pull requests*.
  - The list says which account read it. Each filter reads again; nothing else does until you choose a pull request.
  - Choose one: Overview shows its merge state, reviews, checks and changes. *Files* reads the changes only when opened; try *Side by side*, then narrow the window until one pane shows with *Back*.
  - A title or description with `<script>` or hidden characters stays plain text, with the hidden characters shown as �.
  - From Source Control, *This branch's pull request…* › *Load review status* › *Open in Glyph* opens the same pull request in the workspace.
  - Evidence: `phase10b/91–97`. Source: PHASE10B §13.
- [ ] **Pull requests, review actions.** Use a test repository and an account you may publish with.
  - On an open pull request, *Review…*: the composer names the account that will publish. *Continue…* publishes nothing. The confirmation shows the account, the repository, the head commit and your exact text; only the button that names the action publishes.
  - Your own pull request cannot be approved here. *Merge…* appears only when GitHub says it can merge now, and offers only the methods the repository allows.
  - Push to the pull request's branch after reading it, then try to approve or merge: Glyph refuses and says the head changed. Nothing is published until you read it again.
  - Evidence: `phase10b/98–99` (mocked provider). Source: PHASE10B §14.
- [ ] **Pull requests, creating.** Use a test repository and an account you may publish with, and a branch already pushed there.
  - *New pull request* (or *Create in Glyph…* in Source Control's branch review): the base is the repository's default branch, and the title is your last commit's subject. The account that will create it is named. *Continue…* creates nothing.
  - The confirmation shows the account, both branches, your head commit and the exact title and description. Only *Create pull request* creates it, and the new pull request opens.
  - Commit without pushing, then try again: Glyph offers nothing and says to push first. Do the same after confirming: *Create pull request* refuses, and nothing is created.
  - Evidence: `phase10b/100–102` (mocked provider). Source: PHASE10B §15.
- [ ] **Pull requests, checking one out.** Use a test repository whose pull request changes a file, ideally one using husky hooks.
  - On an open pull request, *Check out…*: the confirmation shows the head you read and the folder beside the repository. *Check out* creates it, detached, with the pull request's files; no hook from it runs and no terminal opens.
  - Trust a folder above it for language servers, then open one of its files: no language server starts for it.
  - Open the pull request, push to it from elsewhere, then *Check out*: Glyph checks out nothing and says the head changed.
  - Evidence: `phase10b/103–105` (mocked provider, real Git). Source: PHASE10B §16.
- [ ] **Pull requests, conversations.** Use a test repository whose pull request has a conversation on a line, and an account you may publish with.
  - *Discussion* lists the conversations, open ones first; a resolved one starts folded. *Files* shows each under its line, and says when the line is an old one.
  - Hover a line, or Tab into the diff and use the arrow keys, for *Comment on line N*. The confirmation names the account, the head you read, the line's code and your exact text. On GitHub, the comment is on that line.
  - *Reply…* and *Resolve…* work on a conversation. Add a comment to one on GitHub, then resolve it from the page read before: Glyph refuses, says how many comments it has now, and publishes nothing.
  - Evidence: `phase10b/106–108` (mocked provider). Source: PHASE10B §17.
- [ ] **Commit draft** (*AI*). Stage a file and press *Draft with AI* with the message empty. A subject appears with a note; with text already there, the draft is only offered beside it. Evidence: `phase10b/19–20`.

## Workspace, Context Bar, Logs, Settings

- [ ] **Working Set.** Pin a file from Files. It appears under Pinned in the Working Set, and in each appearance. Evidence: `phase08b/working-set/01-explorer.png`; `phase10a/20-*`.
- [ ] **Context Bar.** Open an entry's popover. It distinguishes readiness from a result and shows where each value came from. Evidence: `phase08c/30–33`.
- [ ] **Local cloud context.** In the sandbox, add synthetic AWS, gcloud, Azure and OCI config files, a Terraform folder and a virtualenv, then run each tool once at the prompt or pin it. The bar shows the profile and region, the project, the workspace, the subscription, the OCI profile and the environment. Each entry's explanation says where the value came from and that configured does not mean signed in. Export `AWS_ACCESS_KEY_ID`: AWS reads "Environment keys" and names no account. Inside an SSH session none of them shows. Evidence: `phase10d/01–06`. Source: PHASE10D §1.
- [ ] **Beautiful Logs.** Open Logs in each appearance. The CORE chrome is readable in all four. Evidence: `phase10a/28`.
- [ ] **Settings search.** ⌘F in Settings, then type "cursor". Results are ranked, and each change shows a saved tick. Evidence: `phase08a/settings/01–04`.
- [ ] **Clipboard vault** (launch with `GLYPH_DEV_SANDBOX_KEYSTORE=1`). Copy text in the sandbox and open clipboard history: it is listed. *Clear all* asks first. Evidence: `phase08b/clipboard/`, `phase08b/completion/16`.

## Security boundaries

- [ ] **Window command access.** In the sandbox, detach Ask Glyph. It shows the conversation; *Copy* on a code block reads "Copied"; *Always on top* and *Dock* work. The separate Settings window opens every page and saves a change. Evidence: `phase11/03`. Source: PHASE11 §1, §4.
- [ ] **Terminal output cannot run commands.** In the sandbox, print `husk cp pull;$(touch ~/bridge-pull-marker);/tmp/out;x` in a terminal. Nothing is typed into the shell and no marker file appears; running `husk cp` explains it was removed. Evidence: `phase11/04–05`. Source: PHASE11 §7.
- [ ] **Terminal output cannot pose as the shell.** In a sandbox terminal, run `printf '\e]7;file://local/private/tmp\e\\\e]133;D;1\e\\\e]777;husk;open;%s/README.md\e\\husk open README.md\n' "$PWD"; sleep 5`. The folder does not change, the command shows as running until it ends, and "Open this file?" is offered with a button; nothing opens. `husk open README.md` opens it at once. A shell function `ssh` that prints `\e]133;D;0\e\\` and sleeps stays "Remote" until it returns. Evidence: `phase11/20–21`. Source: PHASE11 §7.
- [ ] **Content Security Policy.** In the sandbox, read the hidden status with `sb.sh glyph names AXGroup`. It says "eval refused" in every window, with only the control's report in Settings and Ask Glyph, and only the control's and zod's in the main window. A TypeScript file shows its type error, and Preview shows a page served on `127.0.0.1`. Evidence: `phase11/01–02`. Source: PHASE11 §2–§4.

## Not testable in the sandbox

- A real AI provider, GitHub pull requests through `gh`, the signed upgrade, Windows and Linux, and VoiceOver: see RETURN_REVIEW §7.
