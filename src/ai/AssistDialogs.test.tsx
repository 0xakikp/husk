// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const terminal = vi.hoisted(() => ({ output: "", cwd: "/project" }));
vi.mock("./terminalContext", () => ({
  getActiveTerminalCwd: () => terminal.cwd,
  readActiveTerminal: () => terminal.output,
  runInActiveTerminal: vi.fn(),
  stageCommandInActiveTerminal: vi.fn(),
}));
vi.mock("./client", () => ({ generateOnce: vi.fn() }));
vi.mock("./store", () => ({ loadConfig: () => ({ providerId: "test", model: "model", baseURL: "" }), getKey: () => "" }));
vi.mock("./providers", () => ({ getProvider: () => ({ id: "test", kind: "openai-compatible", label: "Test", defaultModel: "model", keyless: true }) }));
vi.mock("../toast", () => ({ toast: vi.fn() }));

import { generateOnce } from "./client";
import { ExplainDialog, SuggestDialog } from "./AssistDialogs";

// Synthetic: matches the bearer-token pattern only.
const SECRET_OUTPUT = "curl: (22) 401\nAuthorization: Bearer fixture-not-a-real-credential";

let root: Root;
let container: HTMLDivElement;

const prompts = () => vi.mocked(generateOnce).mock.calls.map((call) => call[2]);
const button = (label: string) => [...container.querySelectorAll("button")].find((element) => element.textContent === label);

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  terminal.output = ""; terminal.cwd = "/project";
  vi.mocked(generateOnce).mockReset().mockResolvedValue("git status");
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

async function explain(output: string, sensitive?: boolean) {
  await act(async () => root.render(createElement(ExplainDialog, { command: "", output, exitCode: 22, sensitive, onClose: () => {} })));
}

async function suggest(intent: string) {
  await act(async () => root.render(createElement(SuggestDialog, { onClose: () => {} })));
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
