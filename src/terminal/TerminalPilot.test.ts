// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const fixtures = vi.hoisted(() => ({
  pty: 1, busy: false, cwd: "/project", remote: { isRemote: false, host: undefined as string | undefined },
  status: undefined as { scope: "local" | "remote" | "unknown"; cwd: string | null } | undefined,
  assignments: [] as { kind: "workspace" | "ssh-host"; value: string; level: "protected" | "reviewed" | "trusted" }[],
  /** What Git reports for the folder now; Git itself never runs. */
  repository: null as unknown,
  completed: null as null | ((run: { terminalPtyId: number; command: string; exitCode: number; output: string; cwd: string }) => void),
}));
vi.mock("../ai/client", () => ({ generateOnce: vi.fn() }));
vi.mock("../ai/terminalContext", () => ({
  getActiveRemoteTerminal: () => fixtures.remote, getActiveTerminalCwd: () => fixtures.cwd,
  subscribeTerminalCommandRuns: (listener: typeof fixtures.completed) => { fixtures.completed = listener; return () => {}; },
  getActiveTerminalPane: () => ({ key: "pane-5", leafId: 5 }),
}));
vi.mock("./statusBarState", () => ({ getTerminalStatus: (leafId: number) => leafId === 5 && fixtures.status ? { ...fixtures.status, scopeKey: "pane-5:0", promptRevision: 1, atPrompt: true } : null }));
vi.mock("./envSignals", () => ({ protectedTargets: () => [], environmentRunReview: () => null }));
/* The real Production Guard review runs on a fixture terminal (leaf 5). */
vi.mock("./registry", () => ({
  getActiveTerminalLeafId: () => 5,
  getSessionHandle: (leafId: number) => leafId === 5 ? {
    getPtyId: () => fixtures.pty,
    getStagingScope: () => ({ token: `pane-5:${fixtures.pty}:0`, ptyId: fixtures.pty, cwd: fixtures.cwd, isRemote: fixtures.remote.isRemote, host: fixtures.remote.host ?? null }),
  } : null,
  getTerminalContextSnapshot: () => ({ available: false, reason: "fixture" }),
}));
vi.mock("../guard/assignments", () => ({ getProtectionAssignments: () => fixtures.assignments }));
vi.mock("../guard/repositoryRead", () => ({ readRepositoryState: vi.fn(async () => fixtures.repository) }));
vi.mock("./stageScreenCommand", () => ({ captureScreenCommandTarget: () => ({ scopeToken: `pane-5:${fixtures.pty}:0` }), stageScreenCommand: vi.fn(async () => {}) }));
import { generateOnce } from "../ai/client";
import { TerminalPilot } from "./TerminalPilot";
import { stageScreenCommand } from "./stageScreenCommand";
import { readRepositoryState } from "../guard/repositoryRead";
import type { RepositoryState } from "../guard/repositoryProvenance";

const repo = (branch: string): RepositoryState => ({ kind: "repository", root: "/project", gitDir: "/project/.git", commonDir: "/project/.git", linked: false, branch, detached: false });

let root: Root;
let container: HTMLDivElement;
const run = vi.fn(() => true);
const props = {
  provider: { id: "local", kind: "openai-compatible" as const, label: "Local", defaultModel: "model", keyless: true },
  model: "model", apiKey: "", baseURL: "http://localhost", cwd: "/project",
  getTargetPtyId: () => fixtures.pty, isTerminalRunning: () => fixtures.busy, runInTargetTerminal: run,
};
const decision = (command: string) => `\`\`\`husk-pilot\n${JSON.stringify({ action: "run", command, reason: "Inspect" })}\n\`\`\``;
function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((done) => { resolve = done; });
  return { promise, resolve };
}
async function render(id = 1, supervisionPaused = false) {
  await act(async () => root.render(createElement(TerminalPilot, { ...props, request: { id, task: "Inspect the project" }, supervisionPaused })));
}
async function click(label: string) {
  const button = [...container.querySelectorAll("button")].find((element) => element.textContent === label);
  expect(button).toBeDefined();
  await act(async () => button!.click());
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  fixtures.pty = 1; fixtures.busy = false; fixtures.cwd = "/project"; fixtures.remote = { isRemote: false, host: undefined }; fixtures.status = undefined; fixtures.assignments = [];
  fixtures.repository = repo("main"); fixtures.completed = null;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });

it("aborts planning on pause and ignores a provider that resolves late", async () => {
  const pending = deferred(); vi.mocked(generateOnce).mockReturnValue(pending.promise);
  await render();
  const signal = vi.mocked(generateOnce).mock.calls[0][3]!;
  await click("pause");
  expect(signal.aborted).toBe(true);
  await act(async () => { pending.resolve(decision("pwd")); await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
});

it("does not execute a queued diagnostic from the previous request after restart", async () => {
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd"));
  await render(); // The safe command is scheduled but has not reached the terminal.
  vi.mocked(generateOnce).mockReturnValueOnce(new Promise(() => {}));
  await render(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
});

it.each(["terminal", "SSH", "busy", "folder"])("refuses a late command when the %s target changes", async (change) => {
  const pending = deferred(); vi.mocked(generateOnce).mockReturnValue(pending.promise);
  await render();
  if (change === "terminal") fixtures.pty = 2;
  if (change === "SSH") fixtures.remote = { isRemote: true, host: "different-host" };
  if (change === "busy") fixtures.busy = true;
  if (change === "folder") fixtures.cwd = "/different-folder";
  await act(async () => { pending.resolve(decision("pwd")); await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("paused");
});

const facts = () => Object.fromEntries([...container.querySelectorAll(".guard-fact")].map((row) => [row.querySelector("dt")!.textContent, row.querySelector(".guard-fact-value, code")!.textContent]));

it("requires explicit approval for destructive arguments", async () => {
  vi.mocked(generateOnce).mockResolvedValue(decision("git branch -D release"));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  await click("Approve and run");
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).toHaveBeenCalledWith("git branch -D release", expect.objectContaining({ command: "git branch -D release" }));
});

it("runs a read-only step on this computer without a card", async () => {
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockReturnValue(new Promise(() => {}));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).toHaveBeenCalledWith("pwd", expect.objectContaining({ decision: { kind: "run" } }));
  expect(container.querySelector(".guard-review")).toBeNull();
});

it("keeps the Pilot's own allowlist: a change the guard would allow still waits for approval", async () => {
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("mkdir build")).mockReturnValue(new Promise(() => {}));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Review required");
  expect(container.textContent).toContain("Ready to run");
});

it("never runs a step in a Production protected folder and offers to stage or copy it", async () => {
  fixtures.assignments = [{ kind: "workspace", value: "/project", level: "protected" }];
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockReturnValue(new Promise(() => {}));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Production protected");
  expect(container.textContent).toContain("Glyph will not run this command");
  expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Approve and run")).toBe(false);
  await click("Insert at prompt");
  expect(stageScreenCommand).toHaveBeenCalledWith(5, expect.anything(), "pwd");
  expect(generateOnce).toHaveBeenCalledTimes(1);
});

it("inserts nothing when the protected step's folder changed after its review (L3)", async () => {
  fixtures.assignments = [{ kind: "workspace", value: "/project", level: "protected" }];
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockReturnValue(new Promise(() => {}));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  vi.mocked(stageScreenCommand).mockClear();
  // Same session (scope token), another folder: the binding is not current.
  fixtures.cwd = "/project/other";
  await click("Insert at prompt");
  expect(stageScreenCommand).not.toHaveBeenCalled();
  expect(container.textContent).toContain("The terminal changed. Nothing was inserted");
  expect(run).not.toHaveBeenCalled();
});

it("a Reviewed execution folder asks even for an allowlisted diagnostic", async () => {
  fixtures.assignments = [{ kind: "workspace", value: "/project", level: "reviewed" }];
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockReturnValue(new Promise(() => {}));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Reviewed execution");
});

it("a stale approval runs nothing and shows what changed", async () => {
  vi.mocked(generateOnce).mockResolvedValue(decision("git branch -D release"));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  fixtures.assignments = [{ kind: "workspace", value: "/project", level: "reviewed" }];
  await click("Approve and run");
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Nothing ran.");
  expect(container.textContent).toContain("protection level changed");
});

it("never runs a step over SSH without approval, even a read-only one, and names the host, folder and provider", async () => {
  fixtures.remote = { isRemote: true, host: "relay-west" };
  fixtures.cwd = "/srv/relay";
  fixtures.status = { scope: "remote", cwd: "/srv/relay" };
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockReturnValue(new Promise(() => {}));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Approval needed: SSH host relay-west has no protection assigned");
  expect(container.textContent).toContain("Every step on relay-west over SSH waits for your approval.");
  expect(facts()).toMatchObject({ "Runs on": "relay-west (SSH)", Folder: "/srv/relay", "Output goes to": "Local · model" });
  await click("Approve and run");
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).toHaveBeenCalledWith("pwd", expect.objectContaining({ command: "pwd" }));
});

it("asks over SSH even when the host is trusted", async () => {
  fixtures.remote = { isRemote: true, host: "relay-west" };
  fixtures.status = { scope: "remote", cwd: "/srv/relay" };
  fixtures.assignments = [{ kind: "ssh-host", value: "relay-west", level: "trusted" }];
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockReturnValue(new Promise(() => {}));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Trusted development");
});

it("never shows the local folder for an SSH host whose shell reported none", async () => {
  // Without shell integration on the server the last folder Glyph saw is the local one.
  fixtures.remote = { isRemote: true, host: "relay-west" };
  fixtures.status = { scope: "remote", cwd: null };
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockReturnValue(new Promise(() => {}));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(facts()).toMatchObject({ "Runs on": "relay-west (SSH)", Folder: "Not reported by the remote shell", "Output goes to": "Local · model" });
  expect(run).not.toHaveBeenCalled();
});

it("names this computer on a local step's card", async () => {
  vi.mocked(generateOnce).mockResolvedValue(decision("git branch -D release"));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(facts()).toMatchObject({ "Runs on": "This computer", Folder: "/project", "Output goes to": "Local · model" });
});

it("does not start a planner while the task is paused", async () => {
  await render(1, true);
  expect(generateOnce).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});

it("aborts an in-flight planner on unmount", async () => {
  const pending = deferred(); vi.mocked(generateOnce).mockReturnValue(pending.promise);
  await render();
  const signal = vi.mocked(generateOnce).mock.calls[0][3]!;
  await act(async () => root.render(null));
  expect(signal.aborted).toBe(true);
  await act(async () => { pending.resolve(decision("pwd")); await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
});

/* Task provenance (Phase 10C): the Pilot's own record of its repository. */
it("a step after the branch changed waits for approval, and later steps continue on that branch", async () => {
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockResolvedValueOnce(decision("ls")).mockReturnValue(new Promise(() => {}));
  // Recorded on main at the start; the branch changes before the first review.
  vi.mocked(readRepositoryState).mockResolvedValueOnce(repo("main"));
  fixtures.repository = repo("feature");
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("The branch changed while the task ran: it was main, and it is now feature.");
  await click("Approve and run");
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).toHaveBeenCalledTimes(1);
  await act(async () => {
    fixtures.completed?.({ terminalPtyId: 1, command: "pwd", exitCode: 0, output: "/project", cwd: "/project" });
    await vi.advanceTimersByTimeAsync(200);
  });
  expect(run).toHaveBeenCalledTimes(2);
  expect(run).toHaveBeenLastCalledWith("ls", expect.objectContaining({ decision: { kind: "run" }, repositoryChange: null }));
});

it("reviews steps against a running task's repository when there is one", async () => {
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockReturnValue(new Promise(() => {}));
  await act(async () => root.render(createElement(TerminalPilot, { ...props, request: { id: 1, task: "Inspect the project" }, expectRepository: repo("release") })));
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(run).not.toHaveBeenCalled();
  expect(container.textContent).toContain("it was release, and it is now main.");
});

it("reads no repository for a Pilot on an SSH host", async () => {
  fixtures.remote = { isRemote: true, host: "ops@build.example.invalid" };
  fixtures.status = { scope: "remote", cwd: "/srv/app" };
  vi.mocked(generateOnce).mockResolvedValueOnce(decision("pwd")).mockReturnValue(new Promise(() => {}));
  await render();
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(readRepositoryState).not.toHaveBeenCalled();
  expect(container.textContent).not.toContain("repository");
});
