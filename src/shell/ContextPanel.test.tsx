// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const lens = vi.hoisted(() => ({ root: "/w/relay", load: vi.fn(), peek: vi.fn(() => null as unknown), listeners: new Set<() => void>() }));
vi.mock("../ai/projectLens", () => ({
  loadProjectLensSnapshot: lens.load,
  peekProjectLensSnapshot: lens.peek,
  subscribeProjectLens: (fn: () => void) => { lens.listeners.add(fn); return () => lens.listeners.delete(fn); },
}));
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => lens.root }));
vi.mock("../ai/store", () => ({ useConfig: () => ({ providerId: "openai", model: "gpt-4.1", baseURL: "" }), providerBaseURL: () => "" }));

let root: Root; let host: HTMLDivElement;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); lens.root = "/w/relay"; lens.load.mockReset(); lens.peek.mockReset().mockReturnValue(null); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

async function mount() {
  const terminal = await import("../ai/terminalContext");
  terminal.setActiveTerminalCwd("/w/relay");
  terminal.setActiveTerminalExit(1);
  terminal.setActiveTerminalPane({ key: "pane-key-1", leafId: 7 });
  const sessions = await import("../ai/sessionStore");
  sessions.createSession({ name: "Pane chat", scope: { kind: "pane", paneKey: "pane-key-1", label: "Pane · relay" } });
  const other = sessions.createSession({ name: "Other pane chat", scope: { kind: "pane", paneKey: "pane-key-2", label: "Pane · api" } });
  sessions.setActiveSessionId(other.id);
  const { ContextPanel } = await import("./ContextPanel");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ContextPanel />));
}

it("keeps a named region beneath the dock's single Context heading", async () => {
  await mount();
  const section = host.querySelector('section[aria-label="Context"]')!;
  expect(section).not.toBeNull();
  expect(section.querySelector(".panel-header")).toBeNull();
});

it("shows the focused pane, its own conversations and the active conversation from local state", async () => {
  await mount();
  const text = host.textContent!;
  expect(text).toContain("relay");
  expect(text).toContain("Last command exited with 1");
  const paneList = host.querySelector('[aria-label="Conversations for this pane"]')!;
  expect(paneList.textContent).toContain("Pane chat");
  expect(paneList.textContent).not.toContain("Other pane chat");
  expect(text).toContain("Other pane chat");
  expect(text).toContain("Pane · api · OpenAI (GPT) · gpt-4.1 (default)");
});

it("never inspects the project by itself; inspecting is an explicit action", async () => {
  const snapshot = { root: "/w/relay", name: "relay", generatedAt: Date.now(), stack: ["TypeScript"], scripts: [{ name: "test", command: "vitest" }], topLevel: [], git: { isRepository: true, branch: "main", changedFiles: 2 }, sources: [], context: "" };
  lens.load.mockImplementationOnce(async () => {
    lens.peek.mockReturnValue(snapshot);
    lens.listeners.forEach((notify) => notify());
    return snapshot;
  });
  await mount();
  expect(lens.load).not.toHaveBeenCalled();
  expect(host.textContent).toContain("has not been inspected");
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Inspect project")!.click());
  expect(lens.load).toHaveBeenCalledWith("/w/relay", true);
  expect(host.textContent).toContain("main · 2 changes");
  expect(host.textContent).toContain("Inspected locally at");
  expect(host.querySelector(".context-panel-muted time")?.parentElement?.title).toContain("without contacting an AI provider");
});

it("shows a snapshot another surface reads later, with its own time, without inspecting", async () => {
  await mount();
  expect(host.textContent).toContain("has not been inspected");
  lens.peek.mockReturnValue({ root: "/w/relay", name: "relay", generatedAt: Date.now(), stack: [], scripts: [], topLevel: [], git: { isRepository: true, branch: "dev", changedFiles: 0 }, sources: [], context: "" });
  await act(async () => lens.listeners.forEach((fn) => fn()));
  expect(host.textContent).toContain("dev · No changes");
  expect(lens.load).not.toHaveBeenCalled();
});

it("keeps a late inspection result or error scoped to the folder it came from", async () => {
  let fail!: (error: Error) => void;
  lens.load.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
  await mount();
  await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Inspect project")!.click());
  lens.root = "/w/other";
  const { ContextPanel } = await import("./ContextPanel");
  await act(async () => root.render(<ContextPanel />));
  await act(async () => fail(new Error("Original folder could not be read")));
  const project = host.querySelector('[aria-label="Project"]')!;
  expect(project.textContent).toContain("other has not been inspected");
  expect(project.querySelector('[role="alert"]')).toBeNull();
  expect(project.querySelector("button")?.disabled).toBe(false);
});

it("describes the conversation Ask Glyph shows, not only the global selection", async () => {
  await mount();
  const sessions = await import("../ai/sessionStore");
  const bubble = await import("../ai/bubbleStore");
  const docked = sessions.createSession({ name: "Docked tab chat", tabId: 42 });
  await act(async () => bubble.reportShownConversation(docked.id));
  expect(host.querySelector('[aria-label="Conversation"]')?.textContent).toContain("Docked tab chat");
  await act(async () => bubble.reportShownConversation(null));
  expect(host.querySelector('[aria-label="Conversation"]')?.textContent).toContain("Other pane chat");
});
