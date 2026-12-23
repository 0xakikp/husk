// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CHAT_VIEW, CHAT_WINDOW, detachedChat, transcript, type ChatInput } from "./popout";
import { useChatWindow } from "./useChatWindow";

const native = vi.hoisted(() => ({
  events: new Map<string, () => void>(), emit: vi.fn(async () => {}),
  receive: (_: { payload: ChatInput }) => {}, same: true, focus: vi.fn(),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    listen: async (_: string, callback: typeof native.receive) => { native.receive = callback; return () => {}; },
    setFocus: native.focus,
  }),
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: class {
    emitTo = native.emit;
    async once(name: string, fn: () => void) {
      native.events.set(name, fn);
      return () => native.events.delete(name);
    }
    async close() { native.events.get("tauri://destroyed")?.(); }
  },
}));
vi.mock("./terminalTarget", () => ({
  captureTerminalTarget: () => ({ ptyId: 42 }), isCurrentTerminalTarget: () => native.same,
}));
const source: Parameters<typeof useChatWindow>[0] = {
  owner: "dock", route: "tab-1", conversation: "1", enabled: true, name: "Demo",
  workspace: "/app", messages: [], input: "draft", busy: false, context: [], blocked: "",
  chrome: { theme: "dark", darkTheme: "graphite", accentColor: "#abcdef", fontFamily: "iosevka", animationsEnabled: true },
  edit: vi.fn(), send: vi.fn(async () => {}), stop: vi.fn(), close: vi.fn(), error: vi.fn(),
  scope: "Workspace · app",
  model: { providerId: "openai", providerLabel: "OpenAI (GPT)", model: "gpt-4.1", source: "inherited", messages: 2 },
  models: [{ providerId: "openai", providerLabel: "OpenAI (GPT)", model: "gpt-4.1", label: "GPT-4.1", billing: "api" }],
  task: null, review: [],
  pickModel: vi.fn(), onReview: vi.fn(), saveNote: vi.fn(),
};
let root: ReturnType<typeof createRoot>;
let open: ReturnType<typeof useChatWindow>;
function Host() { open = useChatWindow(source); return null; }
function receive(payload: ChatInput) { native.receive({ payload }); }
beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  native.same = true;
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Host />));
  await open();
  receive({ type: "ready" });
  vi.advanceTimersByTime(1);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  expect(detachedChat()).toBeNull();
});

it("keeps drafts ordered, forwards a send once and docks without cancelling", async () => {
  expect(native.emit).toHaveBeenCalledWith(CHAT_WINDOW, CHAT_VIEW, expect.objectContaining({ input: "draft" }));
  receive({ type: "draft", text: "edited", revision: 2 });
  receive({ type: "draft", text: "old", revision: 1 });
  expect(source.edit).toHaveBeenCalledExactlyOnceWith("edited");
  receive({ type: "send", text: "edited", revision: 3 });
  receive({ type: "send", text: "edited", revision: 3 });
  expect(source.send).toHaveBeenCalledExactlyOnceWith("edited");
  receive({ type: "attach" });
  expect(source.close).toHaveBeenCalledWith(false);
  expect(source.stop).not.toHaveBeenCalled();
});
it("never sends to a different terminal and keeps chat hidden on private close", () => {
  native.same = false;
  receive({ type: "send", text: "test", revision: 1 });
  expect(source.send).not.toHaveBeenCalled();
  receive({ type: "privacy" });
  native.events.get("tauri://destroyed")!();
  expect(source.close).toHaveBeenCalledWith(true);
});
it("only projects visible text, not attachments or internal metadata", () => {
  const [message] = transcript([{ role: "user", content: "hello", images: [{ dataUrl: "hidden" }], id: "internal" }]);
  expect(JSON.parse(JSON.stringify(message))).toEqual({ role: "user", content: "hello" });
});

it("relays a model choice with its confirmation flag and ignores it while busy", async () => {
  receive({ type: "model", providerId: "anthropic", model: "claude-sonnet-4-5", confirmed: true });
  expect(source.pickModel).toHaveBeenCalledWith("anthropic", "claude-sonnet-4-5", true);
  vi.mocked(source.pickModel).mockClear();
  source.busy = true;
  await act(async () => root.render(<Host />));
  receive({ type: "model", providerId: "openai", model: "gpt-4.1", confirmed: false });
  expect(source.pickModel).not.toHaveBeenCalled();
  source.busy = false;
});

it("publishes scope, model and review state but never keys", async () => {
  vi.advanceTimersByTime(200);
  const calls = native.emit.mock.calls as unknown as [string, string, { scope: string }][];
  const view = calls[calls.length - 1]?.[2];
  expect(view?.scope).toBe("Workspace · app");
  expect(JSON.stringify(view)).not.toMatch(/apiKey|baseURL/);
});

it("opens Save note in the main window only for a finished reply", () => {
  source.messages = [{ role: "user", content: "q" }, { role: "assistant", content: "answer" }, { role: "assistant", content: "", streaming: true }];
  receive({ type: "save-note", index: 0 });
  receive({ type: "save-note", index: 2 });
  receive({ type: "save-note", index: -1 });
  expect(source.saveNote).not.toHaveBeenCalled();
  receive({ type: "save-note", index: 1 });
  expect(source.saveNote).toHaveBeenCalledExactlyOnceWith(1);
  source.messages = [];
});
