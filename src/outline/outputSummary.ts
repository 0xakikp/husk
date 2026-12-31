/* Structured summaries for the Session outline (CORE `.insight`): counts that
   a known tool printed in a command's own output, read from exact summary
   lines. Nothing is inferred from the command's name, exit code or wording
   elsewhere in the output; an unrecognised or incomplete summary gives none,
   and the outline then shows only the line count and duration. */

export type OutputSummary = Readonly<{
  /** The format the lines matched, never a guess about the project. */
  tool: string;
  /** "36 tests passed" or "1 failed · 35 passed". */
  headline: string;
  /** Other counts and times from the same lines: "3 files · 428 ms". */
  detail: string | null;
  outcome: "passed" | "failed";
  /** The exact output lines this summary was read from. */
  evidence: readonly string[];
}>;

/** Summaries sit at the end; earlier lines cannot change them. */
const TAIL_LINES = 400;

type Counts = Record<string, number>;

function counts(text: string, words: string): Counts | null {
  const found: Counts = {};
  const pattern = new RegExp(`(\\d+) (${words})\\b`, "g");
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const key = match[2]!.replace(/s$/, "");
    found[key] = (found[key] ?? 0) + Number(match[1]);
  }
  return Object.keys(found).length ? found : null;
}

const plural = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;

export function formatSummaryDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  return `${Math.floor(seconds / 60)}m ${String(Math.round(seconds % 60)).padStart(2, "0")}s`;
}

function toMs(value: string, unit: string): number {
  const amount = Number(value);
  return unit === "s" ? amount * 1000 : unit === "m" ? amount * 60_000 : amount;
}

/** "1 failed · 35 passed", or "36 tests passed" when nothing failed. */
function testHeadline(passed: number, failed: number, noun = "test"): string {
  if (failed > 0) return `${failed.toLocaleString()} failed · ${passed.toLocaleString()} passed`;
  return `${plural(passed, noun)} passed`;
}

function summary(tool: string, headline: string, detail: (string | null | false | undefined)[], failed: boolean, evidence: string[]): OutputSummary {
  const parts = detail.filter((part): part is string => Boolean(part));
  return Object.freeze({ tool, headline, detail: parts.length ? parts.join(" · ") : null,
    outcome: failed ? "failed" : "passed", evidence: Object.freeze(evidence) });
}

function lastIndex(lines: readonly string[], pattern: RegExp): number {
  for (let index = lines.length - 1; index >= 0; index--) if (pattern.test(lines[index]!)) return index;
  return -1;
}

/* Vitest: " Test Files  1 failed | 2 passed (3)", "      Tests  1 failed | 35 passed (36)",
   "   Duration  428ms (transform 51ms, …)". The parts must add up to the total. */
function vitest(lines: readonly string[]): OutputSummary | null {
  const testsAt = lastIndex(lines, /^\s*Tests\s{2,}.+\(\d+\)\s*$/);
  if (testsAt < 0) return null;
  const tests = /^\s*Tests\s{2,}(.+?)\s+\((\d+)\)\s*$/.exec(lines[testsAt]!)!;
  const parts = counts(tests[1]!, "failed|passed|skipped|todo");
  if (!parts || Object.values(parts).reduce((sum, value) => sum + value, 0) !== Number(tests[2])) return null;
  const evidence = [lines[testsAt]!.trim()];
  let files: string | null = null;
  const fileLine = lines.slice(Math.max(0, testsAt - 3), testsAt).find((line) => /^\s*Test Files\s{2,}.+\(\d+\)\s*$/.test(line));
  if (fileLine) { files = plural(Number(/\((\d+)\)\s*$/.exec(fileLine)![1]), "file"); evidence.unshift(fileLine.trim()); }
  let duration: string | null = null;
  const durationLine = lines.slice(testsAt + 1, testsAt + 4).find((line) => /^\s*Duration\s{2,}\d/.test(line));
  const time = durationLine ? /^\s*Duration\s{2,}(\d+(?:\.\d+)?)(ms|s)\b/.exec(durationLine) : null;
  if (durationLine && time) { duration = formatSummaryDuration(toMs(time[1]!, time[2]!)); evidence.push(durationLine.trim()); }
  return summary("Vitest", testHeadline(parts.passed ?? 0, parts.failed ?? 0), [files, parts.skipped ? `${parts.skipped} skipped` : null, duration], (parts.failed ?? 0) > 0, evidence);
}

/* Jest: "Test Suites: 1 failed, 2 passed, 3 total", "Tests:       1 failed, 35 passed, 36 total",
   "Time:        1.234 s". */
function jest(lines: readonly string[]): OutputSummary | null {
  const testsAt = lastIndex(lines, /^Tests:\s+.+,\s+\d+ total\s*$/);
  if (testsAt < 0) return null;
  const tests = /^Tests:\s+(.+?),\s+(\d+) total\s*$/.exec(lines[testsAt]!)!;
  const parts = counts(tests[1]!, "failed|passed|skipped|todo|pending");
  if (!parts || Object.values(parts).reduce((sum, value) => sum + value, 0) !== Number(tests[2])) return null;
  const evidence = [lines[testsAt]!.trim()];
  const suiteLine = lines.slice(Math.max(0, testsAt - 2), testsAt).find((line) => /^Test Suites:\s+.+,\s+\d+ total\s*$/.test(line));
  const suites = suiteLine ? plural(Number(/(\d+) total\s*$/.exec(suiteLine)![1]), "suite") : null;
  if (suiteLine) evidence.unshift(suiteLine.trim());
  const timeLine = lines.slice(testsAt + 1, testsAt + 4).find((line) => /^Time:\s+\d/.test(line));
  const time = timeLine ? /^Time:\s+(\d+(?:\.\d+)?)\s*(ms|s)\b/.exec(timeLine) : null;
  if (timeLine && time) evidence.push(timeLine.trim());
  return summary("Jest", testHeadline(parts.passed ?? 0, parts.failed ?? 0), [suites, parts.skipped ? `${parts.skipped} skipped` : null, time ? formatSummaryDuration(toMs(time[1]!, time[2]!)) : null], (parts.failed ?? 0) > 0, evidence);
}

/* Node's test runner, TAP ("# pass 3") or spec ("ℹ pass 3") reporter: the
   closing block of tests, pass, fail, … and duration_ms. */
function nodeTest(lines: readonly string[]): OutputSummary | null {
  const pattern = /^(#|ℹ) (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) (\d+(?:\.\d+)?)\s*$/;
  const end = lastIndex(lines, pattern);
  if (end < 0) return null;
  const marker = pattern.exec(lines[end]!)![1];
  const block: Record<string, number> = {};
  const evidence: string[] = [];
  for (let index = end; index >= 0 && index > end - 10; index--) {
    const match = pattern.exec(lines[index]!);
    if (!match || match[1] !== marker) break;
    if (!(match[2]! in block)) { block[match[2]!] = Number(match[3]); evidence.unshift(lines[index]!.trim()); }
  }
  if (block.tests === undefined || block.pass === undefined || block.fail === undefined) return null;
  const accounted = block.pass + block.fail + (block.cancelled ?? 0) + (block.skipped ?? 0) + (block.todo ?? 0);
  if (accounted !== block.tests) return null;
  return summary("Node test runner", testHeadline(block.pass, block.fail + (block.cancelled ?? 0)),
    [block.skipped ? `${block.skipped} skipped` : null, block.duration_ms !== undefined ? formatSummaryDuration(block.duration_ms) : null],
    block.fail + (block.cancelled ?? 0) > 0, evidence);
}

/* pytest: "===== 3 passed, 1 failed, 2 warnings in 0.12s =====". */
function pytest(lines: readonly string[]): OutputSummary | null {
  const at = lastIndex(lines, /^=+ .+ in \d+(?:\.\d+)?s(?: \([^)]*\))? =+\s*$/);
  if (at < 0) return null;
  const match = /^=+ (.+) in (\d+(?:\.\d+)?)s(?: \([^)]*\))? =+\s*$/.exec(lines[at]!)!;
  const parts = counts(match[1]!, "passed|failed|errors|error|skipped|xfailed|xpassed|deselected");
  if (!parts || (parts.passed === undefined && parts.failed === undefined && parts.error === undefined)) return null;
  const failed = (parts.failed ?? 0) + (parts.error ?? 0);
  const headline = parts.error && !parts.failed
    ? `${plural(parts.error, "error")} · ${(parts.passed ?? 0).toLocaleString()} passed`
    : testHeadline(parts.passed ?? 0, parts.failed ?? 0);
  return summary("pytest", headline, [parts.error && parts.failed ? plural(parts.error, "error") : null, parts.skipped ? `${parts.skipped} skipped` : null, formatSummaryDuration(Number(match[2]) * 1000)], failed > 0, [lines[at]!.trim()]);
}

/* Cargo: one "test result:" line per test binary; their counts add up. */
function cargo(lines: readonly string[]): OutputSummary | null {
  const pattern = /^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out(?:; finished in (\d+(?:\.\d+)?)s)?\s*$/;
  let passed = 0, failed = 0, ignored = 0, seconds = 0, binaries = 0;
  const evidence: string[] = [];
  for (const line of lines) {
    const match = pattern.exec(line);
    if (!match) continue;
    binaries++;
    passed += Number(match[2]); failed += Number(match[3]); ignored += Number(match[4]);
    seconds += Number(match[7] ?? 0);
    evidence.push(line.trim());
  }
  if (!binaries) return null;
  return summary("Cargo", testHeadline(passed, failed), [binaries > 1 ? `${binaries} test binaries` : null, ignored ? `${ignored} ignored` : null, formatSummaryDuration(seconds * 1000)], failed > 0, evidence.slice(-4));
}

/* go test: "ok  \tpkg\t0.012s" or "(cached)", and "FAIL\tpkg\t0.010s", one per package. */
function goTest(lines: readonly string[]): OutputSummary | null {
  let passed = 0, failed = 0;
  const evidence: string[] = [];
  for (const line of lines) {
    if (/^ok\s+\S+\s+(?:\d+(?:\.\d+)?s|\(cached\))/.test(line)) { passed++; evidence.push(line.trim()); }
    else if (/^FAIL\s+\S+\s+(?:\d+(?:\.\d+)?s|\[build failed\]|\[setup failed\])\s*$/.test(line)) { failed++; evidence.push(line.trim()); }
  }
  if (!passed && !failed) return null;
  const headline = failed ? `${plural(failed, "package")} failed · ${passed.toLocaleString()} passed` : `${plural(passed, "package")} passed`;
  return summary("go test", headline, [], failed > 0, evidence.slice(-4));
}

/* Mocha: "  36 passing (428ms)", "  2 pending", "  1 failing". */
function mocha(lines: readonly string[]): OutputSummary | null {
  const at = lastIndex(lines, /^\s*\d+ passing \(\d+(?:\.\d+)?(?:ms|s|m)\)\s*$/);
  if (at < 0) return null;
  const passing = /^\s*(\d+) passing \((\d+(?:\.\d+)?)(ms|s|m)\)\s*$/.exec(lines[at]!)!;
  const evidence = [lines[at]!.trim()];
  let failing = 0, pending = 0;
  for (const line of lines.slice(at + 1, at + 4)) {
    const fail = /^\s*(\d+) failing\s*$/.exec(line);
    const wait = /^\s*(\d+) pending\s*$/.exec(line);
    if (fail) { failing = Number(fail[1]); evidence.push(line.trim()); }
    if (wait) { pending = Number(wait[1]); evidence.push(line.trim()); }
  }
  return summary("Mocha", testHeadline(Number(passing[1]), failing), [pending ? `${pending} pending` : null, formatSummaryDuration(toMs(passing[2]!, passing[3]!))], failing > 0, evidence);
}

/* TypeScript: "Found 3 errors in 2 files.", "Found 1 error in src/a.ts:3",
   "Found 2 errors in the same file, starting at: …", "Found 3 errors.", and in
   watch mode "[14:05:12] Found 0 errors. Watching for file changes." */
function typescript(lines: readonly string[]): OutputSummary | null {
  const at = lastIndex(lines, /^(?:\[[^\]]+\] )?Found \d+ errors?(?:\.| in )/);
  if (at < 0) return null;
  const line = lines[at]!;
  const match = /^(?:\[[^\]]+\] )?Found (\d+) errors?(?:\. Watching for file changes\.|\.| in (\d+) files\.| in the same file, starting at: \S.*| in \S+:\d+)\s*$/.exec(line);
  if (!match) return null;
  const errors = Number(match[1]);
  return summary("TypeScript", errors ? plural(errors, "type error") : "No type errors", [match[2] ? plural(Number(match[2]), "file") : null], errors > 0, [line.trim()]);
}

/* ESLint (stylish): "✖ 5 problems (3 errors, 2 warnings)". */
function eslint(lines: readonly string[]): OutputSummary | null {
  const at = lastIndex(lines, /^✖ \d+ problems? \(\d+ errors?, \d+ warnings?\)\s*$/);
  if (at < 0) return null;
  const match = /^✖ (\d+) problems? \((\d+) errors?, (\d+) warnings?\)\s*$/.exec(lines[at]!)!;
  const errors = Number(match[2]);
  return summary("ESLint", plural(Number(match[1]), "problem"), [plural(errors, "error"), plural(Number(match[3]), "warning")], errors > 0, [lines[at]!.trim()]);
}

const RECOGNISERS = [vitest, jest, nodeTest, pytest, cargo, goTest, mocha, typescript, eslint];

/** The summary a known tool printed at the end of this output, or null. */
export function summarizeCommandOutput(output: string): OutputSummary | null {
  if (!output) return null;
  const lines = output.split(/\r?\n/).slice(-TAIL_LINES).map((line) => line.replace(/\s+$/, ""));
  for (const recognise of RECOGNISERS) {
    const found = recognise(lines);
    if (found) return found;
  }
  return null;
}
