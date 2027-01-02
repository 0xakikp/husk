# Native review of the right-dock selector and notifications

[Open the paired screenshot gallery](../index.html#stack-Carbon)

The macOS Glyph Dev sandbox used Carbon, Pitch Black and Light with the same synthetic Relay workspace. Each main capture is a 1280 × 800 window at 1× backing scale. The two smaller window sizes are labeled below. A process-targeted accessibility driver operated the sandbox and captured its window directly. The only closed terminals were the disposable `docs`, `build` and `tests` fixtures.

## Right-dock selector

| Appearance | Outline | Working Set |
| --- | --- | --- |
| Carbon | [Before](before/selector-Carbon-Outline.png) · [After](after/selector-Carbon-Outline.png) | [Before](before/selector-Carbon-Working-Set.png) · [After](after/selector-Carbon-Working-Set.png) |
| Pitch Black | [Before](before/selector-Pitch-Black-Outline.png) · [After](after/selector-Pitch-Black-Outline.png) | [Before](before/selector-Pitch-Black-Working-Set.png) · [After](after/selector-Pitch-Black-Working-Set.png) |
| Light | [Before](before/selector-Light-Outline.png) · [After](after/selector-Light-Outline.png) | [Before](before/selector-Light-Working-Set.png) · [After](after/selector-Light-Working-Set.png) |

At the default 288 pt dock width, the original Outline and Working Set targets were 51 × 20 and 76 × 20 pt. Both refined targets measure 80 × 26 pt within a 165 × 32 pt control. The label uses the 12 px text token through 350 pt dock width and the 13 px token above it. A native window recording shows the selected surface moving through separate intermediate positions across the roughly 80 pt distance. Right Arrow advanced and wrapped, Left Arrow moved back, Home selected Outline and End selected Working Set. After each key the selected accessibility value was 1, its peer was 0 and keyboard focus followed the selected tab. [Native selector motion](after/selector-motion.gif) · [Keyboard focus](after/selector-focus-Carbon.png)

With Files open, a 960 × 550 window yields the right dock to preserve the terminal’s minimum width. The minimum-width examples use the same 1280 × 800 frame and the splitter’s Home key to set the dock to 240 pt. Both tabs retained 76 × 26 pt targets at the minimum, alongside two 28 × 28 pt actions. The minimum-width layout omits the decorative identity badge. Enter restored the original 288 pt width. [960 × 550 before](before/narrow-selector.png) · [960 × 550 after](after/narrow-selector.png) · [240 pt Outline](after/minimum-selector-Outline.png) · [240 pt Working Set](after/minimum-selector-Working-Set.png)

## Terminal-close notifications

| Appearance | Single close | Three successive closes |
| --- | --- | --- |
| Carbon | [Before](before/single-Carbon.png) · [After](after/single-Carbon.png) | [Before](before/stack-Carbon.png) · [After](after/stack-Carbon.png) |
| Pitch Black | [Before](before/single-Pitch-Black.png) · [After](after/single-Pitch-Black.png) | [Before](before/stack-Pitch-Black.png) · [After](after/stack-Pitch-Black.png) |
| Light | [Before](before/single-Light.png) · [After](after/single-Light.png) | [Before](before/stack-Light.png) · [After](after/stack-Light.png) |

A single close showed the terminal icon, title, `2 min` retention detail, Undo and Dismiss in one 258 × 46 pt card. Closing the three fixture tabs in succession showed the newest entry with `+2` in a 305 × 46 pt card. The original stack occupied 223 pt of height. At 1280 × 800 the new card ended 13 pt above the workspace status area. The original stack overlapped the status area by 14 pt. A 680 × 440 window kept the newest item and its disclosure on screen. [Narrow before](before/narrow-Carbon.png) · [Narrow after](after/narrow-Carbon.png)

| Native interaction | Result |
| --- | --- |
| Open the count, then press Escape | All three cards appeared with their own Undo and named Dismiss controls. Escape collapsed the list. [Expanded](after/expanded-Carbon.png) · [Native disclosure](after/notification-disclosure.gif) |
| Undo the middle entry | Only `build` reopened. Both `docs` and `tests` remained closed. |
| Dismiss the oldest entry | `docs` left the notification list and remained closed. The active `tests` notification retained its Undo action. |
| Open the remaining duration detail, then Undo | The full retention explanation and keyboard shortcut appeared. Undo reopened `tests` and left `docs` closed. [Retention detail](after/duration-Carbon.png) |
| Leave the list expanded while each timer runs | Closes occurred at 0.000, 1.255 and 2.501 s. All three entries were present at 4.801 s. Only `build` and `tests` remained at 6.654 s, only `tests` at 7.955 s, and the list was empty at 9.000 s. These are observation times measured from the first close. |
| Raise an independent error | Trying to create a note at the name of a read-only synthetic file produced “Failed to create note”. It stayed separately visible and dismissible beside the close group. [Before](before/error-Carbon.png) · [After](after/error-Carbon.png) |
| Raise an independent warning | A disposable shell requested a local preview for a nonexistent HTML fixture. “Glyph did not preview that file” appeared beside `Closed tests · +2`, with its own Dismiss control. [Warning](after/warning-Carbon.png) |

The side-chat sample contains a real synthetic conversation with its follow-up policy row, attachment, text input and Send action. The corrected layout lifted the card a further 42 pt above the previous integrated position. All these controls remained visible while the notification group was present. [Side chat before](before/composer-Carbon.png) · [Side chat after](after/composer-Carbon.png)

## Capture provenance

The before build was `20373b3`. The final implementation was `7143304`. The six single/stack notifications across the three appearances, the 680 × 440 notification and the staggered expiry measurements came from the initial integrated addendum build. The next merged candidate changed the 240 pt dock decoration and reserved the side-chat follow-up controls. All paired selector views, both minimum-width states, keyboard focus, expanded and duration detail, independent warning/error, side-chat evidence and the two recordings were refreshed on that candidate. The final code extends only the decoration cutoff to 284 pt. On that exact build the intermediate 272 pt dock cleanly displayed both 80 × 26 pt tabs, the 29 × 28 pt collapse target and the 28 × 28 pt close target with the decorative badge hidden. The splitter was restored to 288 pt after inspection. [Final 272 pt check](after/midwidth-Working-Set.png)

The two motion files are short, cropped window recordings. The PNGs contain the complete sandbox window with text and timing metadata removed. Native checks cover visible rendering, named accessibility controls, keyboard focus and selected values. The non-key window produced identical selected-pill pixels after accessibility press and keyboard focus. A separately painted native keyboard focus ring, VoiceOver speech and touch input were outside the verified evidence.
