/* Production Guard · characters a review cannot show (Phase 10C).
 *
 * Control characters, zero-width characters, direction marks and the
 * bidirectional embeddings, overrides and isolates do not show, or change
 * how the text around them shows. A command that contains them can read
 * differently on screen from what the shell runs, so a review shows each one
 * as U+FFFD and says so, the Guard asks before running it, and Retry
 * refuses it. Line feeds are left to the callers that handle lines. */

/* C0 and C1 controls except tab and line feed. Then the characters Unicode
   says to show as nothing (Default_Ignorable_Code_Point): soft hyphen,
   combining grapheme joiner, Arabic letter mark, the Hangul and Khmer
   fillers, Mongolian variation selectors and vowel separator, zero-width
   characters and direction marks, bidirectional embeddings, overrides and
   isolates, word joiner and the invisible operators, variation selectors,
   the byte-order mark, shorthand and musical format controls, and tags,
   which can spell text no one sees. Then the line and paragraph separators,
   which some views show as a line break, the Braille blank, which shows as a
   space but is none, and the interlinear annotation characters. */
const CONTROLS = "\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f";
const INVISIBLE = [
  "\\u00ad", "\\u034f", "\\u061c", "\\u115f\\u1160", "\\u17b4\\u17b5", "\\u180b-\\u180f", "\\u200b-\\u200f", "\\u2028-\\u202e",
  "\\u2060-\\u206f", "\\u2800", "\\u3164", "\\ufe00-\\ufe0f", "\\ufeff", "\\uffa0", "\\ufff0-\\ufffb",
  "\\u{1bca0}-\\u{1bca3}", "\\u{1d173}-\\u{1d17a}", "\\u{e0000}-\\u{e0fff}",
].join("");

/** Every hidden character, tab included. The u flag reads a character
 *  outside the basic plane as one, so it shows as one U+FFFD. */
export const HIDDEN_CHARACTERS = new RegExp(`[\\u0009${CONTROLS}${INVISIBLE}]`, "gu");

const ANY_HIDDEN = new RegExp(`[\\u0009${CONTROLS}${INVISIBLE}]`, "u");
/* The same class without tab, which shows as space in a terminal. */
const HIDDEN_EXCEPT_TAB = new RegExp(`[${CONTROLS}${INVISIBLE}]`, "u");

export const REPLACEMENT_CHARACTER = "\ufffd";

/** Whether `text` holds a hidden character. With `tab: false`, tabs pass. */
export function hasHiddenCharacters(text: string, options: { tab?: boolean } = {}): boolean {
  return (options.tab === false ? HIDDEN_EXCEPT_TAB : ANY_HIDDEN).test(text);
}

/** `text` with every hidden character shown as U+FFFD. */
export function revealHiddenCharacters(text: string): string {
  return text.replace(HIDDEN_CHARACTERS, REPLACEMENT_CHARACTER);
}
