import { describe, expect, it } from "vitest";
import { BLOCKED_REASONS, blockedNoticeText, isQuietRefusal } from "./notices";
import type { BlockedNotice } from "./client";

const notice = (over: Partial<BlockedNotice>): BlockedNotice => ({ label: "husk-browser-1-1", reason: "popup", url: "", name: null, ...over });

describe("blocked notices", () => {
  it("words every reason the native side sends", () => {
    for (const reason of BLOCKED_REASONS) {
      const text = blockedNoticeText(notice({ reason, url: "https://example.com/" }));
      expect(text.length, reason).toBeGreaterThan(20);
      expect(text, reason).not.toMatch(/undefined|null/);
    }
  });

  it("says what was refused without the page's own data", () => {
    expect(blockedNoticeText(notice({ reason: "popup", url: "https://u:p@example.com/x" }))).toContain("example.com/x");
    expect(blockedNoticeText(notice({ reason: "popup", url: "https://u:p@example.com/x" }))).not.toContain("u:p");
    expect(blockedNoticeText(notice({ reason: "download", url: "https://example.com/r.pdf", name: "r.pdf" }))).toContain("of r.pdf");
    expect(blockedNoticeText(notice({ reason: "scheme", url: "mailto:" }))).toContain("mailto:");
  });

  it("keeps a page's own plumbing out of banners", () => {
    expect(isQuietRefusal(notice({ reason: "scheme", url: "data:" }))).toBe(true);
    expect(isQuietRefusal(notice({ reason: "scheme", url: "blob:" }))).toBe(true);
    expect(isQuietRefusal(notice({ reason: "scheme", url: "mailto:" }))).toBe(false);
    expect(isQuietRefusal(notice({ reason: "glyph", url: "data:" }))).toBe(false);
  });
});
