import { describe, expect, it } from "vitest";
import { cliState, githubAccounts, stateLabel, type CliInfo } from "./connectionModel";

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
