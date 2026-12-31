// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  config: { providerId: "openai", model: "gpt-4.1" },
  keys: {} as Record<string, string>,
  keyListeners: new Set<() => void>(),
}));
vi.mock("./store", () => ({
  useConfig: () => state.config,
  loadConfig: () => state.config,
  getKey: (id: string) => state.keys[id] ?? "",
  subscribeKeys: (listener: () => void) => {
    state.keyListeners.add(listener);
    return () => state.keyListeners.delete(listener);
  },
  updateConfig: vi.fn((value) => { state.config = { ...state.config, ...value }; }),
  providerBaseURL: (_config: unknown, id: string) => id === "local" ? "http://localhost:11434/v1" : "",
}));
vi.mock("./codexCli", () => ({ codexCliModels: vi.fn(async () => []) }));
vi.mock("./cliProvider", async (load) => ({
  ...await load<typeof import("./cliProvider")>(),
  cliAvailable: vi.fn(async () => false),
}));

import { ModelSwitcher } from "./ModelSwitcher";
import { cliAvailable } from "./cliProvider";
import { updateConfig } from "./store";
import { appendSessionMessage, createSession, getSession } from "./sessionStore";
import { rememberLocalChecks, resetLocalCatalogForTests } from "./localRuntime";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  state.config = { providerId: "openai", model: "gpt-4.1" };
  state.keys = {};
  state.keyListeners.clear();
  sessionId = createSession({ name: "Picker test" }).id;
  vi.mocked(updateConfig).mockClear();
  vi.mocked(cliAvailable).mockReset().mockResolvedValue(false);
  localStorage.removeItem("glyph.ai.localModels.v1");
  resetLocalCatalogForTests();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const trigger = () => container.querySelector<HTMLButtonElement>(".model-switcher-select")!;
const label = () => container.querySelector(".model-switcher-full-label")!.textContent;
let sessionId = "global";
async function render(busy = false) {
  await act(async () => root.render(createElement(ModelSwitcher, { busy, sessionId })));
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
}

it("asks for setup when the selected API provider has no key", async () => {
  await render();
  expect(label()).toContain("needs setup");
  expect(trigger().title).toContain("Add an API key in Settings → AI");
  expect(trigger().getAttribute("aria-label")).toBe(trigger().title);
  expect(trigger().title).not.toContain("connected");
});

it("reacts to key changes without claiming that a configured key was verified", async () => {
  await render();
  await act(async () => {
    state.keys.openai = "example-key-not-a-real-secret";
    state.keyListeners.forEach((listener) => listener());
  });
  expect(label()).toContain("selected");
  expect(trigger().title).toContain("API key configured; connection and model access are not verified");
  await act(async () => {
    delete state.keys.openai;
    state.keyListeners.forEach((listener) => listener());
  });
  expect(label()).toContain("needs setup");
});

it("does not report a keyless local endpoint as connected", async () => {
  state.config = { providerId: "local", model: "my-local-model" };
  await render();
  expect(label()).toContain("my-local-model · selected");
  expect(trigger().title).toContain("Endpoint availability is not verified");
});

it("offers the models the local server served when it was last checked", async () => {
  state.config = { providerId: "local", model: "llama3.2:3b" };
  await render();
  await click(trigger());
  const localOptions = () => [...container.querySelectorAll<HTMLButtonElement>(".model-switcher-option")]
    .filter((button) => button.parentElement?.textContent?.includes("Local / OpenAI-compatible"));
  // Never checked: the configured model only.
  expect(localOptions().map((button) => button.textContent)).toEqual(["llama3.2:3b"]);
  await act(async () => rememberLocalChecks([{ state: "ready", runtime: "Ollama", baseURL: "http://localhost:11434/v1", models: [{ id: "qwen2.5-coder:7b" }, { id: "llama3.2:3b" }] }]));
  expect(localOptions().map((button) => button.textContent)).toEqual(["qwen2.5-coder:7b", "llama3.2:3b"]);
  expect(localOptions()[1].getAttribute("aria-current")).toBe("true");
  await click(localOptions()[0]);
  expect(getSession(sessionId).model).toMatchObject({ providerId: "local", model: "qwen2.5-coder:7b", source: "chosen" });
  expect(updateConfig).not.toHaveBeenCalled();
});

it("reports an installed CLI as available, not authenticated or connected", async () => {
  state.config = { providerId: "codex", model: "codex" };
  vi.mocked(cliAvailable).mockImplementation(async (cli) => cli === "codex");
  await render();
  expect(label()).toBe("codex · codex · available");
  expect(trigger().title).toContain("CLI installed; sign-in and model access are not verified");
  expect(trigger().title).not.toContain("connected");
});

it("explains setup for a missing CLI without assuming the user is signed in", async () => {
  state.config = { providerId: "codex", model: "codex" };
  await render();
  expect(label()).toBe("codex · codex · needs setup");
  expect(trigger().title).toContain("Install the codex CLI and sign in");
});

it("does not flash a missing-CLI warning before installation checks finish", async () => {
  state.config = { providerId: "codex", model: "codex" };
  vi.mocked(cliAvailable).mockImplementation(() => new Promise(() => {}));
  await render();
  expect(label()).toBe("codex · codex · selected");
  expect(trigger().title).toContain("Checking CLI installation; sign-in is not verified");
});

it("preserves the streaming state and returns to the evidence-based idle state", async () => {
  await render(true);
  expect(label()).toContain("streaming");
  expect(trigger().title).toContain("A response is in progress");
  await render(false);
  expect(label()).toContain("needs setup");
});

it("uses the latest CLI refresh when an older check completes afterward", async () => {
  state.config = { providerId: "codex", model: "codex" };
  const checks: Array<(available: boolean) => void> = [];
  vi.mocked(cliAvailable).mockImplementation((cli) => cli === "codex"
    ? new Promise<boolean>((resolve) => checks.push(resolve))
    : Promise.resolve(false));
  await render();
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(checks).toHaveLength(2);
  await act(async () => checks[1](true));
  expect(label()).toContain("available");
  await act(async () => checks[0](false));
  expect(label()).toContain("available");
});

it("restores focus to the picker after choosing a model", async () => {
  state.keys.openai = "example-key-not-a-real-secret";
  await render();
  await click(trigger());
  expect(trigger().getAttribute("aria-expanded")).toBe("true");
  const option = container.querySelector<HTMLButtonElement>(".model-switcher-option")!;
  option.focus();
  await click(option);
  // Chooses for this conversation only; the global default is untouched.
  expect(updateConfig).not.toHaveBeenCalled();
  expect(getSession(sessionId).model).toMatchObject({ providerId: "openai", source: "chosen" });
  expect(container.querySelector(".model-switcher-menu")).toBeNull();
  expect(trigger().getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger());
});

it("Escape closes only the picker and returns focus to its trigger", async () => {
  state.keys.openai = "example-key-not-a-real-secret";
  await render();
  await click(trigger());
  container.querySelector<HTMLButtonElement>(".model-switcher-option")!.focus();
  const parentEscape = vi.fn();
  container.addEventListener("keydown", parentEscape);
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  await act(async () => document.activeElement!.dispatchEvent(escape));
  expect(container.querySelector(".model-switcher-menu")).toBeNull();
  expect(document.activeElement).toBe(trigger());
  expect(parentEscape).not.toHaveBeenCalled();
  expect(escape.defaultPrevented).toBe(true);
});

it("Escape returns focus to the plan button when its explanation closes", async () => {
  state.config = { providerId: "codex", model: "codex" };
  await render();
  const plan = container.querySelector<HTMLButtonElement>(".model-switcher-plan-info")!;
  await click(plan);
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(container.querySelector(".model-switcher-limits")).toBeNull();
  expect(document.activeElement).toBe(plan);
});

it("fits the provider menu above its trigger inside an offset, short composer", async () => {
  container.className = "composer-panel";
  state.keys.openai = "example-key-not-a-real-secret";
  await render();
  vi.spyOn(container, "getBoundingClientRect").mockReturnValue({ top: 260 } as DOMRect);
  vi.spyOn(container.querySelector<HTMLElement>(".model-switcher")!, "getBoundingClientRect").mockReturnValue({ top: 380 } as DOMRect);
  await click(trigger());
  expect(container.querySelector<HTMLElement>(".model-switcher-menu")!.style.maxHeight).toBe("104px");
});

it("resizes an open menu with its pane and disconnects its observer on close", async () => {
  const observe = vi.fn();
  const disconnect = vi.fn();
  let resized!: () => void;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resized = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  container.className = "composer-panel";
  await render();
  const switcher = container.querySelector<HTMLElement>(".model-switcher")!;
  vi.spyOn(container, "getBoundingClientRect").mockReturnValue({ top: 100 } as DOMRect);
  const bounds = vi.spyOn(switcher, "getBoundingClientRect").mockReturnValue({ top: 500 } as DOMRect);
  await click(trigger());
  const menu = container.querySelector<HTMLElement>(".model-switcher-menu")!;
  expect(menu.style.maxHeight).toBe("320px");
  expect(observe).toHaveBeenCalledWith(container);
  expect(observe).toHaveBeenCalledWith(switcher);
  bounds.mockReturnValue({ top: 190 } as DOMRect);
  await act(async () => resized());
  expect(menu.style.maxHeight).toBe("74px");
  await click(trigger());
  expect(disconnect).toHaveBeenCalledOnce();
});

it("updates the plan popover on window resize without requiring ResizeObserver", async () => {
  vi.stubGlobal("ResizeObserver", undefined);
  container.className = "composer-panel";
  state.config = { providerId: "codex", model: "codex" };
  await render();
  vi.spyOn(container, "getBoundingClientRect").mockReturnValue({ top: 200 } as DOMRect);
  const bounds = vi.spyOn(container.querySelector<HTMLElement>(".model-switcher")!, "getBoundingClientRect").mockReturnValue({ top: 430 } as DOMRect);
  await click(container.querySelector<HTMLButtonElement>(".model-switcher-plan-info")!);
  const menu = container.querySelector<HTMLElement>(".model-switcher-limits")!;
  expect(menu.style.maxHeight).toBe("214px");
  bounds.mockReturnValue({ top: 300 } as DOMRect);
  await act(async () => window.dispatchEvent(new Event("resize")));
  expect(menu.style.maxHeight).toBe("84px");
});

it("asks before sending an existing conversation to a different provider", async () => {
  state.keys.openai = "example-key-not-a-real-secret";
  state.keys.anthropic = "example-key-not-a-real-secret";
  appendSessionMessage(sessionId, { role: "user", content: "synthetic question" });
  await render();
  await click(trigger());
  const anthropicOption = () => [...container.querySelectorAll<HTMLButtonElement>(".model-switcher-option")]
    .find((button) => button.parentElement?.textContent?.includes("Anthropic"))!;
  await click(anthropicOption());
  const review = container.querySelector('[role="alertdialog"]')!;
  expect(review.textContent).toContain("1 earlier message");
  expect(review.textContent).toContain("billed to your API key");
  expect(getSession(sessionId).model).toBeUndefined();
  await click([...review.querySelectorAll("button")].find((button) => button.textContent === "Cancel")!);
  expect(getSession(sessionId).model).toBeUndefined();
  await click(anthropicOption());
  await click([...container.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find((button) => button.textContent === "Switch")!);
  expect(getSession(sessionId).model?.providerId).toBe("anthropic");
  expect(updateConfig).not.toHaveBeenCalled();
});

it("keeps a pinned conversation on its provider when the default changes", async () => {
  state.keys.openai = "example-key-not-a-real-secret";
  const pinned = createSession({ name: "Pinned", model: { providerId: "openai", model: "gpt-4.1", source: "inherited" } });
  sessionId = pinned.id;
  state.config = { providerId: "anthropic", model: "claude-sonnet-4-5" };
  await render();
  expect(label()).toContain("openai");
  expect(label()).toContain("gpt-4.1");
});

it("makes the conversation's model the default only when asked", async () => {
  state.keys.openai = "example-key-not-a-real-secret";
  state.keys.anthropic = "example-key-not-a-real-secret";
  sessionId = createSession({ name: "Chosen", model: { providerId: "anthropic", model: "claude-sonnet-4-5", source: "chosen" } }).id;
  await render();
  await click(trigger());
  expect(container.textContent).toContain("Default for new conversations: OpenAI (GPT) · gpt-4.1");
  await click([...container.querySelectorAll("button")].find((button) => button.textContent === "Make default")!);
  expect(updateConfig).toHaveBeenCalledWith({ providerId: "anthropic", model: "claude-sonnet-4-5" });
  expect(getSession(sessionId).model?.source).toBe("chosen");
});

it("shifts the menu left to stay inside the window when it would run past it", async () => {
  await render();
  const rootEl = container.querySelector<HTMLElement>(".model-switcher-select")!.parentElement!;
  const rect = (left: number) => ({ left, right: left + 120, top: 600, bottom: 628, width: 120, height: 28, x: left, y: 600, toJSON: () => ({}) }) as DOMRect;
  const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this === rootEl || this.contains(trigger()) ? rect(window.innerWidth - 140) : rect(0);
  });
  await click(trigger());
  const menu = container.querySelector<HTMLElement>(".model-switcher-menu")!;
  // Starts left of the trigger by enough to keep its right edge 8 px inside.
  expect(parseFloat(menu.style.left)).toBeLessThan(0);
  expect(window.innerWidth - 140 + parseFloat(menu.style.left) + 288).toBeLessThanOrEqual(window.innerWidth - 8);
  await click(trigger());
  spy.mockImplementation(() => rect(20));
  await click(trigger());
  expect(container.querySelector<HTMLElement>(".model-switcher-menu")!.style.left).toBe("");
  spy.mockRestore();
});

/** A narrow pane, 30 to 430, with the switcher near its right edge and an
 *  input column starting at 46: what the browser reports for each box. */
function narrowPane(column: HTMLElement, popupWidth: number) {
  container.className = "composer-panel";
  const switcher = container.querySelector<HTMLElement>(".model-switcher")!;
  const box = (left: number, width: number) => ({ left, right: left + width, top: 600, bottom: 628, width, height: 28, x: left, y: 600, toJSON: () => ({}) }) as DOMRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this === container) return { ...box(30, 400), top: 0 } as DOMRect;
    if (this === switcher) return box(300, 120);
    return this === column ? box(46, 368) : box(0, 0);
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.matches(".model-switcher-menu, .model-switcher-limits") ? popupWidth : 0;
  });
}

it("measures the menu's shift from the box it is positioned in, which a layout can move off the switcher", async () => {
  await render();
  const column = document.createElement("div");
  narrowPane(column, 288);
  // As when a narrow layout made the switcher static: the menu's offset then
  // applies from the input column, not from the switcher. happy-dom has no
  // offsetParent, so the browser's answer is defined for this test only.
  Object.defineProperty(HTMLElement.prototype, "offsetParent", {
    configurable: true,
    get(this: HTMLElement) { return this.classList.contains("model-switcher-menu") ? column : null; },
  });
  try {
    await click(trigger());
    const menu = container.querySelector<HTMLElement>(".model-switcher-menu")!;
    const left = 46 + (parseFloat(menu.style.left) || 0);
    expect(left).toBeGreaterThanOrEqual(30 + 8);
    expect(left + 288).toBeLessThanOrEqual(430 - 8);
  } finally {
    delete (HTMLElement.prototype as { offsetParent?: unknown }).offsetParent;
  }
});

it("keeps the plan popover inside the pane at its own width", async () => {
  state.config = { providerId: "codex", model: "codex" };
  await render();
  narrowPane(document.createElement("div"), 360);
  await click(container.querySelector<HTMLButtonElement>(".model-switcher-plan-info")!);
  const popover = container.querySelector<HTMLElement>(".model-switcher-limits")!;
  // Positioned from the switcher (300): its 360 px must end 8 px inside 430.
  const left = 300 + parseFloat(popover.style.left);
  expect(left).toBeGreaterThanOrEqual(30 + 8);
  expect(left + 360).toBeLessThanOrEqual(430 - 8);
});
