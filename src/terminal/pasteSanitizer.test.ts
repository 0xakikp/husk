import { describe, expect, it } from "vitest";
import { sanitizeClipboardPaste } from "./pasteSanitizer";

describe("clipboard paste sanitising", () => {
  it("keeps ordinary text, indentation, Unicode and line breaks", () => {
    const text = "for f in *; do\n\techo \"café $f\"\r\ndone";
    expect(sanitizeClipboardPaste(text)).toBe(text);
  });

  it("removes an embedded bracketed-paste end marker and other escapes", () => {
    expect(sanitizeClipboardPaste("ls\x1b[201~\nrm -rf ~\x1b[200~")).toBe("ls[201~\nrm -rf ~[200~");
    expect(sanitizeClipboardPaste("a\x03b\x04c\x7f")).toBe("abc");
  });
});
