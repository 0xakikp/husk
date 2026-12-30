import { describe, expect, it } from "vitest";
import { hasHiddenCharacters, revealHiddenCharacters } from "./hiddenCharacters";

/* Production Guard (Phase 10C, review L4): characters a review cannot show. */

describe("hidden characters", () => {
  it.each([
    ["zero-width space", "ls\u200b"], ["right-to-left override", "ls \u202erm"], ["isolate", "\u2066x\u2069"],
    ["byte-order mark", "\ufeffls"], ["C1 control", "ls \u0085"], ["carriage return", "a\rb"], ["escape", "\u001b[2K"],
    ["left-to-right mark", "a\u200eb"], ["word joiner", "a\u2060b"],
  ])("finds a %s", (_name, text) => {
    expect(hasHiddenCharacters(text)).toBe(true);
    expect(hasHiddenCharacters(text, { tab: false })).toBe(true);
  });

  it.each([
    ["a soft hyphen", "rm\u00ad -rf"], ["a combining grapheme joiner", "ls\u034f"], ["an Arabic letter mark", "a\u061cb"],
    ["a Hangul choseong filler", "a\u115fb"], ["a Hangul jungseong filler", "a\u1160b"], ["a Khmer inherent vowel", "a\u17b4b"],
    ["a Mongolian vowel separator", "a\u180eb"], ["a Mongolian variation selector", "a\u180bb"], ["a line separator", "ls\u2028rm"],
    ["a paragraph separator", "ls\u2029rm"], ["a deprecated format character", "a\u206ab"], ["a Hangul filler", "rm -rf\u3164/"],
    ["a Braille blank", "a\u2800b"], ["a variation selector", "a\ufe0fb"], ["a halfwidth Hangul filler", "a\uffa0b"],
    ["an interlinear annotation anchor", "a\ufff9b"], ["a shorthand format control", "a\u{1bca0}b"], ["musical formatting", "a\u{1d173}b"],
    ["a tag character", "ls\u{e0001}\u{e0072}\u{e006d}"], ["a supplementary variation selector", "a\u{e0100}b"],
  ])("second review, low: finds %s", (_name, text) => {
    expect(hasHiddenCharacters(text)).toBe(true);
    expect(hasHiddenCharacters(text, { tab: false })).toBe(true);
  });

  it("second review, low: shows a character outside the basic plane as one U+FFFD", () => {
    expect(revealHiddenCharacters("ls\u{e0001}\u{e0072}x")).toBe("ls\ufffd\ufffdx");
    expect(revealHiddenCharacters("emoji 🙂 stays")).toBe("emoji 🙂 stays");
  });

  it("a tab counts unless the caller lets tabs pass; a line feed never does", () => {
    expect(hasHiddenCharacters("ls\t-la")).toBe(true);
    expect(hasHiddenCharacters("ls\t-la", { tab: false })).toBe(false);
    expect(hasHiddenCharacters("ls\nrm")).toBe(false);
    expect(hasHiddenCharacters("plain ascii, ümlaut and emoji 🙂")).toBe(false);
  });

  it("shows each one as U+FFFD, every time it is asked", () => {
    expect(revealHiddenCharacters("ls \u202e\u2066mr\u2069\t-la\u200b")).toBe("ls \ufffd\ufffdmr\ufffd\ufffd-la\ufffd");
    // The class is global: a second call must not start halfway.
    expect(revealHiddenCharacters("a\u200bb")).toBe("a\ufffdb");
    expect(revealHiddenCharacters("a\u200bb")).toBe("a\ufffdb");
    expect(revealHiddenCharacters("line one\nline two")).toBe("line one\nline two");
  });
});
