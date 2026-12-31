# Phase 10D · the developer browser (WS-C) · integrated; native checks partly run

Authorised by the continuous development authorization and the operator brief of 2026-12-25. Scope: [roadmap](ENGINEERING_ROADMAP.md) §9, "Integrated developer browser". The existing native child-webview browser is extended, not replaced: there is no second browser architecture, no iframe and no new window type besides a preview's own window. Branch `ws/browser`, on `f0e456c`. Evidence, once the native checks in §10 run: `design/review/phase10d/browser/`. Fixtures: `design/phase10d/browser-fixtures/`.

Commits: `fae6cd2` (isolation), `117f844` (preview tabs, side by side, own window, chrome, viewports, console), `95aa013` (Glyph's diagnostics in the console), `6dad467` (notices above pages), `2530c17` (terminal and editor never remount), `af566e8` and `4e4b041` (offers from local pages), `2d436af` (the workspace returns when its preview moves beside it), and this record (`dbda968` and after). The lead's fixes from the security review of 2026-12-30: `8c1a391` and after (§2, §7, §11).

## 1. Audit

Each finding in the brief was checked against the code at `92bd089` before anything changed.

| Finding | What the code did | Status |
|---|---|---|
| Commands take any webview label | `browser_navigate`, `browser_go`, `browser_set_visible`, `browser_close` and the rest took any label: `browser_close("main")` reached Glyph's own webview, and `browser_go` ran `history.back()` or `location.reload()` through `eval` in whatever it named | Confirmed, fixed natively (`fae6cd2`) |
| Every navigation allowed | The navigation handler returned `true` for everything ("allow every navigation"): a page could go to `file:`, `data:` or Glyph's own origins (`tauri://localhost`, `ipc://`, `asset://`, `http(s)://tauri.localhost`, the development server) | Confirmed, fixed natively |
| Capabilities by label | The capability files name webviews, never windows, and none grants `remote`; no pattern matched a preview label, but nothing tested that | Confirmed safe; now tested, including the preview windows this work adds |
| Remote pages in the main webview | The modal Preview (`PreviewDialog`) put any `https:` page in an unsandboxed iframe of the main webview, under the CSP's `frame-src https:` | Confirmed, removed: no iframe remains in `src/` |
| Terminal output opens Preview | `husk preview` from any output line opened the modal at once | Confirmed; superseded by the bridge split (`6ea4875`, lead): only a request keyed by the terminal's own shell acts, output is offered. The preview handler adds no third path |
| Downloads, popups, permissions, external links | No download handler, so WebKit's default applied; a popup to a web address replaced the page in the same surface without a word; nothing checked camera, microphone or location; Open externally handed over whatever address the page had reached, any scheme | Confirmed, fixed natively and in the renderer |
| Local HTML | Local paths became `file://` iframe sources, which the CSP blocked, so local preview did not work | Confirmed, rebuilt natively with folder scope |
| Privacy | The last address was kept in `husk.browser.url` as typed, credentials and tokens included; with no address the browser loaded google.com | Confirmed, fixed |
| Production Guard | The browser ran no command | Confirmed, unchanged: nothing here runs, stages or types a command |

## 2. Isolation (native, `fae6cd2`)

- **Labels.** Every command takes a label and accepts only `husk-browser-<preview>-<attempt>` labels this module created and still tracks (preview id: 1–24 lowercase letters or digits; attempt: 1–6 digits). `main`, `settings`, `ask-husk` and any detached window are never previews. Only the main webview may call these commands. A label is never reused: a page that failed to open, or opened after its preview closed, is closed and its label retired, so a late answer cannot touch a newer page.
- **One navigation policy** (`browser/policy.rs`) for creation, `browser_navigate`, every navigation the page starts, every popup and every typed address: http and https only (`about:blank` and `about:srcdoc` frames stay); never Glyph's own origins, including every loopback alias of the development server's port; words are refused, never sent to a search engine; `user:password@` is removed before anything is loaded, shown or kept, and the person is told.
- **Popups** never open a window. They become a notice in the main window; a click can open a web address (or a file in the same folder, for a local page) as a new preview, here, or in the system browser.
- **Downloads** are cancelled before any file is written; the notice names the file.
- **Permissions.** wry answers WebKit's own camera and microphone prompt with "grant", so the real gate is the app: WebKit captures only when the app's Info.plist carries a usage description, and macOS gives location only with one. A test keeps those keys out of Info.plist. Glyph adds no permission handler of its own. §10 row 19 checks natively that each request is refused without a prompt and that Glyph keeps running.
- **External links.** Open in system browser hands over http and https only, without credentials.
- **Capabilities.** Tests read every capability file: no window-wide grant, no `remote`, no pattern that matches a preview or a detached preview window; and they resolve every command and plugin for a preview in the main window and in its own window, from a web origin and from a local one, and find none. Pages from the `glyph-preview` scheme (§7) count as Glyph's own, local origin to Tauri; grants that name webviews are what keep them out.
- **Channels.** Glyph delivers each IPC channel message straight to the webview that owns the channel (`channel_delivery.rs`). In Tauri 2.11.5, `plugin:__TAURI_CHANNEL__|fetch` has no permission check and reads a queue every webview shares, so a page could otherwise take another webview's channel data. With every message delivered directly, that queue stays empty.
- **Separation.** Each preview keeps cookies and storage in memory, in a website data store of its own (wry's incognito mode, WebKit's non-persistent store): nothing a page stores reaches another preview, Glyph's interface or the disk, or outlives the preview. Previews have force-click link previews off (they would load outside these checks), take no keyboard focus when created, and let a dropped file reach the page instead of becoming a Glyph drop.
- **Console capture is pull-only.** A script added before the page's own (main frame only) keeps recent `console` calls, uncaught errors and unhandled rejections in a bounded list. Glyph reads and empties it by evaluating one fixed expression from the native side while the console can be seen. The page gains no channel to Glyph; what comes back is parsed as untrusted text, bounded again (200 entries, 2,000 characters each, 1 MB in all) and shown as plain text.
- **Notices are rate-limited** per preview (8 a second), so a page looping on `window.open` cannot flood the main window.

## 3. Preview tabs (presentation A, the default)

A preview is a workspace tab, like a terminal or a file (`previewStore.ts`, `PreviewWorkspace.tsx`):

- **Several at once**, each with its own native page, at most 12. The strip, ⌘1–9, Ctrl+Tab and the Tab Navigator share one order: previews after the files, before Settings and an unpinned Ask Glyph tab. Each tab has a menu: Keep open (for a quick preview), Show beside the workspace, Open in its own window, Copy address, Open in system browser (web addresses only), Close preview. The Tab Navigator lists each preview with its address and where it shows.
- **Quick preview** replaces the modal. A detected server, the Ports panel and `husk preview` open a quick preview: an italic tab that the next quick preview reuses, so quick looks never pile up tabs, as the modal showed one thing at a time. Typing an address, choosing a viewport, moving it beside the workspace or into a window, double-clicking its tab or choosing Keep open makes it a kept tab. This keeps the modal's lightness without a second surface: one tab type, one security path, one persistence format.
- **Persistence** (`previewContinuation.ts`, key `huskv2.previews.v1`, this device only): each preview's address, title, viewport, quick flag and whether it was beside the workspace, and up to 8 recent addresses for the start page. Addresses keep their origin and path only: never credentials or the query, whatever its names; a fragment only as a plain route (`#/settings`); and the origin alone when a path or route segment looks like a token (32 characters or more, or 16 or more mixing letters and digits). Local paths only if absolute and not hidden. Never page content, console output, screenshots, cookies or form data. A window comes back as a tab. A restored preview loads nothing until its tab is shown. The old `husk.browser.url` key is deleted at launch.
- **Start page.** A new preview (palette: New preview tab) loads nothing. It lists local servers that terminals printed, with their names; Scan listening ports (reads this Mac's listening sockets, sends nothing); Open an HTML file; and recent previews with Clear recent.
- **Nothing is disturbed.** The surface lives in a stable host that moves between its tab, the side column and parking (the editor's `PersistentEditor`), so moving a preview never reloads its page; a test checks that opening, moving and closing previews never remounts the terminal stack or the editor. Closing the showing tab returns to the tab visited last.

The native page floats above the window's web content, so it is shown only while its tab, side column or window can be seen, and hidden while any Glyph menu, popover, listbox or dialog overlaps it, or a notice that asks for a decision or reports an error (`6dad467`). It is placed in native points at Glyph's own zoom (Settings › Appearance zoom). Native calls are made only when something changed, one at a time per preview.

## 4. Navigation surface

One compact row in CORE tokens (`BrowserPanel.css`; no hard-coded colour): Back, Forward, Reload (Stop while loading), the address field, then Viewport size, Console, Show beside, Open in its own window and Open in system browser. No Go button: Enter goes.

- **Address field.** A status dot (connecting, loading, ready, error) and a badge: the server's name when a terminal printed the address (Vite, Next.js, Nuxt, Astro, Remix, SvelteKit, Angular, webpack, Parcel, Storybook, Python http.server, Rails, Django, Flask, Uvicorn, PHP, Hugo, Jekyll, Docker Compose, Go, or a dev script), Local server for other loopback addresses, Local file for a local preview. Typed `localhost:5173`, `127.0.0.1:8000` or a dotted IPv4 address gets http; other hosts https; an absolute, `~/` or `file:` path opens a local preview after the native check.
- **States.** Connecting and loading; a refusal above a page that stays ("Not opened"); a failure card with "try again" when nothing opened; and "Nothing loaded from host" when nothing answered (WebKit reports no failure: the renderer sees no commit, loading stopped and the address unchanged), with "try again" (Reload does the same) and, for a web address, "open in system browser". When credentials are removed from an address, a notice says so until dismissed.
- **Shortcuts** (`previewShortcuts.ts`). They act only from Glyph's own interface, never from a focused terminal, editor or another text field; ⌘[ and ⌘] stay the address field's own while it has focus; a preview beside the workspace takes them only from inside its column.

| Action | macOS | Windows and Linux | While the page has the keyboard |
|---|---|---|---|
| Address field | ⌘L | Ctrl+L | No |
| Reload | ⌘R, F5 | Ctrl+R, F5 | No |
| Stop loading | ⌘. | none | No |
| Back, Forward | ⌘[, ⌘] | Alt+←, Alt+→ | No |
| Close the preview tab | ⌘⇧W or Ctrl+Shift+W | Ctrl+Shift+W | No |
| Next tab, ⌘1–9, Tab Navigator | as for every tab | as for every tab | No |
| Quit, Cut, Copy, Paste, Select All, Minimize, Full Screen, Close Window | the app menu | the app menu | Yes; Copy and Paste act in the page; ⌘W in a preview's own window returns it to its tab |

While the page has keyboard focus, WebKit receives every key natively and Glyph never sees it, as in any embedded browser. Click Glyph's chrome (the address field, for example) to give the keyboard back.

## 5. Viewport sizes

Fill (the default), Desktop 1440 × 900, Tablet 768 × 1024, Mobile 390 × 844 and Custom (200–7680 × 200–4320), from the Viewport size button (`viewport.ts`). A size that fits is centred at actual size; one that does not is scaled down with WebKit's page zoom, never below 25%, so the page still lays out at the chosen width and height: the frame is a whole number of points across and down, and the zoom never rounds up (§10, 2026-12-31). Below 25% the frame is cropped and the bar says the page lays out smaller. A custom size applies on Enter or when its field loses focus. The bar says "Viewport size only: the user agent, touch and pixel ratio stay this Mac's." It is not device emulation. In a preview's own window, a chosen size resizes the window and the page stays at 100%.

## 6. Beside the workspace (B) and its own window (C)

- **Beside.** One preview at a time sits to the right of the terminal or editor, with a seam shared with Glyph's other resize seams (drag, or ←, →, Home and End; at least 300 px for the preview and 360 px for the workspace; width kept in `huskv2.previews.sideWidth`). Focus Mode, or a window narrower than 660 px, shows it in its tab instead. Moving the showing preview beside, or giving a side preview that showed in its tab room again, returns the workspace to the tab visited before it. Choosing its tab while it shows beside puts the keyboard in its address field.
- **Own window.** Open in its own window moves the same page, with its history and state, into a window of its own (`husk-preview-window-1` to `-8`, at most eight, 320 × 240 to 3840 × 2160). The tab keeps the chrome and says the preview is in its own window, with Show window and Return to tab. Closing the window returns the preview to its tab, hidden until the tab is shown. Detached windows reach no command or plugin (tested).

## 7. Local HTML and local servers

- **Local pages** open from the palette (Preview an HTML file…), the start page, a typed path or `husk preview /absolute/path`. The native side checks the file first: a regular, previewable file (HTML, SVG, images, PDF, text), not hidden, not in Library, not directly in the home folder or above it. It loads through Glyph's `glyph-preview` scheme (`browser/local.rs`; `http://glyph-preview.localhost/` on Windows), never as a file URL. The address names a path inside the folder, and the folder comes from the preview itself, so a page cannot name another. Every request, for the page and for everything it loads or fetches, is checked on canonical paths: no `..`, no symbolic link that resolves outside, no hidden file such as `.env` or `.git`, regular files only (opened without following a link), at most 64 MiB. A navigation to a file that is not there is refused as not in the folder; an address cannot climb above the folder, so `../page.html` from the top page names a file inside it. Each response carries a content policy that keeps the page off the network (every source is the page's own scheme, `data:` or `blob:`), with no forms and no plugins, and is never cached. The address field shows the file's path. A link onto the web never loads in a local preview; it can open as a web preview of its own on a click. The chrome says "Reads only the files in folder. Links that leave that folder are blocked."
- **Relative paths.** `husk preview page.html` sends the full path when the file exists (zsh, bash and fish; PowerShell has no `husk` command). Glyph itself never guesses: a relative path that reaches it gets the notice asking for the full path.
- **Local servers.** The terminal's port strip names the server and offers "open preview" (a quick preview). The Ports panel and the start page list the same servers. Nothing is discovered by probing: only addresses terminals printed, and listening sockets when someone asks.

## 8. Console, diagnostics, screenshots and Ask Glyph

- **Console** (built). The Console button shows the page's messages, errors and unhandled rejections, with error and warning counts on the button and in the panel, and how many the page logged beyond its list. It is read only while the preview can be seen, kept in the window's memory (500 lines at most), cleared on request, and never stored or sent. The panel says so.
- **Diagnostics** (built, `95aa013`). What Glyph refused or could not do appears in the same list as Glyph's own lines: refused navigations and windows, downloads, pages that did not open and addresses where nothing loaded. A page's own plumbing (`data:`, `blob:` and `about:` frames) gets a line but no banner. These lines are never counted as the page's errors.
- **Screenshot capture: not implemented.** WKWebView's `takeSnapshotWithConfiguration:completionHandler:` needs an Objective-C block (`block2`) and AppKit image encoding (`objc2-app-kit` NSImage and NSBitmapImageRep features), which this stream may not add to the Cargo files. Drawing the view into a bitmap from Rust returns a blank image for out-of-process WebKit content, and screen capture would need Screen Recording permission for the whole window. Nothing is claimed.
- **Attaching a screenshot to Ask Glyph: not implemented.** It needs the screenshot above, and an explicit attachment entry point in the composer (`src/ai/*`, Production Guard's files), where an image would get the review an attachment needs. No page content, console line or screenshot is sent to an AI provider, automatically or otherwise.
- **Ask Glyph about a console error: not implemented,** for the same reason: page text is untrusted and would need the guard's secret scan before any explicit send.
- **Developer tools: none claimed.** No Web Inspector integration is built.

## 9. Tests and mutation checks

| Suite | Result |
|---|---|
| `browser` (Rust, `cargo test -q browser`) | 30 pass: labels and window slots, the navigation policy (schemes, Glyph origins by every alias, words, credentials, local mode), safe addresses for WebKit, titles, local scope (symlinks, hidden files, home and Library), console parsing of hostile results, notice limits, capability files, permissions in Info.plist |
| `previewNative.test.ts` | 13 pass: nothing native without an address or while hidden; late and failed creates closed, labels never reused; navigate only for a new request; mode change recreates; visibility, bounds and zoom only on change; own window and back; a closed window not reopened |
| `BrowserPanel.test.tsx` | 12 pass: start page loads nothing; restored preview loads when shown; native points at Glyph zoom; hidden under overlays; other pages' events ignored; "nothing loaded"; popups and local-page offers inside the folder only, never downloads or Glyph origins; console and diagnostics; system browser for web addresses only, without credentials; typed address keeps a quick preview |
| `PreviewWorkspace.test.tsx` | 6 pass: tab, side and parked placement without remounting; Focus Mode and narrow windows; seam keys and stored width; overlays, including real offer notices |
| `previewStore`, `previewTabs`, `previewContinuation`, `viewport`, `previewShortcuts`, `previewRequests`, `address`, `notices`, `portStore`, `BrowserPanel.styles` | 45 pass |
| `TabBar.test.ts`, `tabNavigator.test.ts`, `WorkspacePanels.test.tsx` | 27, 11 and 15 pass; new: preview chips and their menu, navigator rows, no remount of terminal or editor |
| Targeted batches (`src/browser`, `src/preview`, `src/workspace`, `src/toast`, `src/shell`, `src/command-palette`, `src/terminal`, `src/windowCommands.test.ts`) | All pass. `src/explorer/ExplorerEntryIcon.test.tsx` fails in this worktree only because `public/icons` is generated and ignored; it is untouched here |

Mutation checks, each rule broken on purpose, one at a time, and restored byte for byte:

| Area | Rules broken | Caught |
|---|---|---|
| Rust isolation (`fae6cd2`) | 24: any label accepted, an untracked label driven or navigated, a local preview leaving its folder, loopback aliases and app hosts of Glyph's origins, any `about:`, other schemes, credentials kept, words searched, symlink escape, hidden files, `..`, paths not resolved, home root, Library, WebKit-unsafe addresses, console bounds and control characters, notice limit, a capability by window or ACL, a capability glob, a camera usage key | 24 |
| Renderer isolation (`fae6cd2`) | 6: external any scheme, external keeping credentials, stored secrets, a default page (google.com), stored any scheme, the panel's external link unchecked | 6 |
| Native controller | 15: failed and late creates left open, created while hidden, closed window reopened, failed request retried by itself, labels reused, stale pages closed every time, navigation on every sync, mode change reusing a page, hidden page left visible, window page placed in the main window, go without a page, any label owned, start page keeping a page, detach before create | 15 |
| Surface | 18: other pages' events, overlays, Glyph zoom, unreachable page shown, external unchecked, parked page shown, typed address in a new tab, popup opened in place, file windows outside or beside the folder, scope from the shown folder, web links from local pages, any refusal offered, diagnostics (counted, banner, missing, unlabelled) | 18 (one only after a test was added) |
| Store and persistence | 11: quick not replaced, two beside, typed or sized stays quick, limit drops a kept tab, page report reloads, credentials, hidden paths, schemes, two beside restored, no limit | 11 |
| Shortcuts | 6: terminal, editor and pane keys taken, other fields taken, ⌘⇧L taken, Ctrl+R on macOS | 6 (one only after a test was strengthened) |
| Requests, tab order, viewport | 12: relative path guessed, password kept, hidden folders, direction overrides, previews after Settings, no wrap, returning to the leaving preview or to the oldest tab, no minimum scale, Glyph zoom ignored in width and height, not centred | 12 (one only after a test was strengthened) |
| Workspace | 16: side placement while hidden, side in Focus Mode or a narrow window, side crowding the workspace, width not kept, surface remounted on move, side flag not set or not reported, notices ignored or all counted, hidden and own overlays counted, alerts ignored, layers remounted when previews open, preview layer always shown, background preview active | 16 |
| Tab strip | 2: credentials in a tab's hover text, a local file to the system browser | 2 |

**Lead fixes from the security review (2026-12-30).** Rust: `channel_delivery` 4 (direct delivery of JSON and bytes, the interceptor registered); `browser` 36, adding the scheme's round trip (a name with `%`), its refusals (hidden, `..`, encoded separators, links out, special files), what it serves (403 without a folder, 405, 404, 413, its headers, HEAD), navigation to missing files, data kept in memory only, local pages through the scheme only, titles without bidirectional controls, the console drain's bound and window titles. Vitest: `address` (query dropped, routes, token-like segments), `previewStore`, `previewContinuation` and `windowCommands` (`frame-src 'none'`). Mutation: the missing-file refusal removed, caught. After the native round (`4b23324`): `browser` 37 (no plugin link script; download names from the scheme), `viewport` (a whole number of points across, at exactly the zoom that keeps the chosen width) and `TailscaleSettingsDialog` (its link opens with `openUrl`).

Not testable without a real webview, so left to §10: the main-window-only caller check, download cancellation, popup denial, no focus on creation, link previews off, the website data store, the scheme's content policy and WebKit's permission answers.

## 10. Native verification

Glyph Dev from `ws/browser` in the sandbox, as the runbook describes. Synthetic content only: the fixtures, `127.0.0.1` and `example.invalid`. Repeat the rows marked ◆ in Carbon, Graphite, Pitch Black (the brief's AMOLED Black) and Light, and the page must look identical in all four.

Setup: in a Glyph terminal at the repository root, start the Vite fixture (`design/phase10d/browser-fixtures/README.md`). For the symbolic link row, create the link it describes in the sandbox copy.

| # | Case | Steps | Expected |
|---|---|---|---|
| 1 ◆ | Detected server, quick preview | Start the Vite fixture | The port strip names Vite. Click open preview: an italic tab opens, the badge says Vite, the dot settles, the page shows its own blue on pale blue |
| 2 | Quick preview replaced, then kept | Run `husk preview http://127.0.0.1:5199/other.html` | The same italic tab shows the other page; no new tab. Double-click the tab: it turns upright. Run it again: a new italic tab opens |
| 3 | Output offers, never opens | `printf '\033]777;husk;preview;http://127.0.0.1:5199/\a'` | A "Preview this?" notice with Preview; nothing opens until it is pressed. With a preview filling the workspace, the page hides while the notice shows |
| 4 ◆ | Local HTML | Palette › Preview an HTML file…, choose `local-site/index.html` | Styles, logo and swatches load; the note names the folder; the address field shows the file's path; About works and Back returns |
| 5 | Leaving the folder | On the local page, click each link in "Leaving this folder", the fetch button and the symbolic link | Each is refused with its notice (outside the folder, hidden file, web address with "open as new preview", e-mail link, No download); fetch reports refused; `outside.html` never shows; each refusal is also a glyph line in the Console |
| 6 | Windows from a local page | Click "About in a new window", then "The same file in a new window" | The first offers "open as new preview" (opens About as a second local preview); the second shows the notice only |
| 7 ◆ | Navigation failures | Type `127.0.0.1:9`, then `https://preview.example.invalid/` | "Nothing loaded from 127.0.0.1:9…" and the same for the invalid host, with "try again"; no blank page; the dot shows the error |
| 8 | Console | In the Vite fixture: Count, Warn, Throw an error, Reject a promise, then open Console | Each appears once with its level; the button counts 2 errors and 1 warning; Clear empties it |
| 9 | Blocked and refused (web) | In the Vite fixture: A new window, window.open, Download, A local file, Glyph's own interface, e-mail | Popups offer open here, open as new preview and the system browser; the download says No download and nothing appears in Downloads; the rest are refused; nothing else opens |
| 10 ◆ | Viewport sizes | Viewport size › Desktop, Tablet, Mobile, Custom 1000 × 640, Fill | The fixture's readout shows each width and height in CSS px (scaled when it does not fit, never below 25%); Touch points stays 0; Fill returns to the whole area |
| 11 | Glyph zoom | Settings › Appearance zoom at 150%, then back | The page fills exactly its area at each zoom; no gap or overlap at the edges |
| 12 ◆ | Several previews | Keep three previews open (two web, one local); switch with ⌘1–9, Ctrl+Tab and the Tab Navigator | Each shows its own page with its history; none reloads when switched; a terminal keeps running `top` meanwhile |
| 13 ◆ | Side by side | With a preview's tab showing, tab menu › Show beside the workspace; then switch to an editor tab | The main area returns to the tab visited before (never left empty) with the preview to its right; drag and arrow keys resize; Focus Mode hides it and leaving Focus brings it back; at under 660 px it shows in its tab |
| 14 | Overlays | With a preview showing, open the tab context menu, the palette and a dialog | The page hides while each is over it and comes back after |
| 15 ◆ | Own window and restore | Open in its own window; use Show window; choose Tablet; then close the window with ⌘W | The same page, scroll and history move to a window titled “Preview —” and the page's title; Tablet resizes the window; closing returns it to its tab, which shows it when chosen |
| 16 | Keyboard | Click into the address field, then the page | ⌘L, ⌘R, ⌘., ⌘[ and ⌘] work from the chrome (⌘[ and ⌘] stay the text's in the address field); in the page they go to the page; in a terminal Ctrl+L still clears |
| 17 | Relaunch | Open `http://fixture-octocat:fixture-not-a-real-token@127.0.0.1:5199/?token=fixture-not-a-real-token&page=2`, then quit with three previews open and relaunch | On opening: the credentials notice, and the address field shows no user name or password (the page itself gets `?token=…`, as it asked). After relaunch: the tabs return and load nothing until shown, and that tab's address is `http://127.0.0.1:5199/`, without the user name, password or query |
| 18 | Live update | With the Vite fixture shown, edit its headline in `src/main.jsx` | The page updates in place |
| 19 | Permissions | In the Vite fixture: Ask for the camera, the microphone, location, and to notify | Each answer reads refused or denied, no system prompt appears, the camera light stays off and Glyph keeps running |
| 20 | Requests from a local page | With the Vite fixture running and `.env` created (README), on `local-site/index.html` press fetch("style.css"), fetch("../outside.html"), fetch(".env") and fetch and an image from 127.0.0.1:5199 | "read … characters"; "refused: 404" twice; "blocked by the content policy" naming `connect-src` and `img-src` |

### Native results (lead, sandbox build of `6d5ce9a`, 2026-12-30)

Run in Carbon with the fixtures above. The four-appearance repeats of the ◆ rows were not run. The session stopped when the screen locked: every accessibility action and synthetic key is refused while it is locked, and the lead does not unlock it.

| # | Result |
|---|---|
| 1 | Pass |
| 2 | Pass. The tab was kept with its menu's Keep open; a double-click was not sent, because the window is never made key |
| 3 | Pass: the offer names the address, nothing opens, and a preview in the main area hides behind it |
| 4 | Pass, through the scheme. `husk preview index.html` in zsh sent the full path. The address field shows the file's path |
| 5 | Pass for the link one folder up and the symbolic link (not in the folder), the hidden file, the web address (with "open as new preview") and the e-mail link. The download link showed no notice: fixed in `4b23324`, not run again |
| 6 | `window.open("about.html")` offers "open as new preview", and the second local preview shows About. The `target=_blank` links did nothing: fixed in `4b23324`, not run again |
| 7 | Pass, with "open in system browser" for the invalid host |
| 8 | Pass: 2 errors and 1 warning; Clear empties the list |
| 9 | `window.open`, the download ("No download" for `other.html`, no file written), Glyph's own interface and the e-mail link pass. WebKit refuses "A local file" from a web page before Glyph is asked, so no notice shows; the page stays. `target=_blank`: as in row 6 |
| 10 | Every size applies, but the page was laid out a CSS pixel off (Tablet 767 × 1023, Mobile 389 × 843). Fixed in `4b23324`, not run again |
| 11 | Pass: at Glyph zoom 120% the page fills its area at actual size |
| 12 | Pass: Ctrl+Tab, Ctrl+Shift+Tab, ⌘8 and the Tab Navigator; the page's counter survives every switch; `top` keeps running |
| 13 | Pass: the main area returns to the tab visited before, Focus Mode hides the column and brings it back, the arrow keys resize it in 24 px steps, and under 660 px it leaves the column. A drag was not sent. With a preview in the main area and another beside it, the status bar is pushed out of view (§11) |
| 14 | The palette hides the side preview's page. The tab menu and a dialog were not run (screen locked) |
| 15–18 | Not run (screen locked) |
| 19 | Pass: camera and microphone refused, location denied, notifications denied; no system prompt |
| 20 | Pass: "read 1245 characters"; "refused: 404" for `../outside.html` and for `.env`, which exists in the sandbox copy; "blocked by the content policy: connect-src, img-src" |

Found and fixed in this round (`4b23324`): the opener plugin's link script, injected into every webview, cancelled a preview's `target=_blank` clicks and then failed its call; WebKit cannot download from the local scheme, so the download failed before Glyph was asked; and a fractional frame with a rounded zoom laid pages out a CSS pixel narrow.

### Native results (lead, sandbox builds of `12f1b43` and this round's fixes, 2026-12-31)

Rows 5, 6, 9 and 10 again, then 14–18, in Carbon; then one composite per appearance for the ◆ rows. Evidence: `design/review/phase10d/` 07–10.

| # | Result |
|---|---|
| 5 | Pass: the local page's download says "This page started a download of logo.svg. Previews never save files."; no file was written |
| 6 | Pass: "About in a new window" offers "open as new preview", which opens a second local preview on About; "The same file in a new window" says only that the file is not in the preview's folder |
| 9 | Pass: `target=_blank` says "This page asked to open example.com in a new window. Previews never open windows by themselves.", with open here, open as new preview and open in system browser (none followed) |
| 10 | Pass after a fix (below): Desktop 1440 × 900, Tablet 768 × 1024 and Mobile 390 × 844 scaled, Custom 1000 × 640 at actual size, Custom 333 × 777, 333 × 1777, 1333 × 1777 and 1333 × 777 scaled, and Fill; Touch points stays 0 |
| 14 | Pass: the tab menu, the palette and the keyboard shortcuts dialog each hide the page, which returns when they close |
| 15 | Pass: the page and its history move to “Preview — Vite fixture · other page”; Show window; Tablet makes the window 768 × 1024; closing it returns the page to its tab with its history, at Tablet (768 × 1024 CSS px). ⌘W acts on the key window and this session never makes Glyph active, so the window's close button was pressed: both send the same close request |
| 16 | Pass: from the chrome, ⌘L focuses the address field, ⌘R reloads (the page's counter resets), ⌘[ and ⌘] go back and forward; in the address field ⌘[ leaves the address alone; with the page focused, ⌘L stays with the page; Ctrl+L clears a terminal, which keeps the keyboard. ⌘. could not be seen: the local page loads at once |
| 17 | Pass: the credentials notice, and the address field shows `http://127.0.0.1:5199/?token=…&page=2`. After quitting with four previews open and relaunching, the tabs return and that tab's address is `http://127.0.0.1:5199`. Neither the user name nor the token is anywhere in the sandbox home, Glyph's state included. Found on the first relaunch and fixed in `12f1b43`: a restored side preview whose first load had failed aborted Glyph, because wry reads a WebKit address that does not exist yet (§11) |
| 18 | Pass: editing the headline in `src/main.jsx` updates the page. Vite reloads it, because the entry module changed, so the page's counter resets. The file was restored and `git diff` is clean |
| ◆ | Graphite (07), Pitch Black (08) and Light (09): the Vite badge and dot, Mobile scaled, a blocked-window notice and the console, each legible and consistent; the side column in Light (10). Rows 1, 4, 7, 12 and 13 were not repeated in each appearance: their surfaces are the ones in these captures |

Found and fixed in this round, each with a test that fails without the fix:

- **A page a CSS pixel short** (`viewport.ts`). wry rounds a native view's bounds to whole points and WebKit truncates the page's size, so Mobile at 86% (729.3 points) laid out 843 tall. The frame is now a whole number of points across and down, the zoom is the single-precision value never above the exact ratio, and when no whole height lands within a CSS pixel, one point less across is tried, down to 5% smaller. Where none fits (near 25%), the height rounds down, so the page is never taller than chosen. The test models WebKit's measurement over presets, custom sizes, areas and interface zooms.
- **Custom sizes ignored Enter** (`BrowserPanel.tsx`). A form of two fields and no submit button is never submitted by Enter, so a typed size applied only when the field lost focus. Each field now applies it on Enter.
- **Too large even at 25%** (`viewport.ts`, `BrowserPanel.tsx`). The frame is cropped and the page lays out smaller, but the bar still said "shown at 25%". It now says, for example, "7680 × 777 does not fit here even at 25%, so the page lays out smaller than that."
- **Another terminal's command** (`terminal/registry.ts`, `ai/terminalContext.ts`, outside this stream). "A command is running" belongs to the active terminal, but switching terminals never reset it. With Vite running in one tab, Task Mode's Terminal steps in another said "Terminal is busy", and a command that finished in a tab left behind stayed running. A terminal that becomes active now brings its own state, without a "command finished" notification.

Found, not fixed (P2, outside this stream): the keyboard shortcuts, Diff and Cloud Sync dialogs ignore Escape and leave the keyboard behind them; only × and the backdrop close them.

## 11. Limits

- **Keys inside the page stay the page's.** While the page has keyboard focus, none of Glyph's shortcuts reach Glyph (menu accelerators still do). Click the chrome to give the keyboard back. Forwarding chosen keys would need a native key monitor on preview webviews.
- **A plain confirmation notice can sit under a page.** Notices that ask for a decision or report an error hide the page; a brief "Copied" does not, rather than blank the page for a few seconds.
- **Failures are inferred.** wry reports no failed load, so "nothing loaded" is decided in the interface: no commit, loading stopped and the address unchanged after a second.
- **A page that never finishes** keeps its loading state until Stop.
- **WebKit's address can be empty.** On macOS wry unwraps it, which aborts the app before a page's first load commits or after it fails. Glyph reads a preview's address itself (`browser/native.rs`, `12f1b43`, test-guarded); Tauri asks wry only when it resolves a command's scope, which a preview page never reaches (§2).
- **Sign-ins do not carry over.** Each preview's website data lives in memory only (§2), so signing in to a development app in one preview does not sign in another, and nothing survives a relaunch.
- **Local pages share one origin** (`glyph-preview://localhost`). Each preview's storage is its own, so two local previews still cannot see each other's.
- **Detached windows' positions** may be remembered per slot by the window-state plugin.
- **Two previews at once.** With a preview in the main area and another beside it, the status bar is pushed out of view (P2; with a terminal or an editor in the main area it shows).
- **A file link on a web page** is refused by WebKit itself, before Glyph is asked, so no notice explains it.
- **Channel fetches.** Glyph delivers channel messages directly (§2), so Tauri 2.11.5's channel fetch queue, and the race in it that 2.12 fixes, are not used.
- **Titles are not throttled.** Each title change is cleaned (no control or invisible formatting characters; the first 1,000 characters looked at, 200 kept), but a page can change it as often as it likes.
- **Upstream checks.** Camera and microphone stay refused only because the app declares no usage description (§2, test-guarded). Tauri's navigation hook lets through an address it cannot parse, without asking Glyph.

## 12. Changes needed outside this stream

Done by the lead on 2026-12-30:

- **`tauri.conf.json`:** the CSP's `frame-src` is `'none'` (`windowCommands.test.ts`). No iframe remains in Glyph's interface, and the old value let any `https:` page be framed in the main webview.
- **Shell integrations:** `husk preview` completes an existing relative path in zsh, bash and fish (§7).
- **`ShortcutsDialog.tsx`:** lists the shortcuts in §4, each "not while the page has the keyboard".
- **`src-tauri/src/lib.rs`:** besides the nine registrations from `fae6cd2`, the channel interceptor (§2) and the `glyph-preview` scheme (§7). `design/preflight/native-commands.tsv` is current.
- **Tauri 2.12** is no longer needed for the channel fix, since Glyph delivers channel messages itself (§2).
- **CAPABILITY_MATRIX** stays the dated Phase 09 inspection, as it does for every other row; this record is the browser's current state.

Proposed for later (P2, for the operator's review):

- **Settings search:** entries for "preview", "browser" and "viewport" pointing at the palette commands.
- **Explorer:** an "Open in preview" item for HTML files, calling the same local-preview path (`browserLocalCheck`, then a quick preview).
- **Screenshots and Ask Glyph attachment:** not built. They would need `block2`, the `objc2-app-kit` `NSImage` and `NSBitmapImageRep` features, and an explicit attachment entry point in the composer under the guard's review.
- **Title throttling** (§11).

**Status:** integrated into `design/transformation` (2026-12-30). Unit and mutation checks pass. Native checks are partly run (§10); rows 5, 6, 9 and 10 need a second run for `4b23324`, and rows 14–18 and the four appearances remain.
