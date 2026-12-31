import { describe, expect, it } from "vitest";
import { formatSummaryDuration, summarizeCommandOutput } from "./outputSummary";

const lines = (...rows: string[]) => rows.join("\n");

describe("summaries read only from a known tool's own summary lines", () => {
  it("reads Vitest's files, tests and duration", () => {
    const summary = summarizeCommandOutput(lines(
      " ✓ src/router.test.ts (12 tests) 8ms",
      "",
      " Test Files  3 passed (3)",
      "      Tests  36 passed (36)",
      "   Start at  14:06:12",
      "   Duration  428ms (transform 51ms, setup 0ms, collect 90ms, tests 30ms)",
    ));
    expect(summary).toMatchObject({ tool: "Vitest", headline: "36 tests passed", detail: "3 files · 428 ms", outcome: "passed" });
    expect(summary!.evidence).toEqual(["Test Files  3 passed (3)", "Tests  36 passed (36)", "Duration  428ms (transform 51ms, setup 0ms, collect 90ms, tests 30ms)"]);
  });

  it("puts failures first, and refuses counts that do not add up to the total", () => {
    expect(summarizeCommandOutput(lines(" Test Files  1 failed | 2 passed (3)", "      Tests  1 failed | 35 passed (36)")))
      .toMatchObject({ headline: "1 failed · 35 passed", detail: "3 files", outcome: "failed" });
    expect(summarizeCommandOutput("      Tests  1 failed | 35 passed (40)")).toBeNull();
  });

  it("reads Jest's suites, tests and time", () => {
    expect(summarizeCommandOutput(lines(
      "Test Suites: 1 failed, 2 passed, 3 total",
      "Tests:       1 failed, 1 skipped, 35 passed, 37 total",
      "Snapshots:   0 total",
      "Time:        1.234 s",
    ))).toMatchObject({ tool: "Jest", headline: "1 failed · 35 passed", detail: "3 suites · 1 skipped · 1.2 s", outcome: "failed" });
  });

  it.each(["#", "ℹ"])("reads the Node test runner's closing block (%s reporter)", (marker) => {
    const summary = summarizeCommandOutput(lines(
      "not ok 4 - refuses a transfer to an account that does not exist",
      ...["tests 4", "suites 0", "pass 3", "fail 1", "cancelled 0", "skipped 0", "todo 0", "duration_ms 52.53"].map((row) => `${marker} ${row}`),
    ));
    expect(summary).toMatchObject({ tool: "Node test runner", headline: "1 failed · 3 passed", detail: "53 ms", outcome: "failed" });
    expect(summary!.evidence).toHaveLength(8);
  });

  it("does not take a Node block whose counts disagree", () => {
    expect(summarizeCommandOutput(lines("# tests 5", "# pass 3", "# fail 1"))).toBeNull();
  });

  it("reads pytest's closing line, errors included", () => {
    expect(summarizeCommandOutput("========================= 3 passed, 1 failed, 2 warnings in 0.12s =========================="))
      .toMatchObject({ tool: "pytest", headline: "1 failed · 3 passed", detail: "120 ms", outcome: "failed" });
    expect(summarizeCommandOutput("=============== 2 errors in 0.30s ===============")).toMatchObject({ headline: "2 errors · 0 passed", outcome: "failed" });
    expect(summarizeCommandOutput("=============== 5 passed in 1.02s (0:00:01) ===============")).toMatchObject({ headline: "5 tests passed", detail: "1.0 s", outcome: "passed" });
  });

  it("adds up every Cargo test binary", () => {
    expect(summarizeCommandOutput(lines(
      "test result: ok. 30 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.40s",
      "test result: FAILED. 5 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.03s",
    ))).toMatchObject({ tool: "Cargo", headline: "1 failed · 35 passed", detail: "2 test binaries · 1 ignored · 430 ms", outcome: "failed" });
  });

  it("counts go test packages", () => {
    expect(summarizeCommandOutput(lines("ok  \texample.com/ledger\t0.012s", "ok  \texample.com/ledger/api\t(cached)", "?   \texample.com/ledger/cmd\t[no test files]")))
      .toMatchObject({ tool: "go test", headline: "2 packages passed", outcome: "passed" });
    expect(summarizeCommandOutput(lines("--- FAIL: TestTransfer (0.00s)", "FAIL\texample.com/ledger\t0.010s", "ok  \texample.com/ledger/api\t0.004s", "FAIL")))
      .toMatchObject({ headline: "1 package failed · 1 passed", outcome: "failed" });
  });

  it("reads Mocha's passing, pending and failing lines", () => {
    expect(summarizeCommandOutput(lines("", "  36 passing (428ms)", "  2 pending", "  1 failing", "")))
      .toMatchObject({ tool: "Mocha", headline: "1 failed · 36 passed", detail: "2 pending · 428 ms", outcome: "failed" });
  });

  it("reads TypeScript's error count in each of its forms", () => {
    expect(summarizeCommandOutput("Found 3 errors in 2 files.")).toMatchObject({ tool: "TypeScript", headline: "3 type errors", detail: "2 files", outcome: "failed" });
    expect(summarizeCommandOutput("Found 1 error in src/ledger.ts:14")).toMatchObject({ headline: "1 type error" });
    expect(summarizeCommandOutput("Found 2 errors in the same file, starting at: src/ledger.ts:14")).toMatchObject({ headline: "2 type errors" });
    expect(summarizeCommandOutput("[2:05:12 PM] Found 0 errors. Watching for file changes.")).toMatchObject({ headline: "No type errors", outcome: "passed" });
  });

  it("reads ESLint's problem line", () => {
    expect(summarizeCommandOutput("✖ 5 problems (3 errors, 2 warnings)")).toMatchObject({ tool: "ESLint", headline: "5 problems", detail: "3 errors · 2 warnings", outcome: "failed" });
    expect(summarizeCommandOutput("✖ 2 problems (0 errors, 2 warnings)")).toMatchObject({ outcome: "passed" });
  });

  it("invents nothing from prose, command names or a mention mid-sentence", () => {
    expect(summarizeCommandOutput("")).toBeNull();
    expect(summarizeCommandOutput("All 36 tests passed, probably.")).toBeNull();
    expect(summarizeCommandOutput("pnpm test --run")).toBeNull();
    expect(summarizeCommandOutput("The log says: Tests  36 passed (36) yesterday")).toBeNull();
    expect(summarizeCommandOutput("npm ERR! Test failed.  See above for more details.")).toBeNull();
  });

  it("looks only at the end, where tools print their summary", () => {
    const early = "      Tests  9 passed (9)";
    expect(summarizeCommandOutput([early, ...Array.from({ length: 500 }, (_, index) => `row ${index}`)].join("\n"))).toBeNull();
  });
});

describe("summary durations", () => {
  it("uses milliseconds, then seconds, then minutes", () => {
    expect(formatSummaryDuration(428)).toBe("428 ms");
    expect(formatSummaryDuration(1234)).toBe("1.2 s");
    expect(formatSummaryDuration(42_000)).toBe("42 s");
    expect(formatSummaryDuration(65_000)).toBe("1m 05s");
    expect(formatSummaryDuration(Number.NaN)).toBe("");
  });
});
