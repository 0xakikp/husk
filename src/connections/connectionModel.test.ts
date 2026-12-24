import { describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
import {
  accountKey, accountName, cliState, ghVersion, githubAccounts, readActiveGitHubAccount, sameAccount, stateLabel, supportsChosenAccounts,
  validGitHubHost, validGitHubLogin, type CliInfo,
} from "./connectionModel";

const info = (patch: Partial<CliInfo>): CliInfo => ({ tool: "codex", installed: true, path: "/usr/local/bin/codex", version: "codex 1.0", signIn: "unknown", ...patch });

describe("connection states never claim more than the evidence", () => {
  it("maps local facts to states", () => {
    expect(cliState(null)).toBe("unknown");
    expect(cliState(info({ installed: false }))).toBe("unavailable");
    expect(cliState(info({ signIn: "found" }))).toBe("ready");
    expect(cliState(info({ signIn: "not-found" }))).toBe("installed");
    expect(cliState(info({ signIn: "unknown" }))).toBe("installed");
  });

  it("says validity is checked on send, not claimed", () => {
    expect(stateLabel("ready").detail).toContain("checked when you send");
    expect(stateLabel("installed", info({ signIn: "not-found" })).label).toBe("Not signed in");
    expect(stateLabel("installed", info({ signIn: "unknown" })).detail).toContain("does not read");
  });

  it("keeps several GitHub accounts and never invents an account for the integration token", () => {
    const accounts = githubAccounts([
      { host: "github.com", login: "octo-cat", active: true, state: "ok", storage: "keyring" },
      { host: "github.com", login: "work-user", active: false, state: "ok", storage: null },
    ], true);
    expect(accounts.map((account) => account.login)).toEqual(["octo-cat", "work-user", "Integration token"]);
    expect(accounts.filter((account) => account.active)).toHaveLength(1);
    expect(accounts[2]).toMatchObject({ source: "mcp-token", state: "unknown" });
  });
});

describe("GitHub accounts, named the way the native runner names them", () => {
  it("accepts hosts and logins gh records, and nothing that could be read as an option", () => {
    for (const host of ["github.com", "ghe.example.invalid", "ghe.example.invalid:8443", "a-b.example.invalid"]) expect(validGitHubHost(host)).toBe(true);
    for (const host of ["", "GitHub.com", "-github.com", "github.com.", "github..com", "github.com:", "github.com:123456", "host/path", "user@github.com", "a b"]) expect(validGitHubHost(host)).toBe(false);
    for (const login of ["fixture-octocat", "Fixture_Work", "fixture.server", "0"]) expect(validGitHubLogin(login)).toBe(true);
    for (const login of ["", "-user", "--user", ".user", "a b", "user;x", "x".repeat(101)]) expect(validGitHubLogin(login)).toBe(false);
  });

  it("compares logins without case, and labels accounts when a label is set", () => {
    expect(sameAccount({ host: "github.com", login: "Fixture-Work" }, { host: "github.com", login: "fixture-work" })).toBe(true);
    expect(sameAccount({ host: "github.com", login: "fixture-work" }, { host: "ghe.example.invalid", login: "fixture-work" })).toBe(false);
    expect(sameAccount(null, { host: "github.com", login: "fixture-work" })).toBe(false);
    expect(accountKey({ host: "github.com", login: "Fixture-Work" })).toBe("github.com/fixture-work");
    const known = [{ host: "github.com", login: "fixture-work", label: "Work", seen: { active: false, state: "ok" as const, storage: null, at: 0 }, inGh: true }];
    expect(accountName({ host: "github.com", login: "fixture-work" }, known)).toBe("Work (fixture-work)");
    expect(accountName({ host: "github.com", login: "fixture-personal" }, known)).toBe("fixture-personal");
  });

  it("needs gh 2.40 or later to use a chosen account", () => {
    expect(ghVersion("gh version 2.40.1 (2023-12-13)")).toEqual([2, 40, 1]);
    expect(supportsChosenAccounts("gh version 2.40.0 (2023-12-07)")).toBe(true);
    expect(supportsChosenAccounts("gh version 3.0.0")).toBe(true);
    expect(supportsChosenAccounts("gh version 2.39.2 (2023-11-14)")).toBe(false);
    expect(supportsChosenAccounts(null)).toBe(false);
    expect(supportsChosenAccounts("gh version unknown")).toBe(false);
  });

  it("reads gh's active account through its own local command (mocked)", async () => {
    mock.invoke.mockResolvedValue({ host: "github.com", login: "fixture-personal", envToken: null });
    expect(await readActiveGitHubAccount("github.com")).toEqual({ host: "github.com", login: "fixture-personal", envToken: null });
    expect(mock.invoke).toHaveBeenCalledWith("connection_github_active_account", { host: "github.com" });
  });
});
