// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChatInput, ChatView } from "./popout";

const win = vi.hoisted(() => ({
  emitted: [] as ChatInput[],
  push: (_: ChatView) => {},
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isAlwaysOnTop: async () => false,
    setAlwaysOnTop: async () => {},
    listen: async (_: string, fn: (event: { payload: ChatView }) => void) => { win.push = (payload) => fn({ payload }); return () => {}; },
    emitTo: async (_: string, __: string, action: ChatInput) => { win.emitted.push(action); },
  }),
}));
vi.mock("../settings/windowChrome", () => ({ applyWindowChrome: vi.fn() }));

const base: ChatView = {
  name: "Synthetic chat", workspace: "/w/relay", input: "", busy: false, blocked: "", context: [], privacy: false, revision: 1,
  messages: [{ role: "user", content: "synthetic question" }, { role: "assistant", content: "synthetic answer" }],
  chrome: { theme: "dark", darkTheme: "graphite", accentColor: "#9fd6a8", fontFamily: "iosevka", animationsEnabled: true },
  scope: "Pane · relay",
  model: { providerId: "openai", providerLabel: "OpenAI (GPT)", model: "gpt-4.1", source: "inherited", messages: 2 },
  models: [
    { providerId: "openai", providerLabel: "OpenAI (GPT)", model: "gpt-4.1", label: "GPT-4.1", billing: "api" },
    { providerId: "codex", providerLabel: "Codex", model: "gpt-5-codex", label: "GPT-5 Codex", billing: "subscription" },
  ],
  task: { objective: "Fix the synthetic build", status: "running", progress: 40, stage: "Work" },
  review: ["Review command · Local terminal · /w/relay"],
};

let root: Root; let host: HTMLDivElement;
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  win.emitted.length = 0;
  const { ChatWindow } = await import("./ChatWindow");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ChatWindow />));
  await act(async () => win.push(base));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("shows the same scope, task and pending review as the docked chat", () => {
  expect(host.textContent).toContain("Pane · relay");
  expect(host.textContent).toContain("Fix the synthetic build");
  expect(host.textContent).toContain("1 waiting for your review");
});

it("confirms before a different provider receives the conversation", async () => {
  await act(async () => button("OpenAI (GPT) · gpt-4.1").click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Model for this conversation"] button')].find((b) => b.textContent?.includes("GPT-5 Codex"))!.click());
  expect(host.querySelector('[role="alertdialog"]')!.textContent).toContain("2 earlier messages go to Codex");
  expect(win.emitted.some((action) => action.type === "model")).toBe(false);
  await act(async () => button("Switch").click());
  expect(win.emitted[win.emitted.length - 1]).toEqual({ type: "model", providerId: "codex", model: "gpt-5-codex", confirmed: true });
});

it("sends reviews to the main window instead of approving here", async () => {
  await act(async () => button("Review in Glyph").click());
  expect(win.emitted[win.emitted.length - 1]).toEqual({ type: "review" });
});

it("greets an empty conversation with the docked chat's question, and shows the wait while connecting", async () => {
  await act(async () => win.push({ ...base, revision: 2, messages: [] }));
  const empty = host.querySelector(".popout-empty")!;
  expect(empty.querySelector(".popout-empty-title")?.textContent).toBe("What are you working on?");
  expect(empty.getAttribute("role")).toBeNull();
  await act(async () => root.render(null));
  const { ChatWindow } = await import("./ChatWindow");
  await act(async () => root.render(<ChatWindow />));
  expect(host.querySelector('.popout-empty[role="status"]')?.textContent).toContain("Connecting to Glyph…");
});
