// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as { cmd: string; args?: Record<string, unknown> }[]);
/* Synthetic gh state (mocked): two fixture accounts, gh's version, and what
   gh's configuration names as active. No real gh runs. */
const fake = vi.hoisted(() => ({
  ghVersion: "gh version 2.0-fixture",
  ghSignIn: "found" as "found" | "not-found",
  accounts: [
    { host: "github.com", login: "fixture-personal", active: true, state: "ok", storage: "keyring" },
    { host: "github.com", login: "fixture-work", active: false, state: "ok", storage: "keyring" },
  ],
  stage: vi.fn(), copy: vi.fn(),
}));
vi.mock("../../tools-hub/stageLocalToolCommand", () => ({ stageLocalToolCommand: fake.stage }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: fake.copy }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd === "connection_cli_info") {
      const tool = args?.tool as string;
      if (tool === "codex") return { tool, installed: true, path: "/opt/fixture/bin/codex", version: "codex-cli 0.0-fixture", signIn: "found" };
      if (tool === "gh") return { tool, installed: true, path: "/opt/fixture/bin/gh", version: fake.ghVersion, signIn: fake.ghSignIn };
      if (tool === "git") return { tool, installed: true, path: "/usr/bin/git", version: "git version 2", signIn: "unknown" };
      return { tool, installed: false, path: null, version: null, signIn: "unknown" };
    }
    if (cmd === "connection_github_accounts") return fake.accounts.map((account) => ({ ...account }));
    if (cmd === "connection_github_active_account") return { host: args?.host, login: fake.accounts.find((account) => account.host === args?.host && account.active)?.login ?? null, envToken: null };
    return null;
  }),
}));
// The identity row uses Source Control's reader; its Git parsing is covered
// by commitIdentity.integration.test.ts.
const readIdentity = vi.hoisted(() => vi.fn());
vi.mock("../../git/commitIdentity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../git/commitIdentity")>()),
  readCommitIdentity: readIdentity,
}));

let root: Root; let host: HTMLDivElement;
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text)!;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); localStorage.clear(); calls.length = 0; readIdentity.mockReset();
  fake.ghVersion = "gh version 2.0-fixture"; fake.ghSignIn = "found";
  fake.accounts = [
    { host: "github.com", login: "fixture-personal", active: true, state: "ok", storage: "keyring" },
    { host: "github.com", login: "fixture-work", active: false, state: "ok", storage: "keyring" },
  ];
  fake.stage.mockReset().mockResolvedValue(undefined); fake.copy.mockReset().mockResolvedValue(undefined);
});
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

it("believes gh's own list over its sign-in file, which an account from GH_TOKEN does not have", async () => {
  fake.ghSignIn = "not-found";
  await mount();
  const row = () => host.querySelector('[data-setting-key="connection.github"] .conn-title .conn-state')!;
  expect(row().textContent).toBe("Not signed in");
  await act(async () => button("Show accounts").click());
  expect(row().textContent).toBe("2 accounts signed in at the last check");
  expect(row().getAttribute("data-state")).toBe("authenticated");
  fake.accounts = [{ host: "github.com", login: "fixture-work", active: true, state: "invalid", storage: "keyring" }];
  // Settings has another Check again (the coding agents): this one is GitHub's.
  const again = [...host.querySelectorAll('[data-setting-key="connection.github"] button')].find((b) => b.textContent === "Check again") as HTMLButtonElement;
  await act(async () => again.click());
  expect(row().textContent).toBe("Not signed in");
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

const LOCAL = { kind: "config", key: "user.email", scope: "local", origin: ".git/config" } as const;
const gitRow = () => host.querySelector('[data-setting-key="connection.git"]')!;
const gitMark = () => gitRow().querySelector(".conn-state")!;
const openWorkspace = () => localStorage.setItem("huskv2.workspaceRoot", "/fixture/repo");

it("shows the commit author Git would use and where its email comes from, through Source Control's reader", async () => {
  openWorkspace();
  readIdentity.mockResolvedValue({
    author: { status: "set", name: "Fixture", email: "fixture@example.invalid", nameSource: { ...LOCAL, key: "user.name" }, emailSource: LOCAL },
    signing: { on: false },
    remotes: [{ name: "origin", fetch: [{ host: "example.invalid", transport: "https", credentials: true }], push: [], pushConfigured: false }],
  });
  await mount();
  expect(readIdentity).toHaveBeenCalledWith("/fixture/repo");
  expect(gitMark().textContent).toBe("Configured");
  expect(gitMark().getAttribute("data-state")).toBe("ready");
  expect(gitRow().textContent).toContain("Commits in this workspace are authored as Fixture <fixture@example.invalid>");
  expect(gitRow().textContent).toContain("email from this repository’s config (.git/config)");
  // The address is described, never shown, and a password in it is named.
  expect(gitRow().textContent).toContain("Pushes to example.invalid over HTTPS, with a password or token in the address.");
  expect(calls.some((call) => call.cmd === "connection_git_identity")).toBe(false);
});

it("says when Git would guess the email, and never claims an author while reading or after a failed read", async () => {
  openWorkspace();
  readIdentity.mockResolvedValue({
    author: { status: "fallback", name: "Fixture", email: "fixture@example.invalid", nameSource: { kind: "fallback" }, emailSource: { kind: "fallback" } },
    signing: { on: false }, remotes: null,
  });
  await mount();
  expect(gitMark().textContent).toBe("Not set in Git");
  expect(gitMark().getAttribute("data-state")).toBe("installed");
  expect(gitRow().textContent).toContain("email from the EMAIL variable, or a guess from this computer’s user and host names");
  expect(gitRow().textContent).not.toContain("Pushes to");
  await act(async () => root.unmount()); host.remove();

  readIdentity.mockReturnValue(new Promise(() => {}));
  await mount();
  expect(gitMark().textContent).toBe("Checking…");
  expect(gitRow().textContent).not.toContain("No commit author is set");
  await act(async () => root.unmount()); host.remove();

  readIdentity.mockRejectedValue(new Error("fatal: not a git repository"));
  await mount();
  expect(gitMark().textContent).toBe("Could not read");
  expect(gitMark().getAttribute("data-state")).toBe("unavailable");
  expect(gitRow().textContent).not.toContain("No commit author is set");
  expect(gitRow().textContent).not.toContain("fatal");
});

it("says commits are refused when Git has no author at all", async () => {
  openWorkspace();
  readIdentity.mockResolvedValue({ author: { status: "missing" }, signing: { on: false }, remotes: [] });
  await mount();
  expect(gitMark().textContent).toBe("Not set here");
  expect(gitMark().getAttribute("data-state")).toBe("unavailable");
  expect(gitRow().textContent).toContain("Git will refuse to commit until one is set.");
});

/* PHASE10B §12: managing GitHub accounts. gh is mocked; Glyph only types its
   commands (the staging helper is mocked too) and never runs them. */
const githubRow = () => host.querySelector('[data-setting-key="connection.github"]')!;
/* Coding agents have a "Check again" of their own: look inside the GitHub row. */
const gh = (text: string) => [...githubRow().querySelectorAll("button")].find((b) => b.textContent === text)!;
const field = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const typeInto = async (node: HTMLInputElement, value: string) => { await act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true }));
}); };
const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const ghVersionModern = () => { fake.ghVersion = "gh version 2.92.0 (2026-01-01)"; };

it("remembers the accounts a check listed, with labels, and never asks gh again on its own", async () => {
  ghVersionModern(); await mount();
  await act(async () => gh("Show accounts").click());
  const label = field("Label for fixture-work on github.com");
  await typeInto(label, "Work"); await act(async () => label.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  expect(githubRow().textContent).toContain("Work · fixture-work");
  await act(async () => root.unmount()); host.remove(); calls.length = 0;
  await mount();
  expect(githubRow().textContent).toContain("Work · fixture-work");
  expect(githubRow().textContent).toContain("Last checked");
  expect(gh("Check again")).toBeDefined();
  expect(calls.some((call) => call.cmd === "connection_github_accounts")).toBe(false);
  expect(localStorage.getItem("glyph.github.identity.v1")).not.toMatch(/token/i);
});

it("adds an account with gh's own sign-in, typed and not run, and offers to make the previous account active again", async () => {
  ghVersionModern(); await mount();
  await act(async () => gh("Show accounts").click());
  await act(async () => button("Add an account…").click());
  const form = host.querySelector('form[aria-label="Add a GitHub account"]')!;
  expect(form.textContent).toContain("When it finishes, gh makes the new account its active account for every program on this computer.");
  expect(form.textContent).toContain("nothing runs until you press Return");
  await act(async () => button("Type gh auth login in the terminal…").click()); await settle();
  expect(fake.stage).toHaveBeenCalledWith("gh auth login --hostname github.com");
  expect(githubRow().textContent).toContain("Typed gh auth login --hostname github.com in the terminal, not run.");
  // gh's own sign-in made the new account active for everything.
  fake.accounts = [{ ...fake.accounts[0], active: false }, fake.accounts[1], { host: "github.com", login: "fixture-new", active: true, state: "ok", storage: "keyring" }];
  await act(async () => gh("Check again").click());
  const offer = host.querySelector('[role="group"][aria-label="gh’s active account changed"]')!;
  expect(offer.textContent).toContain("gh’s active account on github.com is now fixture-new.");
  await act(async () => button("Make fixture-personal active again…").click()); await settle();
  expect(fake.stage).toHaveBeenLastCalledWith("gh auth switch --hostname github.com --user fixture-personal");
  expect(host.querySelector('[aria-label="gh’s active account changed"]')).toBeNull();
  // Glyph ran no gh sign-in command itself: every native call is a read.
  expect(calls.map((call) => call.cmd).filter((cmd) => !["connection_cli_info", "connection_github_accounts", "connection_github_active_account"].includes(cmd))).toEqual([]);
});

it("removes an account in Glyph only, offers gh's own sign-out, and does not bring it back on the next check", async () => {
  ghVersionModern(); await mount();
  await act(async () => gh("Show accounts").click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Remove fixture-work on github.com from Glyph"]')!.click());
  const confirm = host.querySelector<HTMLElement>('[role="group"][aria-labelledby]')!;
  expect(document.activeElement).toBe(confirm);
  expect(confirm.textContent).toContain("The GitHub CLI keeps its sign-in, and nothing outside Glyph changes.");
  await act(async () => button("Remove from Glyph").click());
  expect(host.querySelector('[aria-label="GitHub accounts"]')!.textContent).not.toContain("fixture-work");
  expect(githubRow().textContent).toContain("it does not revoke the token on GitHub");
  await act(async () => button("Type gh auth logout in the terminal…").click()); await settle();
  expect(fake.stage).toHaveBeenLastCalledWith("gh auth logout --hostname github.com --user fixture-work");
  await act(async () => gh("Check again").click());
  expect(host.querySelector('[aria-label="GitHub accounts"]')!.textContent).not.toContain("fixture-work");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Use fixture-work on github.com in Glyph again"]')!.click());
  expect(host.querySelector('[aria-label="GitHub accounts"]')!.textContent).toContain("fixture-work");
});

it("says the CLI still has accounts when every one was removed from Glyph", async () => {
  ghVersionModern(); await mount();
  await act(async () => gh("Show accounts").click());
  for (const login of ["fixture-personal", "fixture-work"]) {
    await act(async () => host.querySelector<HTMLButtonElement>(`[aria-label="Remove ${login} on github.com from Glyph"]`)!.click());
    await act(async () => button("Remove from Glyph").click());
  }
  expect(githubRow().textContent).toContain("No accounts are in Glyph. The GitHub CLI still has the ones removed below.");
  expect(githubRow().textContent).not.toContain("No accounts are signed in to the GitHub CLI.");
  fake.accounts = [];
  await act(async () => gh("Check again").click());
  expect(githubRow().textContent).toContain("No accounts are signed in to the GitHub CLI.");
});

it("offers to copy a command it could not type, and refuses a host that is not one", async () => {
  ghVersionModern(); fake.stage.mockRejectedValue(new Error("Focus a verified local terminal first. This tool cannot stage commands into SSH."));
  await mount();
  await act(async () => button("Add an account…").click());
  const hostField = host.querySelector<HTMLInputElement>(".conn-github-host input")!;
  expect(hostField.closest("label")!.textContent).toContain("Host");
  await typeInto(hostField, "github.com; rm -rf ~");
  expect(button("Type gh auth login in the terminal…").disabled).toBe(true);
  await typeInto(hostField, "github.com");
  await act(async () => button("Type gh auth login in the terminal…").click()); await settle();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Focus a verified local terminal first.");
  // Nothing was typed, so no sign-in is waited for.
  const { getAccountStore } = await import("../../connections/accountAssignments");
  expect(getAccountStore().pendingSignIn).toBeNull();
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role="alert"] button')].find((node) => node.textContent === "Copy the command")!.click()); await settle();
  expect(fake.copy).toHaveBeenCalledWith("gh auth login --hostname github.com");
  expect(getAccountStore().pendingSignIn).toEqual({ host: "github.com", previous: expect.any(String), at: expect.any(Number) });
});

it("says a GitHub CLI before 2.40 can use only its active account, and assigns nothing", async () => {
  fake.ghVersion = "gh version 2.39.2 (2023-11-14)"; localStorage.setItem("huskv2.workspaceRoot", "/fixture/work");
  readIdentity.mockReturnValue(new Promise(() => {}));
  await mount();
  await act(async () => gh("Show accounts").click());
  expect(githubRow().textContent).toContain("keeps one account per host. Glyph needs gh 2.40 or later to use a chosen account");
  const select = host.querySelector<HTMLSelectElement>(".conn-github-default select")!;
  expect(select.disabled).toBe(true);
});

it("sets the default account for the open workspace", async () => {
  ghVersionModern(); localStorage.setItem("huskv2.workspaceRoot", "/fixture/work");
  readIdentity.mockReturnValue(new Promise(() => {}));
  await mount();
  await act(async () => gh("Show accounts").click());
  const select = host.querySelector<HTMLSelectElement>(".conn-github-default select")!;
  expect(select.closest("label")!.textContent).toContain("Default for repositories in work");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "fixture-work"); select.dispatchEvent(new Event("change", { bubbles: true })); });
  const { getAccountStore } = await import("../../connections/accountAssignments");
  expect(getAccountStore().defaults).toEqual([{ workspace: "/fixture/work", account: { host: "github.com", login: "fixture-work" }, at: expect.any(Number) }]);
});
