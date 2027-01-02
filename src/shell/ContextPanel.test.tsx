// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const lens = vi.hoisted(() => ({ load: vi.fn(), peek: vi.fn(() => null as unknown), listeners: new Set<() => void>() }));
vi.mock("../ai/projectLens", () => ({
  loadProjectLensSnapshot: lens.load,
  peekProjectLensSnapshot: lens.peek,
  subscribeProjectLens: (fn: () => void) => { lens.listeners.add(fn); return () => lens.listeners.delete(fn); },
}));
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => "/w/relay" }));
vi.mock("../ai/store", () => ({ useConfig: () => ({ providerId: "openai", model: "gpt-4.1", baseURL: "" }), providerBaseURL: () => "" }));

let root: Root; let host: HTMLDivElement;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); lens.load.mockReset(); lens.peek.mockReset().mockReturnValue(null); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

async function mount(onClose = vi.fn()) {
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
  await act(async () => root.render(<ContextPanel onClose={onClose} />));
}

it("heads the page with its identity capsule, what it covers as context and its close control on the right", async () => {
  const onClose = vi.fn();
  await mount(onClose);
  const header = host.querySelector<HTMLElement>(".context-panel-head")!;
  expect(header.classList.contains("panel-header")).toBe(true);
  const identity = header.querySelector<HTMLElement>(".panel-header-identity")!;
  expect(identity.querySelector(".panel-header-title")?.textContent).toBe("Context");
  expect(identity.querySelector(".panel-header-icon svg")).not.toBeNull();
  expect(header.querySelector(".panel-header-context")?.textContent).toBe("Focused pane, conversation and project · from this device only");
  const close = header.querySelector<HTMLButtonElement>(".panel-header-actions > button")!;
  expect([close.getAttribute("aria-label"), close.title]).toEqual(["Close context", "Close context"]);
  expect(close.classList.contains("panel-header-action")).toBe(true);
  await act(async () => close.click());
  expect(onClose).toHaveBeenCalledOnce();
  // The section keeps its name; the header adds no heading or tab stop of its own.
  expect(host.querySelector("section.context-panel")?.getAttribute("aria-label")).toBe("Context");
  expect(header.querySelectorAll("h1, h2, h3, [tabindex]")).toHaveLength(0);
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
  lens.load.mockResolvedValue({ root: "/w/relay", name: "relay", generatedAt: Date.now(), stack: ["TypeScript"], scripts: [{ name: "test", command: "vitest" }], topLevel: [], git: { isRepository: true, branch: "main", changedFiles: 2 }, sources: [], context: "" });
  await mount();
  expect(lens.load).not.toHaveBeenCalled();
  expect(host.textContent).toContain("has not been inspected");
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Inspect project")!.click());
  expect(lens.load).toHaveBeenCalledWith("/w/relay", true);
  expect(host.textContent).toContain("main · 2 changes");
  expect(host.textContent).toContain("Nothing was sent anywhere.");
});

it("shows a snapshot another surface reads later, with its own time, without inspecting", async () => {
  await mount();
  expect(host.textContent).toContain("has not been inspected");
  lens.peek.mockReturnValue({ root: "/w/relay", name: "relay", generatedAt: Date.now(), stack: [], scripts: [], topLevel: [], git: { isRepository: true, branch: "dev", changedFiles: 0 }, sources: [], context: "" });
  await act(async () => lens.listeners.forEach((fn) => fn()));
  expect(host.textContent).toContain("dev · No changes");
  expect(lens.load).not.toHaveBeenCalled();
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
