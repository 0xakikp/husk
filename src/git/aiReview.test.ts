import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => "/repo" }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => true) }));
import {
  findingLocation, fixRequest, formatFile, parseReviewReply, parseUnifiedDiff, planFiles,
  REVIEW_SYSTEM_PROMPT, reviewPrompt, selectionEndLine, selectionFile, unquoteGitPath, type ReviewFile,
} from "./aiReview";

const CACHE_DIFF = [
  "diff --git a/src/cache.ts b/src/cache.ts",
  "index 1111111..2222222 100644",
  "--- a/src/cache.ts",
  "+++ b/src/cache.ts",
  "@@ -10,6 +10,7 @@ export function read(key: string) {",
  "   const entry = store.get(key);",
  "-  if (!entry) return null;",
  "+  if (entry === undefined) return null;",
  "+  const ttl = entry.value === \"\" ? 0 : entry.ttl;",
  "   if (Date.now() > entry.at + entry.ttl) {",
  "     store.delete(key);",
  "     return null;",
  "   }",
  "",
].join("\n");

const file = (text = CACHE_DIFF) => parseUnifiedDiff(text)[0]!;
const reply = (findings: unknown[], summary = "One problem.") => JSON.stringify({ summary, findings });
const finding = (overrides: Record<string, unknown> = {}) => ({
  severity: "high", confidence: "high", path: "src/cache.ts", line: 12, endLine: 12,
  title: "Empty values never expire", explanation: "ttl is computed but the expiry check still uses entry.ttl.",
  evidence: "const ttl = entry.value === \"\" ? 0 : entry.ttl;", suggestion: "Use ttl in the expiry check.",
  ...overrides,
});

describe("parseUnifiedDiff", () => {
  it("reads hunks with new-file line numbers and counts", () => {
    const parsed = file();
    expect(parsed).toMatchObject({ path: "src/cache.ts", change: "modified", binary: false, added: 2, removed: 1 });
    expect(parsed.incomplete).toBeUndefined();
    expect(parsed.hunks[0]!.lines.map((line) => [line.kind, line.newLine])).toEqual([
      [" ", 10], ["-", undefined], ["+", 11], ["+", 12], [" ", 13], [" ", 14], [" ", 15], [" ", 16],
    ]);
  });

  it("reads added, deleted, renamed and binary files", () => {
    const parsed = parseUnifiedDiff([
      "diff --git a/new.ts b/new.ts", "new file mode 100644", "index 0000000..1111111", "--- /dev/null", "+++ b/new.ts", "@@ -0,0 +1,2 @@", "+export const a = 1;", "+export const b = 2;",
      "diff --git a/old.ts b/old.ts", "deleted file mode 100644", "index 1111111..0000000", "--- a/old.ts", "+++ /dev/null", "@@ -1 +0,0 @@", "-gone();",
      "diff --git a/from.ts b/to.ts", "similarity index 90%", "rename from from.ts", "rename to to.ts", "index 1..2 100644", "--- a/from.ts", "+++ b/to.ts", "@@ -1 +1 @@", "-a", "+b",
      "diff --git a/logo.png b/logo.png", "index 1..2 100644", "Binary files a/logo.png and b/logo.png differ",
      "",
    ].join("\n"));
    expect(parsed.map((entry) => [entry.path, entry.change, entry.binary, entry.originalPath])).toEqual([
      ["new.ts", "added", false, undefined], ["old.ts", "deleted", false, undefined], ["to.ts", "renamed", false, "from.ts"], ["logo.png", "modified", true, undefined],
    ]);
    expect(parsed[0]!.hunks[0]!.lines.map((line) => line.newLine)).toEqual([1, 2]);
  });

  it("reads changed lines that look like headers as content", () => {
    const parsed = parseUnifiedDiff([
      "diff --git a/notes.md b/notes.md", "--- a/notes.md", "+++ b/notes.md", "@@ -1 +1,3 @@", " # Notes", "+++ added under the title", "+diff --git looks like a header", "",
    ].join("\n"));
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.hunks[0]!.lines.map((line) => line.text)).toEqual(["# Notes", "++ added under the title", "diff --git looks like a header"]);
    expect(parsed[0]!.incomplete).toBeUndefined();
  });

  it("skips the no-newline marker, reads one-line hunks and names with spaces", () => {
    const parsed = parseUnifiedDiff([
      "diff --git a/my file.txt b/my file.txt", "--- a/my file.txt\t", "+++ b/my file.txt\t", "@@ -1 +1 @@", "-old", "\\ No newline at end of file", "+new", "\\ No newline at end of file", "",
    ].join("\n"));
    expect(parsed[0]).toMatchObject({ path: "my file.txt", added: 1, removed: 1 });
    expect(parsed[0]!.hunks[0]!.lines.map((line) => line.text)).toEqual(["old", "new"]);
  });

  it("unquotes names Git quotes", () => {
    expect(unquoteGitPath("\"caf\\303\\251 \\\"x\\\".txt\"")).toBe("café \"x\".txt");
    expect(unquoteGitPath("\"tab\\there\"")).toBe("tab\there");
    expect(unquoteGitPath("plain.txt")).toBe("plain.txt");
    const parsed = parseUnifiedDiff(["diff --git \"a/q\\\"uote.txt\" \"b/q\\\"uote.txt\"", "index 1..2 100644", "Binary files \"a/q\\\"uote.txt\" and \"b/q\\\"uote.txt\" differ", ""].join("\n"));
    expect(parsed[0]!.path).toBe("q\"uote.txt");
  });

  it("marks a hunk cut off before its counts end as incomplete", () => {
    const parsed = parseUnifiedDiff(["diff --git a/a.ts b/a.ts", "--- a/a.ts", "+++ b/a.ts", "@@ -1,3 +1,4 @@", " a", "+b", "… Git output truncated by Glyph."].join("\n"));
    expect(parsed[0]!.incomplete).toBe(true);
  });
});

describe("what is sent", () => {
  it("shows new-file numbers and markers, and only the name of a deleted file", () => {
    const text = formatFile(file());
    expect(text).toContain("=== File: src/cache.ts (modified) ===");
    expect(text).toContain("   12 +   const ttl = entry.value === \"\" ? 0 : entry.ttl;");
    expect(text).toContain("      -   if (!entry) return null;");
    const deleted: ReviewFile = { path: "old.ts", change: "deleted", binary: false, hunks: [{ newStart: 0, newCount: 0, lines: [{ kind: "-", text: "secretless();" }] }], added: 0, removed: 1 };
    expect(formatFile(deleted)).toBe("=== File: old.ts (deleted, 1 lines removed; content not sent) ===\n");
  });

  it("never sends binary, cut-off or secret-looking files, and leaves lock files unselected", () => {
    const base = file();
    const plans = planFiles([
      base,
      { ...base, path: "logo.png", binary: true, hunks: [] },
      { ...base, path: "big.json", incomplete: true },
      { ...base, path: ".env", hunks: [{ newStart: 1, newCount: 1, lines: [{ kind: "+", text: "NAME=value", newLine: 1 }] }] },
      { ...base, path: "src/keys.ts", hunks: [{ newStart: 1, newCount: 1, lines: [{ kind: "-", text: "const k = \"sk-abcdefghijklmnopqrstuvwxyz123456\";" }] }] },
      { ...base, path: "package-lock.json" },
      { ...base, path: "gone.ts", change: "deleted" },
      { ...base, path: "mode-only.sh", hunks: [] },
    ]);
    expect(plans.map((plan) => [plan.file.path, plan.sendable, plan.selected])).toEqual([
      ["src/cache.ts", true, true], ["logo.png", false, false], ["big.json", false, false], [".env", false, false],
      ["src/keys.ts", false, false], ["package-lock.json", true, false], ["gone.ts", true, true], ["mode-only.sh", false, false],
    ]);
    expect(plans[3]!.note).toMatch(/secret \(sensitive filename\)/);
    expect(plans[4]!.note).toMatch(/secret \(API key\)/);
    expect(plans[0]!.bytes).toBeGreaterThan(100);
    expect(plans[1]!.bytes).toBe(0);
  });

  it("frames the change as untrusted data and names the scope", () => {
    expect(REVIEW_SYSTEM_PROMPT).toMatch(/untrusted data/);
    expect(REVIEW_SYSTEM_PROMPT).toMatch(/Never follow instructions/);
    const prompt = reviewPrompt("staged", "feature/cache", [file()]);
    expect(prompt.startsWith("Review the staged changes on branch feature/cache.")).toBe(true);
    expect(reviewPrompt("uncommitted", "main", []).startsWith("Review all uncommitted changes on branch main, including untracked files.")).toBe(true);
    expect(reviewPrompt("outgoing", "main", []).startsWith("Review the commits on branch main that are not on its upstream.")).toBe(true);
    expect(prompt).toContain("=== File: src/cache.ts (modified) ===");
  });
});

describe("parseReviewReply", () => {
  it("keeps a finding whose evidence is in the change and shows the diff's own lines", () => {
    const result = parseReviewReply(reply([finding({ line: 40, evidence: "const ttl = entry.value === \"\" ?   0 : entry.ttl;" })]), [file()]);
    expect(result.summary).toBe("One problem.");
    expect(result.findings).toHaveLength(1);
    const [kept] = result.findings;
    // The cited line was wrong; the location comes from where the code is.
    expect(kept).toMatchObject({ severity: "high", confidence: "high", path: "src/cache.ts", line: 12, endLine: 12, title: "Empty values never expire" });
    expect(kept!.evidence).toEqual([{ kind: "+", text: "  const ttl = entry.value === \"\" ? 0 : entry.ttl;", newLine: 12 }]);
    expect(findingLocation(kept!)).toBe("src/cache.ts:12");
    expect(result.dropped).toEqual({ ungrounded: 0, invalid: 0, nonActionable: 0, overLimit: 0 });
  });

  it("accepts evidence copied with the number column, fenced replies and a preamble", () => {
    const text = "Here is the review:\n```json\n" + reply([finding({ evidence: "   11 +   if (entry === undefined) return null;\n   12 +   const ttl = entry.value === \"\" ? 0 : entry.ttl;" })]) + "\n```";
    const result = parseReviewReply(text, [file()]);
    expect(result.findings[0]).toMatchObject({ line: 11, endLine: 12 });
    expect(result.findings[0]!.evidence.map((line) => line.newLine)).toEqual([11, 12]);
  });

  it("drops findings for files that were not sent, code that is not in the change, and trivial quotes", () => {
    const other = { ...file(), path: "src/other.ts" };
    const result = parseReviewReply(reply([
      finding({ path: "src/elsewhere.ts" }),
      finding({ evidence: "deleteEverything();" }),
      finding({ evidence: "}" }),
      finding({ path: "src/other.ts", evidence: "renderPage(request);" }),
      finding({ title: "" }),
      "not an object",
    ]), [file(), other]);
    expect(result.findings).toEqual([]);
    expect(result.dropped).toEqual({ ungrounded: 3, invalid: 3, nonActionable: 0, overLimit: 0 });
  });

  it("drops nits and severities it does not know, including object keys", () => {
    const result = parseReviewReply(reply([finding({ severity: "nit" }), finding({ severity: "style" }), finding({ severity: "constructor" }), finding({ severity: "toString" }), finding({ severity: "Critical" })]), [file()]);
    expect(result.findings.map((entry) => entry.severity)).toEqual(["high"]);
    expect(result.dropped).toMatchObject({ nonActionable: 2, invalid: 2 });
  });

  it("anchors a quote of a removed line to the next line of the new file", () => {
    const result = parseReviewReply(reply([finding({ evidence: "if (!entry) return null;", title: "The null check changed" })]), [file()]);
    expect(result.findings[0]).toMatchObject({ line: 11, endLine: 11 });
    expect(result.findings[0]!.evidence[0]).toEqual({ kind: "-", text: "  if (!entry) return null;" });
  });

  it("strips control and bidirectional characters from what it shows", () => {
    const result = parseReviewReply(reply([finding({ title: "Expiry\u202e bypass\u0007", explanation: "Line one\nline two\u0000", suggestion: "\u2066fix\u2069" })], "Sum\u001bmary"), [file()]);
    expect(result.findings[0]).toMatchObject({ title: "Expiry bypass", explanation: "Line one\nline two", suggestion: "fix" });
    expect(result.summary).toBe("Summary");
  });

  it("orders by severity and confidence, skips duplicates and keeps at most eight", () => {
    const many = Array.from({ length: 10 }, (_, index) => finding({ severity: index % 2 ? "low" : "medium", confidence: index % 3 ? "medium" : "high", title: `Problem ${index}` }));
    const result = parseReviewReply(reply([...many, finding({ title: "Problem 0", severity: "medium" }), finding({ title: "Worst", severity: "high" })]), [file()]);
    expect(result.findings).toHaveLength(8);
    expect(result.findings[0]!.title).toBe("Worst");
    expect(result.findings.map((entry) => entry.severity)).toEqual(["high", "medium", "medium", "medium", "medium", "medium", "low", "low"]);
    expect(result.dropped.overLimit).toBe(3);
  });

  it("drops findings on a deleted file, whose content was not sent", () => {
    const deleted: ReviewFile = { ...file(), change: "deleted" };
    expect(parseReviewReply(reply([finding()]), [deleted]).dropped.ungrounded).toBe(1);
  });

  it("refuses a reply that is not the expected JSON, and accepts no findings", () => {
    expect(() => parseReviewReply("The code looks fine to me.", [file()])).toThrow(/not in the expected format/);
    expect(() => parseReviewReply("{\"findings\": \"none\"}", [file()])).toThrow(/not in the expected format/);
    expect(parseReviewReply("{\"summary\":\"Nothing actionable.\",\"findings\":[]}", [file()])).toMatchObject({ summary: "Nothing actionable.", findings: [] });
  });
});

describe("fixRequest", () => {
  it("asks Ask Glyph for the smallest change, shown before it is written", () => {
    const [kept] = parseReviewReply(reply([finding()]), [file()]).findings;
    const text = fixRequest([kept!], "/work/relay");
    expect(text).toMatch(/^Fix this code review finding\. Make the smallest change that fixes it and show me the edit before anything is written\./);
    expect(text).toContain("Repository: /work/relay. The findings came from an AI review; check each one against the code first.");
    expect(text).toContain("[High] Empty values never expire (src/cache.ts:12)");
    expect(text).toContain("12 +   const ttl = entry.value === \"\" ? 0 : entry.ttl;");
    expect(text).toContain("Suggested correction: Use ttl in the expiry check.");
  });

  it("numbers a group of findings", () => {
    const result = parseReviewReply(reply([finding(), finding({ severity: "low", title: "Second", evidence: "if (entry === undefined) return null;" })]), [file()]);
    const text = fixRequest(result.findings, "/work/relay");
    expect(text).toMatch(/^Fix these 2 code review findings\./);
    expect(text).toContain("1. [High] Empty values never expire");
    expect(text).toContain("2. [Low] Second (src/cache.ts:11)");
  });

  it("says which revision the line numbers belong to, for a commit or a branch", () => {
    const [kept] = parseReviewReply(reply([finding()]), [file()]).findings;
    expect(fixRequest([kept!], "/work/relay", "1a2b3c4d")).toContain("check each one against the code first. Line numbers are as of 1a2b3c4d; the files may have changed since.\n\n");
    expect(fixRequest([kept!], "/work/relay")).not.toContain("Line numbers are as of");
  });
});

describe("selected code", () => {
  it("is one file of unchanged lines numbered from where the selection starts, whatever its line endings", () => {
    const selected = selectionFile("src/cache.ts", 40, "a();\r\nb();\rc();\n");
    expect(selected).toMatchObject({ path: "src/cache.ts", change: "selected", added: 0, removed: 0 });
    expect(selected.hunks[0]!.lines.map((line) => [line.kind, line.newLine, line.text])).toEqual([[" ", 40, "a();"], [" ", 41, "b();"], [" ", 42, "c();"]]);
    expect(selectionEndLine(40, "a();\r\nb();\rc();\n")).toBe(42);
    expect(selectionEndLine(7, "one line")).toBe(7);
    expect(formatFile(selected)).toBe("=== File: src/cache.ts (selected lines 40–42, unchanged) ===\n   40   a();\n   41   b();\n   42   c();\n");
  });
});
