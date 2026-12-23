// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as { cmd: string; args?: Record<string, unknown> }[]);
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd === "connection_cli_info") {
      const tool = args?.tool as string;
      if (tool === "codex") return { tool, installed: true, path: "/opt/fixture/bin/codex", version: "codex-cli 0.0-fixture", signIn: "found" };
      if (tool === "gh") return { tool, installed: true, path: "/opt/fixture/bin/gh", version: "gh version 2.0-fixture", signIn: "found" };
      if (tool === "git") return { tool, installed: true, path: "/usr/bin/git", version: "git version 2", signIn: "unknown" };
      return { tool, installed: false, path: null, version: null, signIn: "unknown" };
    }
    if (cmd === "connection_github_accounts") return [
      { host: "github.com", login: "fixture-personal", active: true, state: "ok", storage: "keyring" },
      { host: "github.com", login: "fixture-work", active: false, state: "ok", storage: "keyring" },
    ];
    if (cmd === "connection_git_identity") return { name: "Fixture", nameScope: "local", email: "fixture@example.invalid", emailScope: "local", remoteHost: "github.com", transport: "ssh" };
    return null;
  }),
}));

let root: Root; let host: HTMLDivElement;
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text)!;

beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); localStorage.clear(); calls.length = 0; });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

async function mount() {
  vi.resetModules();
  const { ConnectionsFile } = await import("./ConnectionsFile");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ConnectionsFile />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

it("shows real local state for coding agents and sends no AI request", async () => {
  await mount();
  const agents = host.querySelector('ul[aria-label="Coding agents"]')!;
  expect(agents.textContent).toContain("Codex");
  expect(agents.textContent).toContain("Ready");
  expect(agents.textContent).toContain("codex-cli 0.0-fixture");
  expect(agents.textContent).toContain("Not installed");
  expect(calls.every((call) => call.cmd.startsWith("connection_"))).toBe(true);
  // Accounts are looked up only on request.
  expect(calls.some((call) => call.cmd === "connection_github_accounts")).toBe(false);
});

it("lists several GitHub accounts only after the user asks", async () => {
  await mount();
  await act(async () => button("Show accounts").click());
  const accounts = host.querySelector('[aria-label="GitHub accounts"]')!;
  expect(accounts.textContent).toContain("fixture-personal");
  expect(accounts.textContent).toContain("fixture-work");
  expect(accounts.textContent).toContain("Active in gh");
});

it("turning a connection off hides it without signing out", async () => {
  await mount();
  const prefs = await import("../preferences");
  const toggle = host.querySelector<HTMLButtonElement>('[aria-label="Offer Codex in model pickers"]')!;
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  await act(async () => toggle.click());
  expect(prefs.getPrefs().disabledConnections).toContain("codex");
  expect(host.querySelector('[aria-label="Offer Codex in model pickers"]')!.getAttribute("aria-checked")).toBe("false");
  expect(calls.some((call) => /logout|sign|auth/.test(call.cmd) && call.cmd !== "connection_github_accounts")).toBe(false);
});
