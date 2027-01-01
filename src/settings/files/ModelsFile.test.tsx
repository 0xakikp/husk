// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StoredConfig } from "../../ai/store";

const fixture = vi.hoisted(() => ({
  config: { providerId: "codex", model: "codex", baseURL: "" } as StoredConfig,
  update: vi.fn(),
  setKey: vi.fn(),
  cliAvailable: vi.fn(async () => false),
  codexModels: vi.fn(async () => []),
}));

vi.mock("../../ai/store", () => ({
  loadConfig: () => fixture.config,
  useConfig: () => fixture.config,
  updateConfig: fixture.update,
  useKey: () => "",
  useKeyError: () => null,
  setKey: fixture.setKey,
  providerBaseURL: (config: StoredConfig) => config.baseURL,
}));
vi.mock("../../ai/codexCli", () => ({ codexCliModels: fixture.codexModels }));
vi.mock("../../ai/cliProvider", () => ({
  cliAvailable: fixture.cliAvailable,
  cliCommand: (cli: string) => cli,
  cliDisplayName: (cli: string) => cli === "codex" ? "Codex" : cli,
  cliLoginHelp: (cli: string) => `Install and sign in to ${cli}.`,
}));

import { CLI_SUBSCRIPTION_MODE, PROVIDERS } from "../../ai/providers";
import { ModelsFile } from "./ModelsFile";

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  fixture.config = { providerId: "codex", model: "codex", baseURL: "" };
  fixture.cliAvailable.mockResolvedValue(false);
  fixture.codexModels.mockResolvedValue([]);
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function render() {
  await act(async () => root.render(<ModelsFile />));
}
function button(label: string) {
  const result = [...host.querySelectorAll<HTMLButtonElement>("button")]
    .find(node => node.textContent?.trim() === label);
  expect(result, `button named ${label}`).toBeDefined();
  return result!;
}
async function click(node: HTMLElement) {
  await act(async () => node.click());
}

it.each(PROVIDERS.filter(provider => provider.kind === "cli"))(
  "identifies the selected $label subscription without claiming a verified connection",
  async provider => {
    fixture.config = { providerId: provider.id, model: provider.defaultModel, baseURL: "" };
    await render();
    const name = provider.label.replace(/\s*\(my subscription\)\s*$/i, "");
    const note = host.querySelector('[role="note"]');
    expect(note?.getAttribute("aria-label")).toBe(`${name} subscription`);
    expect(note?.textContent).toContain("Uses your signed-in CLI account. No API key required.");
    expect(note?.textContent).not.toMatch(/\bconnected\b|connection verified/i);
    expect(note?.querySelector('[role="alert"]')).toBeNull();
    expect(fixture.update).not.toHaveBeenCalled();
  },
);

it("does not show subscription guidance when an API provider is selected", async () => {
  fixture.config = { providerId: "openai", model: "gpt-4.1", baseURL: "" };
  await render();
  expect(host.querySelector('[role="note"]')).toBeNull();
  // Group headings are h2 now; only one of them may describe providers.
  const providerHeadings = [...host.querySelectorAll("h2")].filter((heading) => /provider/i.test(heading.textContent ?? ""));
  expect(providerHeadings.map((heading) => heading.textContent)).toEqual([expect.stringContaining("Providers")]);
  expect(host.textContent).not.toContain("Provider access");
});

it("keeps capability and approval details available in a collapsed disclosure", async () => {
  await render();
  const note = host.querySelector('[role="note"]')!;
  const details = note.querySelector("details")!;
  expect(details).not.toBeNull();
  expect(details.open).toBe(false);
  expect(details.querySelector("summary")?.textContent).toBe("Access and approvals");
  expect(details.textContent).toContain(CLI_SUBSCRIPTION_MODE.works);
  expect(details.textContent).toContain(CLI_SUBSCRIPTION_MODE.safety);
  expect(note.textContent).not.toContain("[ choose an API provider ]");
});

it("opens the selected subscription connection and returns without changing the model", async () => {
  await render();
  await click(button("Manage connection"));
  expect(host.querySelector('[aria-label="Codex (my subscription) provider settings"]')).not.toBeNull();
  expect(host.querySelector('[data-setting-key="login"]')?.textContent).toContain("codex CLI not on PATH");
  expect(host.querySelector('[data-setting-key="apiKey"]')).toBeNull();
  expect(host.querySelector('[role="note"]')).toBeNull();
  // What the engine can do here: a CLI gets no Glyph tools and never starts where the work is protected.
  expect(host.querySelector('[data-setting-key="actions"]')?.textContent).toContain("proposals only");
  expect(host.querySelector('[data-setting-key="production_protected"]')?.textContent).toContain("does not start there");
  expect(host.querySelector('[data-setting-key="images"]')?.textContent).toContain("not sent");
  await click(button("← all providers"));
  expect(host.querySelector('[role="note"][aria-label="Codex subscription"]')).not.toBeNull();
  expect(fixture.update).not.toHaveBeenCalled();
  expect(fixture.setKey).not.toHaveBeenCalled();
});

it("jumps to and focuses API providers without selecting a different provider", async () => {
  await render();
  const target = host.querySelector<HTMLElement>("#api-provider-access")!;
  expect(target).not.toBeNull();
  expect(target.getAttribute("aria-hidden")).not.toBe("true");
  expect(target.tabIndex).toBe(-1);
  const scroll = vi.spyOn(target, "scrollIntoView");
  await click(button("View API providers"));
  expect(scroll).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(target);
  expect(fixture.update).not.toHaveBeenCalled();
});

it("continues saving both model and provider from the default-model selector", async () => {
  await render();
  const select = host.querySelector<HTMLSelectElement>('[data-setting-key="defaultModel"] select')!;
  await act(async () => {
    select.value = "gpt-4.1";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(fixture.update).toHaveBeenCalledExactlyOnceWith({ model: "gpt-4.1", providerId: "openai" });
});

it("shows a model chosen elsewhere as the default, not the list's first entry", async () => {
  fixture.config = { providerId: "local", model: "glyph-fixture", baseURL: "http://127.0.0.1:1234/v1" };
  await render();
  const select = host.querySelector<HTMLSelectElement>('[data-setting-key="defaultModel"] select')!;
  expect(select.value).toBe("glyph-fixture");
  expect(select.selectedOptions[0]?.textContent).toBe(`glyph-fixture · ${PROVIDERS.find((provider) => provider.id === "local")!.label}`);
  expect(fixture.update).not.toHaveBeenCalled();
});

it("keeps API connection management available from the provider directory", async () => {
  await render();
  const provider = [...host.querySelectorAll<HTMLButtonElement>(".model-provider-card")]
    .find(node => node.querySelector("strong")?.textContent === "OpenAI (GPT)")!;
  expect(provider).toBeDefined();
  await click(provider);
  expect(host.querySelector('[aria-label="OpenAI (GPT) provider settings"]')).not.toBeNull();
  expect(host.querySelector('[data-setting-key="apiKey"]')).not.toBeNull();
  expect(host.querySelector('[data-setting-key="actions"]')?.textContent).toContain("the Glyph tools that are on");
  expect(host.querySelector('[data-setting-key="production_protected"]')?.textContent).toContain("analysis and reviewed suggestions only");
  expect(host.querySelector('[data-setting-key="its_own_tools"]')).toBeNull();
  await click(button("← all providers"));
  expect(host.querySelector('[aria-label="AI providers"]')).not.toBeNull();
  expect(fixture.update).not.toHaveBeenCalled();
});

it("calls the local connection ready only when its server last answered with models", async () => {
  const { rememberLocalChecks, resetLocalCatalogForTests } = await import("../../ai/localRuntime");
  localStorage.removeItem("glyph.ai.localModels.v1");
  resetLocalCatalogForTests();
  fixture.config = { providerId: "codex", model: "codex", baseURL: "http://localhost:11434/v1" };
  await render();
  const card = () => [...host.querySelectorAll<HTMLElement>(".model-provider-card")].find((node) => node.textContent?.includes("Local / OpenAI-compatible"))!;
  expect(card().textContent).toContain("not checked");
  expect(card().querySelector(".model-provider-dot.is-ready")).toBeNull();
  await act(async () => rememberLocalChecks([{ state: "absent", runtime: "Ollama", baseURL: "http://localhost:11434/v1", detail: "Nothing answered." }]));
  expect(card().textContent).toContain("not running");
  expect(card().querySelector(".model-provider-dot.is-ready")).toBeNull();
  await act(async () => rememberLocalChecks([{ state: "ready", runtime: "Ollama", baseURL: "http://localhost:11434/v1", models: [] }]));
  expect(card().textContent).toContain("serves no models");
  expect(card().querySelector(".model-provider-dot.is-ready")).toBeNull();
  await act(async () => rememberLocalChecks([{ state: "ready", runtime: "Ollama", baseURL: "http://localhost:11434/v1", models: [{ id: "a" }, { id: "b" }] }]));
  expect(card().textContent).toContain("Ollama · 2 models");
  expect(card().querySelector(".model-provider-dot.is-ready")).not.toBeNull();
  localStorage.removeItem("glyph.ai.localModels.v1");
  resetLocalCatalogForTests();
});
