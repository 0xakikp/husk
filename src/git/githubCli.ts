import { invoke } from "@tauri-apps/api/core";
import { accountName, readActiveGitHubAccount, type AccountRef } from "../connections/connectionModel";
import { accountSourceText, effectiveAccount, getAccountStore, type EffectiveAccount } from "../connections/accountAssignments";
import { readRepositoryKey } from "./repositoryIdentities";

/* Every gh command Glyph runs for itself goes through here (PHASE10B §12):
   review status and checks, issues, the CLI check. The native runner
   (connection_gh_run) runs only read-only commands. With an account it reads
   that account's token from gh's own store and gives it to that one gh
   process; the token never comes back here. Without one, gh makes its own
   choice, as in a terminal. The commands that publish,
   connection_gh_pr_act and connection_gh_pr_create, and the fixed
   conversation read, connection_gh_pr_threads, are called only by the pull
   request adapter (githubPullRequests.ts), so only the main window can reach
   them. */

export type GitHubCliOutput = {
  stdout: string;
  stderr: string;
  exit_code: number | null;
  timed_out: boolean;
  truncated: boolean;
  /** The account it ran as; null when gh chose. */
  account: AccountRef | null;
};

/** The account Glyph's GitHub requests for the repository at `cwd` use on
 *  `host` (by default the host of the repository's GitHub remote). A
 *  repository Git cannot read is an error: an assignment is never skipped
 *  because it could not be looked up. */
export async function repositoryRequestAccount(cwd: string, host?: string | null): Promise<EffectiveAccount> {
  const key = await readRepositoryKey(cwd);
  const on = host ?? key?.remote.host ?? "github.com";
  const effective = effectiveAccount(key, on, null, getAccountStore());
  if (effective.account) return effective;
  // Unassigned, gh chooses, and a token in the environment Glyph started in
  // comes before gh's active account (the runner passes it on only then), so
  // the line names it (Phase 12 audit). gh still chooses.
  const active = await readActiveGitHubAccount(on).catch(() => null);
  return active?.envToken ? { ...effective, envToken: active.envToken } : effective;
}

/** Runs one gh command as `account`, or as gh chooses. Arguments are a
 *  list, never a shell line. Errors from the runner are Glyph's own words. */
export async function runGitHubCli(args: readonly string[], options: { cwd: string | null; account: AccountRef | null; timeoutSecs?: number }): Promise<GitHubCliOutput> {
  const account = options.account ? { host: options.account.host, login: options.account.login } : null;
  try {
    return await invoke<GitHubCliOutput>("connection_gh_run", { args: [...args], cwd: options.cwd, account, timeoutSecs: options.timeoutSecs ?? null });
  } catch (error) {
    throw new Error(typeof error === "string" && error ? error : error instanceof Error && error.message ? error.message : "Glyph could not run the GitHub CLI. Nothing was sent to GitHub.");
  }
}

/** "fixture-work, assigned to this repository" or "gh’s active account,
 *  not assigned", for a line that says which account a request uses. */
export function requestAccountText(effective: EffectiveAccount): string {
  if (!effective.account) return effective.envToken ? accountSourceText(effective) : "gh’s active account, not assigned";
  return `${accountName(effective.account, getAccountStore().accounts)}, ${accountSourceText(effective)}`;
}
