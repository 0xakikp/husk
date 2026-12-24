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

/* The Git Identity Manager (PHASE10B §12). Accounts live in the GitHub CLI's
   own store; Glyph remembers which ones it has seen there, a label for each,
   and which repositories and workspaces use them. It never holds a token. */

/** One account in gh's store, as Glyph names it. */
export type AccountRef = { host: string; login: string };

/** A GitHub account Glyph knows: seen in gh's store at a check the person
 *  asked for, with an optional label ("Work", "Personal"). */
export type GitHubAccount = AccountRef & {
  label?: string;
  /** What gh reported at the last check that listed it. */
  seen: { active: boolean; state: "ok" | "invalid"; storage: string | null; at: number };
  /** False when the most recent check no longer listed it. */
  inGh: boolean;
};

/** gh's active account for a host, read from gh's own configuration (no
 *  network). `envToken` names a token variable in the environment Glyph
 *  started with, which gh uses instead; its value is never read here. */
export type ActiveGitHubAccount = { host: string; login: string | null; envToken: string | null };

/** The same rules as the native runner (connections.rs). */
export const validGitHubHost = (host: string) => /^(?=.{1,253}(?::\d{1,5})?$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::\d{1,5})?$/.test(host);
export const validGitHubLogin = (login: string) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(login);

/** GitHub logins are case-insensitive. */
export const sameAccount = (left: AccountRef | null | undefined, right: AccountRef | null | undefined): boolean =>
  Boolean(left && right && left.host === right.host && left.login.toLowerCase() === right.login.toLowerCase());

export const accountKey = (account: AccountRef) => `${account.host}/${account.login.toLowerCase()}`;

/** "Work (fixture-work)", or the login alone without a label. */
export function accountName(account: AccountRef, known: readonly GitHubAccount[] = []): string {
  const label = known.find((candidate) => sameAccount(candidate, account))?.label;
  return label ? `${label} (${account.login})` : account.login;
}

/** `gh version 2.40.0 (2023-12-07)` → [2, 40, 0]. */
export function ghVersion(text: string | null | undefined): [number, number, number] | null {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text ?? "");
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** gh 2.40 added several accounts per host and `gh auth token --user`,
 *  which choosing an account needs. Unknown is not supported. */
export function supportsChosenAccounts(version: string | null | undefined): boolean {
  const parsed = ghVersion(version);
  return Boolean(parsed && (parsed[0] > 2 || (parsed[0] === 2 && parsed[1] >= 40)));
}

/** Reads gh's active account for `host` locally; never contacts GitHub. */
export function readActiveGitHubAccount(host: string): Promise<ActiveGitHubAccount> {
  return invoke<ActiveGitHubAccount>("connection_github_active_account", { host });
}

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
