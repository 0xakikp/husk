/* Production Guard · characters a review cannot show (Phase 10C).
 *
 * Control characters, zero-width characters, direction marks and the
 * bidirectional embeddings, overrides and isolates do not show, or change
 * how the text around them shows. A command that contains them can read
 * differently on screen from what the shell runs, so a review shows each one
 * as U+FFFD and says so, the Guard asks before running it, and Retry
 * refuses it. Line feeds are left to the callers that handle lines. */

/* C0 and C1 controls except tab and line feed; then zero-width characters
   and direction marks, bidirectional embeddings and overrides, word joiner
   and isolates, and the byte-order mark. */
const CONTROLS = "\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f";
const INVISIBLE = "\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2069\\ufeff";

/** Every hidden character, tab included. */
export const HIDDEN_CHARACTERS = new RegExp(`[\\u0009${CONTROLS}${INVISIBLE}]`, "g");

const ANY_HIDDEN = new RegExp(`[\\u0009${CONTROLS}${INVISIBLE}]`);
/* The same class without tab, which shows as space in a terminal. */
const HIDDEN_EXCEPT_TAB = new RegExp(`[${CONTROLS}${INVISIBLE}]`);

export const REPLACEMENT_CHARACTER = "\ufffd";

/** Whether `text` holds a hidden character. With `tab: false`, tabs pass. */
export function hasHiddenCharacters(text: string, options: { tab?: boolean } = {}): boolean {
  return (options.tab === false ? HIDDEN_EXCEPT_TAB : ANY_HIDDEN).test(text);
}

/** `text` with every hidden character shown as U+FFFD. */
export function revealHiddenCharacters(text: string): string {
  return text.replace(HIDDEN_CHARACTERS, REPLACEMENT_CHARACTER);
}
