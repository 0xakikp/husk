// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StoredConfig } from "../../ai/store";

const mock = vi.hoisted(() => ({
  fetch: vi.fn(),
  invoke: vi.fn(),
  streamChat: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: mock.fetch }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../../ai/client", () => ({ streamChat: mock.streamChat }));
vi.mock("../../ai/store", () => ({
  providerBaseURL: (config: StoredConfig, id: string) => config.providerBaseURLs?.[id] ?? config.baseURL,
}));

import { LOCAL_TEST_PROMPT, lastLocalCheck, resetLocalCatalogForTests } from "../../ai/localRuntime";
import { LocalModelsBlock } from "./LocalModelsBlock";

const json = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const OLLAMA = "http://localhost:11434/v1";

let root: Root;
let host: HTMLDivElement;
let config: StoredConfig;
const onUpdate = vi.fn();

function serve(servers: Record<string, unknown>) {
  mock.fetch.mockImplementation(async (url: string) => {
    for (const [prefix, body] of Object.entries(servers)) {
      if (url.startsWith(prefix)) {
        if (body instanceof Error) throw body;
        return typeof body === "number" ? json({}, body) : json(body);
      }
    }
    throw new Error("connection refused");
  });
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  resetLocalCatalogForTests();
  onUpdate.mockReset();
  mock.fetch.mockReset();
  mock.streamChat.mockReset();
  mock.invoke.mockReset().mockImplementation(async (command: string) => command === "system_vitals" ? { mem_total_mb: 16 * 1024 } : undefined);
  config = { providerId: "local", model: "llama3.2:3b", baseURL: OLLAMA, providerBaseURLs: { local: OLLAMA } };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function render() {
  await act(async () => root.render(<LocalModelsBlock config={config} onUpdate={onUpdate} />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
const button = (label: string, scope: ParentNode = host) => {
  const found = [...scope.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === label);
  expect(found, label).toBeDefined();
  return found!;
};
const click = async (node: HTMLElement) => {
  await act(async () => { node.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
};
const row = (model: string) => [...host.querySelectorAll<HTMLElement>(".local-model")].find((node) => node.textContent?.includes(model))!;

it("asks the configured server what it serves when the page opens, and says how each model fits", async () => {
  serve({
    [`${OLLAMA}/models`]: { data: [{ id: "llama3.2:3b" }, { id: "qwen2.5-coder:14b" }] },
    "http://localhost:11434/api/tags": { models: [{ name: "llama3.2:3b", size: 2_019_393_189, details: { parameter_size: "3.2B", quantization_level: "Q4_K_M" } }, { name: "qwen2.5-coder:14b", size: 16_000_000_000 }] },
  });
  await render();
  expect(mock.fetch.mock.calls.map((call) => call[0])).toEqual([`${OLLAMA}/models`, "http://localhost:11434/api/tags"]);
  expect(host.textContent).toContain("Ollama · ready");
  expect(host.textContent).toContain("Ollama is running and serves 2 models.");
  expect(row("llama3.2:3b").textContent).toContain("2.0 GB · 3.2B · Q4_K_M · fits in this Mac's memory");
  expect(row("llama3.2:3b").textContent).toContain("default");
  expect(row("qwen2.5-coder:14b").textContent).toContain("16 GB · likely too large for this Mac's memory");
  expect(host.textContent).toContain("This Mac has 16 GB of memory");
  expect(host.textContent).toContain("with ollama pull and ollama rm");
  // Remembered for Ask Glyph's picker.
  expect(lastLocalCheck(OLLAMA)?.check).toMatchObject({ state: "ready" });
  // Nothing was sent to a model just by opening the page.
  expect(mock.streamChat).not.toHaveBeenCalled();
});

it("makes a served model the default for the local connection", async () => {
  serve({ [`${OLLAMA}/models`]: { data: [{ id: "llama3.2:3b" }, { id: "qwen2.5-coder:7b" }] }, "http://localhost:11434/api/tags": 404 });
  await render();
  await click(button("Make default", row("qwen2.5-coder:7b")));
  expect(onUpdate).toHaveBeenCalledWith({ providerId: "local", baseURL: OLLAMA, model: "qwen2.5-coder:7b" });
});

it("finds the runtimes on this Mac and says which are not running", async () => {
  // The default is a model of the same name at LM Studio, which is not running.
  config = { providerId: "local", model: "llama3.2:3b", baseURL: "http://localhost:1234/v1", providerBaseURLs: { local: "http://localhost:1234/v1" } };
  serve({ [`${OLLAMA}/models`]: { data: [{ id: "llama3.2:3b" }] }, "http://localhost:11434/api/tags": 500 });
  await render();
  expect(host.textContent).toContain("not running");
  expect(host.textContent).toContain("Nothing answered at http://localhost:1234/v1.");
  await click(button("Find servers on this Mac"));
  const groups = [...host.querySelectorAll<HTMLElement>(".local-server")].map((node) => node.getAttribute("aria-label"));
  expect(groups).toEqual(["LM Studio at http://localhost:1234/v1", "Ollama at http://localhost:11434/v1"]);
  // Choosing Ollama's model points the local connection at Ollama.
  expect(row("llama3.2:3b").querySelector(".local-model-default")).toBeNull();
  await click(button("Make default", row("llama3.2:3b")));
  expect(onUpdate).toHaveBeenCalledWith({ providerId: "local", baseURL: OLLAMA, model: "llama3.2:3b" });
});

it("tests a model with one short prompt through Ask Glyph's client and times the answer", async () => {
  serve({ [`${OLLAMA}/models`]: { data: [{ id: "llama3.2:3b" }] }, "http://localhost:11434/api/tags": 404 });
  mock.streamChat.mockImplementation(async (_cfg, _system, _messages, onDelta: (text: string) => void) => { onDelta("one, two, three"); });
  await render();
  await click(button("Test", row("llama3.2:3b")));
  expect(mock.streamChat).toHaveBeenCalledTimes(1);
  const [cfg, system, messages, , tools, signal] = mock.streamChat.mock.calls[0];
  expect(cfg).toMatchObject({ model: "llama3.2:3b", apiKey: "", baseURL: OLLAMA, maxOutputTokens: 256, provider: { id: "local" } });
  expect(cfg.workspacePath).toBeUndefined();
  expect(system).toBe("Answer exactly as asked.");
  expect(messages).toEqual([{ role: "user", content: LOCAL_TEST_PROMPT }]);
  expect(tools).toBeUndefined();
  expect(signal).toBeInstanceOf(AbortSignal);
  const status = host.querySelector('[role="status"]')!;
  expect(status.textContent).toMatch(/^llama3\.2:3b: Answered in \d+\.\d s: first text after \d+\.\d s, then about \d+ characters a second\.$/);
  expect(status.getAttribute("data-ok")).toBe("true");
});

it("shows why a model failed its test, and stops a test when asked", async () => {
  serve({ [`${OLLAMA}/models`]: { data: [{ id: "llama3.2:3b" }] }, "http://localhost:11434/api/tags": 404 });
  mock.streamChat.mockRejectedValueOnce(new Error('model "llama3.2:3b" not found, try pulling it first'));
  await render();
  await click(button("Test", row("llama3.2:3b")));
  expect(host.querySelector('[role="status"]')!.textContent).toBe('llama3.2:3b: The model did not answer: model "llama3.2:3b" not found, try pulling it first');
  expect(host.querySelector('[role="status"]')!.getAttribute("data-ok")).toBe("false");

  let seen: AbortSignal | undefined;
  mock.streamChat.mockImplementation((_cfg, _system, _messages, _onDelta, _tools, signal: AbortSignal) => new Promise((_resolve, reject) => {
    seen = signal;
    signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  }));
  await click(button("Test", row("llama3.2:3b")));
  expect(host.querySelector('[role="status"]')!.textContent).toContain("Testing llama3.2:3b");
  await click(button("Stop", row("llama3.2:3b")));
  expect(seen?.aborted).toBe(true);
  expect(host.querySelector('[role="status"]')!.textContent).toBe("llama3.2:3b: Stopped. Nothing else was sent.");
});

it("refuses an address that is not on this Mac without sending anything", async () => {
  config = { providerId: "local", model: "m", baseURL: "http://192.168.1.20:11434/v1", providerBaseURLs: { local: "http://192.168.1.20:11434/v1" } };
  await render();
  expect(mock.fetch).not.toHaveBeenCalled();
  expect(host.textContent).toContain("not usable");
  expect(host.textContent).toContain("Glyph reaches model servers on this Mac only");
});
