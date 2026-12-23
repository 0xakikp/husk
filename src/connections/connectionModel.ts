import { invoke } from "@tauri-apps/api/core";

/**
 * Connections (Phase 08B): one local view over what Glyph can already use.
 * It owns no credentials and no configuration of its own — keys stay in the
 * keychain through `secrets`, providers in the AI config, MCP servers in the
 * MCP store, and each CLI's sign-in inside that CLI. This module only derives
 * honest states from local facts (src-tauri/src/connections.rs).
 */

export type ConnectionCategory = "coding-agent" | "ai-provider" | "developer-service" | "tool";

/** Never stronger than the evidence: "ready" needs an install and a sign-in
 *  file; validity is only proven by a real request. */
export type ConnectionState = "ready" | "installed" | "authenticated" | "unavailable" | "unknown";

export type CliTool = "claude" | "codex" | "gemini" | "kimi" | "gh" | "git";

export type CliInfo = {
  tool: CliTool;
  installed: boolean;
  path: string | null;
  version: string | null;
  signIn: "found" | "not-found" | "unknown";
};

/** One identity at one service. A service can hold several (for example two
 *  GitHub accounts, one active in `gh`); Glyph never switches them silently. */
export type ConnectionAccount = {
  id: string;
  service: "github";
  host: string;
  login: string;
  source: "gh-cli" | "mcp-token";
  active: boolean;
  state: "ok" | "invalid" | "unknown";
  storage?: string;
};

export type GitHubCliAccount = { host: string; login: string; active: boolean; state: "ok" | "invalid"; storage: string | null };

export type GitIdentity = {
  name: string | null;
  nameScope: string | null;
  email: string | null;
  emailScope: string | null;
  remoteHost: string | null;
  transport: "https" | "ssh" | null;
};

export function cliState(info: CliInfo | null): ConnectionState {
  if (!info) return "unknown";
  if (!info.installed) return "unavailable";
  if (info.signIn === "found") return "ready";
  return "installed";
}

export function stateLabel(state: ConnectionState, info?: CliInfo | null): { label: string; detail: string } {
  switch (state) {
    case "ready": return { label: "Ready", detail: "Installed, and its sign-in file exists. Whether the sign-in is still valid is checked when you send." };
    case "authenticated": return { label: "Signed in", detail: "Reported by the tool itself." };
    case "installed":
      return info?.signIn === "not-found"
        ? { label: "Not signed in", detail: "Installed, but no sign-in was found. Sign in with the tool’s own command." }
        : { label: "Installed", detail: "Installed. Glyph does not read this tool’s sign-in, so it is checked when you send." };
    case "unavailable": return { label: "Not installed", detail: "Not found on your PATH." };
    case "unknown": return { label: "Checking…", detail: "Looking for this tool." };
  }
}

export function githubAccounts(cli: readonly GitHubCliAccount[], mcpToken: boolean): ConnectionAccount[] {
  const accounts: ConnectionAccount[] = cli.map((account) => ({
    id: `gh-cli:${account.host}:${account.login}`,
    service: "github",
    host: account.host,
    login: account.login,
    source: "gh-cli",
    active: account.active,
    state: account.state,
    ...(account.storage ? { storage: account.storage } : {}),
  }));
  if (mcpToken) {
    // The GitHub integration's token belongs to that integration only; its
    // account is not looked up (that would send the token to GitHub).
    accounts.push({ id: "mcp-token:github.com", service: "github", host: "github.com", login: "Integration token", source: "mcp-token", active: false, state: "unknown" });
  }
  return accounts;
}

export function cliInfo(tool: CliTool): Promise<CliInfo> {
  return invoke<CliInfo>("connection_cli_info", { tool });
}

/** Runs `gh auth status`; call only on an explicit user action. */
export function readGitHubAccounts(): Promise<GitHubCliAccount[]> {
  return invoke<GitHubCliAccount[]>("connection_github_accounts");
}

export function readGitIdentity(path: string): Promise<GitIdentity> {
  return invoke<GitIdentity>("connection_git_identity", { path });
}
