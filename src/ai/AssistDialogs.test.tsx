// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const terminal = vi.hoisted(() => ({
  output: "", cwd: "/project", pty: 7, token: "session-a:7:0", revision: 1,
  assignments: [] as { kind: "workspace"; value: string; level: "protected" | "reviewed" | "trusted" }[],
  /** Terminals that show output Production Guard kept out of the chat. */
  held: new Map<number, string>(),
}));
vi.mock("./terminalContext", () => ({
  getActiveTerminalCwd: () => terminal.cwd,
  getActiveTerminalPtyId: () => terminal.pty,
  readActiveTerminal: () => terminal.output,
  focusActiveTerminal: vi.fn(),
}));
vi.mock("./commandFollowup", () => ({
  heldTerminalOutput: (ptyId: number | null) => (ptyId === null ? null : terminal.held.get(ptyId) ?? null),
  useHeldTerminalOutput: (ptyId: number | null) => (ptyId === null ? null : terminal.held.get(ptyId) ?? null),
}));
/* The real Production Guard review runs on a fixture terminal (leaf 3). */
vi.mock("../terminal/registry", () => ({
  getActiveTerminalLeafId: () => 3,
  getSessionHandle: (leafId: number) => leafId === 3 ? {
    getPtyId: () => terminal.pty,
    getStagingScope: () => ({ token: terminal.token, ptyId: terminal.pty, cwd: terminal.cwd, isRemote: false, host: null }),
  } : null,
  getTerminalContextSnapshot: () => ({ available: false, reason: "fixture" }),
  submitTrackedTerminalCommand: vi.fn(async () => "run-1"),
}));
vi.mock("../terminal/statusBarState", () => ({
  getTerminalStatus: (leafId: number) => leafId === 3 ? { leafId, scopeKey: "session-a:0", scope: "local", host: null, cwd: terminal.cwd, atPrompt: true, promptRevision: terminal.revision } : null,
}));
vi.mock("../guard/assignments", () => ({ getProtectionAssignments: () => terminal.assignments }));
vi.mock("../terminal/stageScreenCommand", () => ({
  captureScreenCommandTarget: () => ({ ptyId: terminal.pty, cwd: terminal.cwd, isRemote: false, host: null, scopeToken: terminal.token }),
  stageScreenCommand: vi.fn(async () => {}),
}));
vi.mock("./client", () => ({ generateOnce: vi.fn() }));
vi.mock("./store", () => ({ loadConfig: () => ({ providerId: "test", model: "model", baseURL: "" }), getKey: () => "" }));
vi.mock("./providers", () => ({ getProvider: () => ({ id: "test", kind: "openai-compatible", label: "Test", defaultModel: "model", keyless: true }) }));
vi.mock("../toast", () => ({ toast: vi.fn() }));

import { generateOnce } from "./client";
import { ExplainDialog, SuggestDialog } from "./AssistDialogs";
import { submitTrackedTerminalCommand } from "../terminal/registry";
import { stageScreenCommand } from "../terminal/stageScreenCommand";
import { focusActiveTerminal } from "./terminalContext";
import { toast } from "../toast";

// Synthetic: matches the bearer-token pattern only.
const SECRET_OUTPUT = "curl: (22) 401\nAuthorization: Bearer fixture-not-a-real-credential";

let root: Root;
let container: HTMLDivElement;

const prompts = () => vi.mocked(generateOnce).mock.calls.map((call) => call[2]);
const button = (label: string) => [...container.querySelectorAll("button")].find((element) => element.textContent === label);

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  terminal.output = ""; terminal.cwd = "/project"; terminal.pty = 7; terminal.token = "session-a:7:0"; terminal.revision = 1; terminal.assignments = []; terminal.held.clear();
  vi.mocked(submitTrackedTerminalCommand).mockClear(); vi.mocked(stageScreenCommand).mockClear(); vi.mocked(focusActiveTerminal).mockClear(); vi.mocked(toast).mockClear();
  vi.mocked(generateOnce).mockReset().mockResolvedValue("git status");
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

async function explain(output: string, sensitive?: boolean) {
  await act(async () => root.render(createElement(ExplainDialog, { command: "", output, exitCode: 22, sensitive, onClose: () => {} })));
}

const closed = vi.fn();
async function suggest(intent: string) {
  closed.mockClear();
  await act(async () => root.render(createElement(SuggestDialog, { onClose: closed })));
  const input = container.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, intent);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Suggest command"]')!.click());
}

it("Explain sends clean output at once", async () => {
  await explain("npm ERR! missing script: build");
  expect(prompts()).toHaveLength(1);
  expect(prompts()[0]).toContain("missing script: build");
});

it("Explain holds output that may contain a secret until the user approves it, whoever opened it", async () => {
  await explain(SECRET_OUTPUT);
  expect(generateOnce).not.toHaveBeenCalled();
  expect(container.textContent).toContain("may contain a token, password, or another secret (bearer token)");
  await act(async () => button("Analyze anyway")!.click());
  expect(prompts()).toHaveLength(1);
  expect(prompts()[0]).toContain("Bearer fixture-not-a-real-credential");
});

it("Explain asks again for new sensitive output, and honours a caller's own flag", async () => {
  await explain(SECRET_OUTPUT);
  await act(async () => button("Analyze anyway")!.click());
  await explain(`${SECRET_OUTPUT}\nretrying`);
  expect(generateOnce).toHaveBeenCalledTimes(1);
  expect(button("Analyze anyway")).toBeDefined();
  await act(async () => root.render(null));
  await explain("nothing secret here", true);
  expect(generateOnce).toHaveBeenCalledTimes(1);
  expect(button("Analyze anyway")).toBeDefined();
});

it("Suggest leaves a sensitive terminal tail out of the request and says so", async () => {
  terminal.output = SECRET_OUTPUT;
  await suggest("retry the request");
  expect(prompts()).toHaveLength(1);
  expect(prompts()[0]).not.toContain("fixture-not-a-real-credential");
  expect(prompts()[0]).toContain("Recent terminal output:\n(left out: it may contain a secret)");
  expect(container.querySelector(".assist-note")!.textContent).toContain("left out of this request because it may contain a secret (bearer token)");
});

it("Suggest sends a clean tail and says nothing", async () => {
  terminal.output = "On branch main\nnothing to commit";
  await suggest("show the last commit");
  expect(prompts()[0]).toContain("Recent terminal output:\nOn branch main");
  expect(container.querySelector(".assist-note")).toBeNull();
});

it("Suggest shows where a harmless command runs and runs it in exactly the reviewed session", async () => {
  await suggest("show the last commit");
  expect(container.querySelector(".guard-run-target")!.textContent).toContain("Trusted development");
  expect(container.querySelector(".guard-run-target")!.textContent).toContain("/project");
  await act(async () => button("Run")!.click());
  expect(submitTrackedTerminalCommand).toHaveBeenCalledWith(3, { ptyId: 7, cwd: "/project", isRemote: false, host: null, scopeToken: "session-a:7:0" }, "git status", expect.any(Function));
  expect(closed).toHaveBeenCalledTimes(1);
});

it("Suggest asks before a destructive command and runs it only after approval", async () => {
  vi.mocked(generateOnce).mockResolvedValue("git reset --hard origin/main");
  await suggest("throw away my changes");
  expect(container.textContent).toContain("Approve this command?");
  expect(button("Run")).toBeUndefined();
  await act(async () => button("Approve and run")!.click());
  expect(submitTrackedTerminalCommand).toHaveBeenCalledWith(3, expect.anything(), "git reset --hard origin/main", expect.any(Function));
});

it("Suggest never runs a stale approval and shows the fresh review", async () => {
  vi.mocked(generateOnce).mockResolvedValue("git reset --hard origin/main");
  await suggest("throw away my changes");
  terminal.revision = 2;
  await act(async () => button("Approve and run")!.click());
  expect(submitTrackedTerminalCommand).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Nothing ran.");
  expect(container.textContent).toContain("new prompt");
  expect(closed).not.toHaveBeenCalled();
  await act(async () => button("Approve and run")!.click());
  expect(submitTrackedTerminalCommand).toHaveBeenCalledTimes(1);
});

it("Suggest offers only Insert at prompt and Copy in a Production protected folder", async () => {
  terminal.assignments = [{ kind: "workspace", value: "/project", level: "protected" }];
  await suggest("show the last commit");
  expect(container.textContent).toContain("Glyph will not run this command");
  expect(button("Run")).toBeUndefined();
  expect(button("Approve and run")).toBeUndefined();
  await act(async () => button("Insert at prompt")!.click());
  expect(stageScreenCommand).toHaveBeenCalledWith(3, expect.objectContaining({ scopeToken: "session-a:7:0" }), "git status");
  expect(submitTrackedTerminalCommand).not.toHaveBeenCalled();
});

it("Suggest inserts only in the reviewed terminal session", async () => {
  await suggest("show the last commit");
  terminal.token = "session-a:7:1";
  await act(async () => button("Insert")!.click());
  expect(stageScreenCommand).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Command was not inserted" }));
});

it("closing Suggest returns the keyboard to where it was opened from", async () => {
  const opener = document.createElement("button");
  opener.textContent = "opener";
  document.body.append(opener);
  opener.focus();
  await suggest("show the last commit");
  expect(document.activeElement).toBe(container.querySelector("input"));
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click());
  expect(closed).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(opener);
  expect(focusActiveTerminal).not.toHaveBeenCalled();
  opener.remove();
});

it("closing Suggest with Escape falls back to the active terminal when the opener is gone", async () => {
  const palette = document.createElement("div");
  palette.className = "launcher-palette";
  const field = document.createElement("input");
  palette.append(field);
  document.body.append(palette);
  field.focus();
  await suggest("show the last commit");
  palette.remove();
  await act(async () => container.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(closed).toHaveBeenCalledTimes(1);
  expect(focusActiveTerminal).toHaveBeenCalledTimes(1);
});

/* Second review M1: output held out of the chat is still on screen in its
   terminal. The provider is mocked; nothing is sent. */
it("Suggest leaves out the tail of a terminal that shows held output, and says why", async () => {
  terminal.output = "customer-row fixture@example.invalid";
  terminal.held.set(7, "it can show customer data such as logs or query results.");
  await suggest("count the rows");
  expect(prompts()).toHaveLength(1);
  expect(prompts()[0]).not.toContain("fixture@example.invalid");
  expect(prompts()[0]).toContain("Recent terminal output:\n(none)");
  expect(container.querySelector(".assist-note")!.textContent).toContain("shows command output Production Guard kept out of the chat");
});

it("Suggest sends the tail of another terminal that holds nothing", async () => {
  terminal.output = "On branch main";
  terminal.held.set(8, "it ran on another machine.");
  await suggest("show the last commit");
  expect(prompts()[0]).toContain("Recent terminal output:\nOn branch main");
});

it("Explain waits for approval when the terminal shows held output", async () => {
  terminal.held.set(7, "it can show customer data such as logs or query results.");
  await explain("ERROR: relation does not exist");
  expect(generateOnce).not.toHaveBeenCalled();
  expect(container.textContent).toContain("This terminal shows command output Production Guard kept out of the chat, because it can show customer data");
  await act(async () => button("Analyze anyway")!.click());
  expect(prompts()).toHaveLength(1);
});
