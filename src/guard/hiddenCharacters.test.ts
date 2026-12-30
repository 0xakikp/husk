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
