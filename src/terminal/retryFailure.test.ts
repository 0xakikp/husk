import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FailureTerminalScope } from "./failureStore";
import type { PromptReadiness } from "./promptDraft";
import { Terminal } from "@xterm/xterm";
import { TerminalPromptTracker } from "./promptTracker";
import { inspectPromptReadiness, readEditablePrompt } from "./promptDraft";

/* Retry goes through the real Production Guard review (Phase 10C) on a
 * fixture terminal: leaf 10, PTY 11, folder /project. Nothing runs; every
 * write is the mocked pty_write, and every host is example.invalid. */

type Assignment = { kind: "workspace" | "ssh-host"; value: string; level: "protected" | "reviewed" | "trusted" };
const fixtures = vi.hoisted(() => ({
  leafId: 10 as number | null,
  scope: { token: "session-1", ptyId: 11, cwd: "/project", isRemote: false, host: null } as FailureTerminalScope | null,
  target: { ptyId: 11, cwd: "/project", isRemote: false, host: null as string | null },
  ptyId: 11 as number | null,
  present: true,
  prompt: { ready: true } as PromptReadiness,
  readPrompt: null as (() => PromptReadiness) | null,
  revision: 1,
  assignments: [] as Assignment[],
  focus: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
// The fixture folder is not in a repository; Git itself is never run.
vi.mock("../guard/repositoryRead", () => ({ readRepositoryState: async () => ({ kind: "none" }) }));
vi.mock("../ai/terminalTarget", () => ({
  captureTerminalTarget: () => ({ ...fixtures.target }),
  isCurrentTerminalTarget: (target: typeof fixtures.target) => target.ptyId != null && target.ptyId === fixtures.target.ptyId
    && target.cwd === fixtures.target.cwd && target.isRemote === fixtures.target.isRemote && target.host === fixtures.target.host,
}));
vi.mock("../ai/screenAssist", () => ({ parseScreenObject: JSON.parse }));
vi.mock("./registry", () => ({
  getActiveTerminalLeafId: () => fixtures.leafId,
  getSessionHandle: (leafId: number) => fixtures.present && leafId === 10 ? {
    getPtyId: () => fixtures.ptyId,
    getStagingScope: () => fixtures.scope ? { ...fixtures.scope } : null,
    getPromptReadiness: () => fixtures.readPrompt?.() ?? fixtures.prompt,
    focus: fixtures.focus,
  } : null,
  getTerminalContextSnapshot: () => ({ available: false, reason: "fixture" }),
}));
vi.mock("./statusBarState", () => ({
  getTerminalStatus: (leafId: number) => leafId === 10 && fixtures.scope ? {
    leafId, scopeKey: `session-1:${fixtures.scope.isRemote ? 1 : 0}`, scope: fixtures.scope.isRemote ? "remote" : "local",
    host: fixtures.scope.host, cwd: fixtures.scope.cwd, atPrompt: true, promptRevision: fixtures.revision,
  } : null,
}));
vi.mock("../guard/assignments", () => ({ getProtectionAssignments: () => fixtures.assignments }));
vi.mock("../fs", () => ({ homeDir: vi.fn(async () => "/home/fixture") }));
vi.mock("../guard/executionReview", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../guard/executionReview")>();
  return { ...actual, prepareExecutionReview: vi.fn(actual.prepareExecutionReview) };
});
import { invoke } from "@tauri-apps/api/core";
import { prepareExecutionReview } from "../guard/executionReview";
import { clearFailure, getFailure, recordFailure } from "./failureStore";
import { retryFailure } from "./retryFailure";

const actualReview = (await vi.importActual<typeof import("../guard/executionReview")>("../guard/executionReview")).prepareExecutionReview;

function fail(command = "pnpm test", terminalScope = fixtures.scope) {
  recordFailure(10, { command, output: "test failed", exitCode: 1, cwd: terminalScope?.cwd ?? "/project", terminalScope });
  return getFailure(10)!.record;
}

function remote(host: string | null = "build.example.invalid") {
  Object.assign(fixtures.scope!, { isRemote: true, host });
  Object.assign(fixtures.target, { isRemote: true, host });
}

beforeEach(() => {
  Object.assign(fixtures, {
    leafId: 10, ptyId: 11, present: true, prompt: { ready: true }, readPrompt: null, revision: 1, assignments: [],
    scope: { token: "session-1", ptyId: 11, cwd: "/project", isRemote: false, host: null },
    target: { ptyId: 11, cwd: "/project", isRemote: false, host: null },
  });
  fixtures.focus.mockClear();
  // Mocked native calls: a write acknowledges, and guard_canonical_paths
  // (asked while a folder is assigned above Trusted development) gives each
  // path as its own canonical form.
  vi.mocked(invoke).mockReset().mockImplementation(async (command: string, args?: unknown) =>
    command === "guard_canonical_paths" ? (args as { paths: string[] }).paths : undefined);
  vi.mocked(prepareExecutionReview).mockClear();
});

/** The terminal writes, without the Guard's path resolution. */
const writes = () => vi.mocked(invoke).mock.calls.filter(([command]) => command !== "guard_canonical_paths");
afterEach(() => clearFailure(10));

it("submits exactly the failed command plus one Enter to its own PTY, only after an explicit call", async () => {
  const record = fail(" pnpm test");
  expect(invoke).not.toHaveBeenCalled();
  expect(await retryFailure(10, record)).toBe("ran");
  expect(invoke).toHaveBeenCalledExactlyOnceWith("pty_write", { id: 11, data: " pnpm test\r" });
  expect(getFailure(10)).toBeNull();
  expect(fixtures.focus).toHaveBeenCalledOnce();
});

it("asks the Guard about the failed pane's own terminal before anything is written", async () => {
  await retryFailure(10, fail());
  expect(prepareExecutionReview).toHaveBeenCalledExactlyOnceWith("pnpm test", { path: "retry", leafId: 10 });
});

/* Production Guard (Phase 10C, L5): only Trusted development with a run
   decision runs a retry by itself. Anything else waits at the prompt. */
it.each([
  ["destructive", "rm -rf build", []],
  ["unknown", "./deploy.sh", []],
  ["dangerous", "sudo ls", []],
  ["Reviewed execution, even read-only", "ls", [{ kind: "workspace", value: "/project", level: "reviewed" }]],
  ["Production protected", "pnpm test", [{ kind: "workspace", value: "/project", level: "protected" }]],
] as [string, string, Assignment[]][])("puts a %s retry at the prompt without Enter for the person to run", async (_name, command, assignments) => {
  fixtures.assignments = assignments;
  const record = fail(command);
  expect(await retryFailure(10, record)).toBe("staged");
  expect(writes()).toEqual([["pty_write", { id: 11, data: command }]]);
  expect(getFailure(10)).toBeNull();
  expect(fixtures.focus).toHaveBeenCalledOnce();
});

it("stages a retry in an SSH terminal even when its host is assigned Trusted development", async () => {
  remote();
  fixtures.assignments = [{ kind: "ssh-host", value: "build.example.invalid", level: "trusted" }];
  const record = fail("ls");
  expect(await retryFailure(10, record)).toBe("staged");
  expect(invoke).toHaveBeenCalledExactlyOnceWith("pty_write", { id: 11, data: "ls" });
});

it("keeps leading spaces when it stages, as when it runs", async () => {
  expect(await retryFailure(10, fail(" rm -rf build"))).toBe("staged");
  expect(invoke).toHaveBeenCalledExactlyOnceWith("pty_write", { id: 11, data: " rm -rf build" });
});

it("refuses with a plain sentence when the Guard does not allow staging, and keeps the failure", async () => {
  vi.mocked(prepareExecutionReview).mockImplementationOnce(async (command, options) => ({
    ...await actualReview(command, options), decision: { kind: "blocked", reason: "Fixture block.", canStage: false },
  }));
  const record = fail();
  await expect(retryFailure(10, record)).rejects.toThrow("Production Guard does not allow this command to be put at the prompt here.");
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
});

it.each(["ls\u200b -la", "ls \u202erm", "echo \u2066x\u2069", "\ufeffls", "ls \u0085"])("refuses hidden or direction-changing characters %#", async (command) => {
  const record = fail(command);
  await expect(retryFailure(10, record)).rejects.toThrow("This command contains hidden characters. Copy and review it at the prompt instead.");
  expect(invoke).not.toHaveBeenCalled();
  expect(prepareExecutionReview).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
});

it("writes nothing when another terminal is selected while the review runs", async () => {
  vi.mocked(prepareExecutionReview).mockImplementationOnce(async (command, options) => {
    const review = await actualReview(command, options);
    fixtures.leafId = 20;
    return review;
  });
  const record = fail();
  await expect(retryFailure(10, record)).rejects.toThrow("Select the terminal");
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
});

it.each(["ran", "staged"])("writes nothing when a new prompt appears while the review runs (%s)", async (path) => {
  vi.mocked(prepareExecutionReview).mockImplementationOnce(async (command, options) => {
    const review = await actualReview(command, options);
    fixtures.revision++;
    return review;
  });
  const record = fail(path === "ran" ? "pnpm test" : "rm -rf build");
  await expect(retryFailure(10, record)).rejects.toThrow("The terminal changed while Glyph reviewed this command.");
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
});

it.each([
  ["ran", "another terminal", { leafId: 12 }],
  ["ran", "another shell session", { ptyId: 12 }],
  ["ran", "another session scope", { scopeToken: "another-session" }],
  ["staged", "another terminal", { leafId: 12 }],
  ["staged", "another shell session", { ptyId: 12 }],
  ["staged", "another session scope", { scopeToken: "another-session" }],
] as const)("writes nothing (%s) when the Guard reviewed %s than the failed one", async (path, _name, change) => {
  vi.mocked(prepareExecutionReview).mockImplementationOnce(async (command, options) => {
    const review = await actualReview(command, options);
    return { ...review, binding: { ...review.binding, ...change } };
  });
  const record = fail(path === "ran" ? "pnpm test" : "rm -rf build");
  await expect(retryFailure(10, record)).rejects.toThrow("The terminal changed while Glyph reviewed this command.");
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
});

it("submits with Enter only at Trusted development, even if a review elsewhere said run", async () => {
  vi.mocked(prepareExecutionReview).mockImplementationOnce(async (command, options) => {
    const review = await actualReview(command, options);
    return { ...review, decision: { kind: "run" }, protection: { ...review.protection, level: "reviewed" } };
  });
  expect(await retryFailure(10, fail("ls"))).toBe("staged");
  expect(invoke).toHaveBeenCalledExactlyOnceWith("pty_write", { id: 11, data: "ls" });
});

it.each([
  "The terminal already has visible input. Clear or submit it first.",
  "Husk cannot verify an empty shell prompt. Return to a fresh prompt.",
  "The terminal is busy or its shell prompt is not ready.",
])("preserves the failure and reports the exact readiness reason: %s", async (reason) => {
  const record = fail();
  fixtures.prompt = { ready: false, reason };
  await expect(retryFailure(10, record)).rejects.toThrow(reason);
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
  expect(fixtures.focus).not.toHaveBeenCalled();
});

it.each([null, 20])("does not redirect a retry when active leaf is %s", async (leafId) => {
  const record = fail(); fixtures.leafId = leafId;
  await expect(retryFailure(10, record)).rejects.toThrow("Select the terminal");
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
});

it.each([
  { cwd: "/another-project" },
  { token: "reconnected-with-same-pty" },
  { ptyId: 22 },
  { isRemote: true, host: "prod" },
])("rejects changed failure provenance %j", async (change) => {
  const record = fail();
  Object.assign(fixtures.scope!, change);
  Object.assign(fixtures.target, change);
  fixtures.ptyId = fixtures.scope!.ptyId;
  await expect(retryFailure(10, record)).rejects.toThrow("changed since this command failed");
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
});

it("rejects an SSH disconnect even when the local shell reuses the PTY and cwd", async () => {
  remote("prod");
  const record = fail();
  Object.assign(fixtures.scope!, { isRemote: false, host: null });
  Object.assign(fixtures.target, { isRemote: false, host: null });
  await expect(retryFailure(10, record)).rejects.toThrow("SSH connection changed");
  expect(invoke).not.toHaveBeenCalled();
});

it("refuses an unverified failure-time scope even after current scope becomes known", async () => {
  const record = fail("pnpm test", null);
  await expect(retryFailure(10, record)).rejects.toThrow("scope could not be verified");
  expect(invoke).not.toHaveBeenCalled();
});

it.each(["scope", "handle", "global target"])("fails closed when current %s is unavailable or mismatched", async (missing) => {
  const record = fail();
  if (missing === "scope") fixtures.scope = null;
  else if (missing === "handle") fixtures.present = false;
  else fixtures.target.ptyId = 22;
  await expect(retryFailure(10, record)).rejects.toThrow("scope could not be verified");
  expect(invoke).not.toHaveBeenCalled();
});

it("rejects unknown SSH host identity", async () => {
  fixtures.scope!.isRemote = true; fixtures.target.isRemote = true;
  const record = fail();
  await expect(retryFailure(10, record)).rejects.toThrow("SSH host is unknown");
  expect(invoke).not.toHaveBeenCalled();
});

it("rejects a stale record even if the replacement has the same command and timestamp", async () => {
  const record = fail(); const replacement = fail(); replacement.at = record.at;
  await expect(retryFailure(10, record)).rejects.toThrow("no longer current");
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(replacement);
});

it.each(["echo one\necho two", "ls\r", "\x1b[200~ls", "", "ls\t-la"])("never submits unsafe command text %#", async (command) => {
  const record = fail(command);
  await expect(retryFailure(10, record)).rejects.toThrow("one line");
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
});

it("preserves a complete long command rather than truncating or rewriting the retry", async () => {
  const command = `pnpm test ${"package ".repeat(400)}`;
  expect(await retryFailure(10, fail(command))).toBe("ran");
  expect(invoke).toHaveBeenCalledExactlyOnceWith("pty_write", { id: 11, data: `${command}\r` });
});

it("refuses to stage a command longer than the prompt takes, and keeps the failure", async () => {
  const record = fail(`rm -rf ${"build ".repeat(400)}`);
  await expect(retryFailure(10, record)).rejects.toThrow("too long to put at the prompt");
  expect(invoke).not.toHaveBeenCalled();
  expect(getFailure(10)?.record).toBe(record);
});

it("retries an empty prompt after actual xterm reflow but still refuses a real draft at Home", async () => {
  const term = new Terminal({ cols: 60, rows: 5, scrollback: 100, allowProposedApi: true });
  const tracker = new TerminalPromptTracker(term);
  const write = (data: string) => new Promise<void>((resolve) => term.write(data, resolve));
  term.parser.registerOscHandler(133, (data) => { if (data === "B") tracker.capture(); return true; });
  fixtures.readPrompt = () => inspectPromptReadiness(term.buffer.active, tracker.position());
  try {
    await write("x".repeat(59) + "\r\n❯ \x1b]133;B\x07");
    const stalePosition = tracker.position();
    const record = fail();
    tracker.resize(20, () => term.resize(20, 5));
    // This old row was the false draft that previously blocked Retry.
    expect(readEditablePrompt(term.buffer.active, stalePosition)).not.toBe("");
    await retryFailure(10, record);
    expect(invoke).toHaveBeenCalledExactlyOnceWith("pty_write", { id: 11, data: "pnpm test\r" });
    expect(getFailure(10)).toBeNull();

    const nextFailure = fail();
    await write("real draft\x1b[10D");
    const prompt = fixtures.readPrompt();
    expect(prompt.ready).toBe(false);
    await expect(retryFailure(10, nextFailure)).rejects.toThrow("already has input");
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(getFailure(10)?.record).toBe(nextFailure);
  } finally {
    tracker.clear(); term.dispose();
  }
});

it("awaits write acknowledgement, leaves the failure available on rejection, and releases the click lock", async () => {
  const record = fail();
  let rejectWrite!: (reason: Error) => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectWrite = reject; }));
  const retry = retryFailure(10, record);
  const rejection = expect(retry).rejects.toThrow("PTY closed");
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  expect(getFailure(10)?.record).toBe(record);
  rejectWrite(new Error("PTY closed")); await rejection;
  expect(getFailure(10)?.record).toBe(record);
  expect(fixtures.focus).not.toHaveBeenCalled();
  await retryFailure(10, record);
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("coalesces duplicate clicks, during the review and the native write, into one write", async () => {
  const record = fail();
  let resolveWrite!: (value: unknown) => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise((resolve) => { resolveWrite = resolve; }));
  const retry = retryFailure(10, record);
  expect(await retryFailure(10, record)).toBe(false);
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  expect(await retryFailure(10, record)).toBe(false);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(prepareExecutionReview).toHaveBeenCalledTimes(1);
  expect(getFailure(10)?.record).toBe(record);
  resolveWrite(undefined); await retry;
  expect(getFailure(10)).toBeNull();
  await expect(retryFailure(10, record)).rejects.toThrow("no longer current");
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("never clears a newer failure that arrives before write acknowledgement", async () => {
  const record = fail();
  let resolveWrite!: (value: unknown) => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise((resolve) => { resolveWrite = resolve; }));
  const retry = retryFailure(10, record);
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
  const replacement = fail(); replacement.at = record.at;
  resolveWrite(undefined); await retry;
  expect(getFailure(10)?.record).toBe(replacement);
});

it.each(["leaf", "connection"])("does not steal focus if the %s changes while submission is acknowledged", async (changed) => {
  const record = fail();
  vi.mocked(invoke).mockImplementationOnce(async () => {
    if (changed === "leaf") fixtures.leafId = 20;
    else fixtures.scope!.token = "replacement-shell";
  });
  await retryFailure(10, record);
  expect(invoke).toHaveBeenCalledExactlyOnceWith("pty_write", { id: 11, data: "pnpm test\r" });
  expect(fixtures.focus).not.toHaveBeenCalled();
});
