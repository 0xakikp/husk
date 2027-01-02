# Floating Islands refinement · Native comparison

[Open the native comparison gallery](index.html). The [Signature Notifications and Outline / Working Set review](signature/README.md) compares the additional refinements against the integrated Phase C checkpoint. The [Command Center and Recall review](search/README.md) covers the detached search fields, keyboard behavior and history staging.

These macOS window captures preserve the original pixels and color profiles from the isolated Glyph Dev sandbox. Export strips embedded text, EXIF and timestamps. The before column runs the Phase B checkpoint `407e8bb`. The review uses the same Relay workspace, synthetic Git changes, local chat history and terminal settings for both runs. The Phase C attachment contained the written brief. The previous native workspace and current baseline provided the visual reference.

| Surface | Before | After |
| --- | --- | --- |
| Carbon workspace, Files and Context | [Carbon](before/carbon.png) | [Carbon](after/carbon.png) |
| Pitch Black workspace, Files and Context | [Pitch Black](before/pitch-black.png) | [Pitch Black](after/pitch-black.png) |
| Light workspace, Files and Context | [Light](before/light.png) | [Light](after/light.png) |
| Floating tabs and terminal with the dock closed | [Workspace](before/workspace.png) | [Workspace](after/workspace.png) |
| Terminal output ruler with keyboard focus | [Ruler](before/ruler.png) | [Ruler](after/ruler.png) |
| Six tabs with the navigator filtered to Relay | [Navigator](before/tabs.png) | [Navigator](after/tabs.png) |
| Ten mixed tabs | [Ten tabs](before/many-tabs.png) | [Ten tabs](after/many-tabs.png) |
| Ask Glyph alongside the terminal | [Ask Glyph](before/ask.png) | [Ask Glyph](after/ask.png) |
| Settings | [General](before/settings.png) | [General](after/settings.png) |
| Appearance Studio | [Studio](before/studio.png) | [Studio](after/studio.png) |
| Docker with two fixture containers | [Docker](before/docker.png) | [Docker](after/docker.png) |
| Kubernetes with two fixture pods | [Kubernetes](before/kubernetes.png) | [Kubernetes](after/kubernetes.png) |
| Command Center | [Commands](before/command-center.png) | [Commands](after/command-center.png) |
| Ctrl+R Recall | [Recall](before/recall.png) | [Recall](after/recall.png) |
| Working Set | [Working Set](before/working-set.png) | [Working Set](after/working-set.png) |
| Session Outline | [Outline](before/outline.png) | [Outline](after/outline.png) |
| Reduced height, 960 × 440 | [Short window](before/short.png) | [Short window](after/short.png) |
| Narrow window, 420 × 280 | [Narrow window](before/narrow.png) | [Narrow window](after/narrow.png) |
| Wide 1440 × 900 workspace and default Context | [Wide](before/wide.png) | [Wide](after/wide.png) |
| Workspace on a 2× display | [Retina](before/retina.png) | [Retina](after/retina.png) |

The three default theme workspaces, wide Carbon, local-wallpaper workspace and detached Ask window were recaptured on the final native build, `153aad9`, which corrects cold font measurement. The other After views were captured on the integrated appearance checkpoint, `4ab56c8`, with the same visual changes and settled font metrics. The saved 267 px comparison came from that build as well.

The standard captures measure 1280 × 800 pixels at 1×. The Retina pair uses the same 1280 × 800 point window moved to a physical 2× display, producing a 2560 × 1600 pixel capture. The two smaller pairs are 1×. Each screenshot contains the target window only. Timestamps, host load in the status bar, and the recorded shell history vary between sessions.

## Default and saved dock height

The standard theme pairs were captured with the sandbox's dock-height key absent. A separate pair preserves the 267 px height previously saved by the fixture. The same native dock occupies 267 px in both captures, and the settled terminal has 130 columns and 13 rows. The 184 px refined default applies when that preference is absent. [Previously saved height](before/remembered-height.png) · [Saved height after refinement](after/remembered-height.png).

The original navigation ruler drew a continuous three-pixel track sampled at window y=185, 210 and 236. The corresponding refined pixels show the terminal background. The idle thumb paints four pixels across fourteen rows in this sample. Command and failure markers retain independent two- and three-pixel marks. The keyboard and drag area is wider than the painted thumb.

## Terminal and accessibility measurements

The native foreground terminal reported its actual PTY size. Each figure below uses columns × rows. The saved 267 px comparison is a separate workspace preference.

| Window and state | Before | After |
| --- | --- | --- |
| 1280 × 800, Files open | 130 × 23 | 130 × 23 |
| 1280 × 800, Files hidden | 162 × 23 | 163 × 23 |
| 1280 × 800, Files restored | 130 × 23 | 130 × 23 |
| 1280 × 800, default Context | 130 × 15 | 130 × 16 |
| 1280 × 800, side-by-side Ask Glyph | 59 × 23 | 59 × 23 |
| 1280 × 800, original pane after a horizontal split | 62 × 22 | 62 × 22 |
| 1440 × 900, Files open | 153 × 27 | 153 × 27 |
| 1440 × 900, Files hidden | 185 × 27 | 186 × 27 |
| 1440 × 900, Files restored | 153 × 27 | 153 × 27 |
| 1440 × 900, default Context | 153 × 17 | 153 × 20 |

Measured from the top resize separator to the status bar, default Context occupied 226 → 184 points at 1280 × 800 and 260 → 184 points at 1440 × 900. Both refined captures show the complete two-line task and both actions. The 1280 view places the two action buttons on the same 28-point row.

A synthetic foreground process recorded SIGWINCH with the terminal size and a monotonic timestamp. Each open/close operation for Context, Files and side-by-side Ask delivered one actual size change. Switching Carbon → Light → Carbon delivered zero. Closing the split restored 130 × 23. These are terminal-delivered events. The probe cannot count internal fit requests that produce the same dimensions.

An intermittent cold start initially produced a real 108 × 25 PTY at the restored font setting. A controlled pre-fix repeat could also start correctly. On the final selected-face fix, three new native launches captured window bounds, selected tab, AX input bounds, and every sandbox shell’s PTY before issuing any app command. Each restored the same 1280 × 800 window with Files visible. The fitted API PTY was 130 × 23 on every passive sample after it appeared, including two ordinary launches and one with the local wallpaper and arbitrary accent. It was already fitted at the first populated sample, about 1.8 seconds after process detection. The custom run briefly showed Ask Glyph while its terminal kept that grid. Unselected, never-fitted shells retained their 80 × 24 spawn size. These runs sampled about fifteen seconds after the first populated snapshot each.

A separate launch started with only the sandbox configuration's dark theme set to legacy `graphite`. The native palette reported Carbon current and offered Carbon, Pitch Black and Light. The standard workspace captures use the fixture's saved Iosevka, 14 pt, 1.6 line-height settings. Ordinary screenshots use comfortable density.

## Native interactions and workloads

- With six mixed tabs, the archived workspace reported one tab outside the strip. All six fit in the refined workspace. At ten tabs, the overflow control reported five hidden before and three after. The active worker tab remains readable in both ten-tab captures. The original tab set was restored after each case.
- Ctrl+R opened Recall and listed commands observed in the sandbox terminal. Both captures show the notice that saved shell history could not be read; this fixture exercised the live-session fallback.
- F6 moved focus from terminal input to the labelled output slider. Home followed by Page Down displayed early numbered fixture output. End and Escape returned focus to the terminal input. The final slider reported retained row 14,447 at the bottom after generating 12,600 numbered records over the prior fixture buffer. Its native accessible area was 23 × 558 points in the standard closed-dock view.
- The dock separator exposed its current height to accessibility. Arrow Up changed 184 → 204 points and Arrow Down restored 184. Left/Right moved keyboard focus between adjacent workspace tabs. Opening Ask alongside the terminal, switching into the full Ask tab, maximizing, restoring and returning to the original terminal restored the 130 × 23 grid.
- A generated folder under the sandbox Relay project contained 500 distinct files. Both builds exposed 500 native accessibility buttons. The final run exposed the first and last numbered filename in 2.04 seconds from issuing the expand command through enumerating the native tree. That time includes the driver and full accessibility traversal. The fixture was removed.
- Appearance Studio applied Compact, Monochrome, a nondefault blue accent and a built-in wallpaper. AX selection values confirmed all four. The compact terminal measured 130 × 24. Restoring Comfortable, Semantic, the fixture accent and wallpaper-off returned the terminal to 130 × 23. [Personalized workspace](after/personalized.png).

- Shift+F10 opened the selected tab's native-accessibility context menu. Arrow Down focused the named “Copy tab title” item; Escape dismissed it.
- Three `api` ↔ `relay` round trips used the process-scoped press command and polled the target radio button’s selected AX value. The six observations took 1.056, 1.040, 1.023, 1.021, 1.107 and 1.009 seconds. Command-to-AX confirmation for opening/closing side-by-side Ask and visiting Settings/API took 1.875–1.916 seconds. Both measurements include the focus guard, helper startup and accessibility queries. They do not measure animation frame time.
- A separate isolated Pitch Black launch used a local PNG at 38% opacity and the arbitrary accent `#986cb1`. Appearance Studio identified the image as coming from this device and showed the exact hex value. The selected conversation detached into a separate Ask Glyph window with an accessible Dock control and returned to the main window. The original wallpaper-off state, opacity, accent and Carbon theme were restored. An earlier launch showed a terminal-health notice during startup. The final wallpaper capture followed a successful shell command, an actual 130 × 16 PTY reading, and a Ready accessibility state. [Local wallpaper](after/personalized-custom.png) · [Detached Ask Glyph](after/detached.png).

### Process samples

Seven one-second-spaced observations of the sandbox's main process were taken after the matched long-output workload. The archived process used 0.33 CPU seconds over 6.05 seconds (5.5% of one core), with 123.0–124.0 MiB resident. The final process used 0.06 CPU seconds over 6.06 seconds (1.0%), with 151.8 MiB resident. The final post-workload RSS reading was approximately 28 MiB higher. After restoring and relaunching the original Carbon preview without running the large workload, a separate 6.05-second sample used 0.03 CPU seconds (0.5% of one core) and 127.8–127.9 MiB resident. These short measurements cover the main process. WebKit renderer and GPU memory, compositor frame rate, repeated-session memory growth and cross-platform performance require separate profiling.

The supplemental React/happy-dom workload rendered the full-tab TerminalAiComposer with 500 alternating synthetic messages, including 250 Markdown replies. Three fresh, single-worker Node 22.23.1 arm64 runs had median mount and commit time of 514.7 ms and median append time of 5.4 ms for message 501. All 501 message blocks and the last text were checked. The detached projection retained the latest 100. This covers DOM work and excludes WebKit layout, paint, scrolling and provider I/O.

## Remaining hands-on verification

The driver targeted only the sandbox process and handed focus back to the owner’s frontmost app. System accessibility settings remained under the owner’s control. PID-directed pointer drags on the ruler, dock seam and tab left the non-key WebView's slider value, dock size and order unchanged. The keyboard and accessibility observations above are independent of those attempts.

1. In the focused native window, drag the output thumb to a retained command, resize Context vertically and reorder two tabs. Confirm the thumb follows the pointer, terminal text stays selectable, and data and focus follow the selected tab.
2. With VoiceOver running, check rail tool labels, tab selection, overflow, expanded/collapsed Context, ruler position and return to typing. Check visible keyboard focus and trackpad hover/scroll in the focused window with each theme.
3. On target platforms, check OS increased contrast, forced colors, reduced motion and the user’s scrollbar visibility setting. Check paint and drag smoothness while terminal output streams.

## Fixture inputs

The [Docker](fixtures/docker) and [kubectl](fixtures/kubectl) fixtures answer the list and discovery requests for this review from static records. They require `GLYPH_DEV_SANDBOX=1`. They have no network or daemon access and do not dispatch to other CLIs. Both serve the `relay-fixture` context. Docker lists `relay-api` running and `relay-worker` exited. Kubernetes lists both pods Ready in namespace `relay`.

For local reproduction, build the sandbox with `GLYPH_DEV_SANDBOX=1 GLYPH_DEV_AI_CLI=0 scripts/glyph-dev.sh build`. The generated sandbox launcher resets its child PATH. For the fixture run, prepend the absolute path of this repository’s `design/review/floating-islands-refinement/fixtures` directory to the PATH assigned inside the generated sandbox launcher, launch that sandbox, and restore the launcher file. Verify the sandbox process received the fixture path ahead of system tools before opening Tools. Open Docker or Kubernetes from Tools. The Kubernetes rows appear below the namespace and category controls. Refresh reads the fixtures again. The terminal fixture contains numbered output, a deliberately unsuccessful `false` command, source files and one synthetic change.
