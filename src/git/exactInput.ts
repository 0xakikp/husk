/** For fields whose text must stay exactly as typed: branch and folder
 *  names, and searches. WebKit on macOS otherwise offers to capitalise or
 *  correct them, and "Release" is a different branch from "release". */
export const EXACT_INPUT = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false } as const;
