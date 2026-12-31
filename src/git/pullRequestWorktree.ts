import { invoke } from "@tauri-apps/api/core";
import { runGit } from "./client";
import { listWorktrees, worktreeLocation, type WorktreeEntry } from "./worktrees";
import { TRUST_CHANGED } from "../lsp/native";
import { recordTimelineEvent } from "../timeline/store";
import type { PullRequestAdapter, PullRequestContext } from "./pullRequests";

/* Checking a pull request out in its own worktree (PHASE10B §16), to read
   and test it apart from the person's own work. Glyph runs nothing from it:
   - Git's hooks are off for every step. A repository may point
     core.hooksPath at a tracked folder (husky does), and the pull request
     can change what is in it; with hooks on, its post-checkout and
     reference-transaction scripts would run.
   - No fsmonitor command and no submodules either.
   - The head fetched must be the one the person read, or nothing is
     checked out.
   - The folder is taken out of language-server trust before any of its
     files exist, so a trusted folder above it does not let a server (which
     can run build scripts) start there.
   Opening a terminal there is the person's choice, and starts their shell
   as any folder does. Later Git commands there, Source Control's included,
   run with hooks on, so the done note says so. */

/** Options for every Git step here: Git runs nothing from the pull request. */
export const ISOLATED = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "submodule.recurse=false"] as const;

const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const REMOTE = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const STEP = { mutation: true, timeout: 120 };
const short = (oid: string) => oid.slice(0, 8);

export type CheckoutPlan = {
  number: number;
  /** The head the person read: the one checked out, or nothing. */
  headOid: string;
  remote: string;
  /** Where the provider keeps the head, and where Glyph fetches it to. */
  source: string;
  target: string;
  folder: string;
  path: string;
  repoRoot: string;
};

/** Fetching a pull request's head to Glyph's own ref, nothing more. */
export type HeadFetch = Pick<CheckoutPlan, "number" | "headOid" | "remote" | "source" | "target"> & { repoRoot: string };

/** What fetching the head would do, or why Glyph will not. Reads nothing. */
export function planHeadFetch(adapter: PullRequestAdapter, context: PullRequestContext, number: number, headOid: string | null, what = "check out what you reviewed"): HeadFetch {
  if (!adapter.checkoutRef) throw new Error("Glyph cannot fetch this provider’s requests.");
  if (!headOid || !OID.test(headOid)) throw new Error(`Glyph did not read this pull request’s head commit, so it cannot ${what}. Read it again.`);
  const remote = context.provider.remote;
  if (!remote || !REMOTE.test(remote) || remote.includes("..")) throw new Error("Glyph cannot name this repository’s remote exactly, so it fetches nothing.");
  return { number, headOid, remote, source: adapter.checkoutRef(number), target: `refs/glyph/pull/${number}`, repoRoot: context.repoRoot };
}

/** Fetches the head to refs/glyph/pull/N, with nothing from it run, and
 *  checks it is the one read. `nothing` ends each refusal. */
export async function fetchPullRequestHead(fetch: HeadFetch, nothing = "Nothing was checked out."): Promise<void> {
  const cwd = fetch.repoRoot;
  try {
    await runGit([...ISOLATED, "fetch", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "--", fetch.remote, `+${fetch.source}:${fetch.target}`], cwd, STEP);
  } catch (error) {
    throw new Error(`Git could not fetch #${fetch.number} from ${fetch.remote}. ${nothing}${said(error)}`);
  }
  const fetched = (await runGit(["rev-parse", "--verify", "--quiet", "--end-of-options", `${fetch.target}^{commit}`], cwd, { acceptedExitCodes: [1] })).trim();
  if (fetched !== fetch.headOid) {
    throw new Error(fetched
      ? `#${fetch.number}’s head is now ${short(fetched)}, not ${short(fetch.headOid)}, the one you read. ${nothing} Read it again, then review the new changes.`
      : `Git did not get #${fetch.number}’s head from ${fetch.remote}. ${nothing}`);
  }
}

/** What a checkout would do, or why there is none. Reads only local Git. */
export async function planCheckout(adapter: PullRequestAdapter, context: PullRequestContext, number: number, headOid: string | null): Promise<CheckoutPlan> {
  if (!adapter.checkoutRef) throw new Error("Glyph cannot check out this provider’s requests.");
  const { remote, source, headOid: head } = planHeadFetch(adapter, context, number, headOid);
  const entries = await listWorktrees(context.repoRoot);
  const main = entries.find((entry) => entry.main);
  if (!main) throw new Error("Git did not list this repository’s main worktree.");
  const folder = `pull-${number}`;
  const path = worktreeLocation(main.path, folder);
  const existing = entries.find((entry) => entry.path === path);
  if (existing) throw new Error(`#${number} is already checked out in ${folder}${existing.head ? `, at ${short(existing.head)}` : ""}. Remove that worktree in Source Control’s Worktrees to check it out again.`);
  return { number, headOid: head, remote, source, target: `refs/glyph/pull/${number}`, folder, path, repoRoot: main.path };
}

/** Never trust the folder through a trusted folder above it. Called only
 *  from here, so only the main window can reach the command. */
async function excludeFromTrust(folder: string): Promise<void> {
  await invoke<string>("lsp_trust_exclude", { folder });
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TRUST_CHANGED));
}

const said = (error: unknown) => error instanceof Error && error.message ? ` Git said: ${error.message.split("\n")[0]!.slice(0, 300)}` : "";

/** Fetches the head, checks it is the one read, and checks it out in its own
 *  worktree, detached. Throws, with nothing left checked out, otherwise. */
export async function checkOutPullRequest(plan: CheckoutPlan): Promise<WorktreeEntry> {
  const cwd = plan.repoRoot;
  await fetchPullRequestHead(plan);
  // The folder, with none of its files yet.
  await runGit([...ISOLATED, "worktree", "add", "--detach", "--no-checkout", "--", plan.path, plan.headOid], cwd, STEP);
  const removeIt = () => runGit([...ISOLATED, "worktree", "remove", "--force", "--", plan.path], cwd, STEP).then(() => undefined, () => undefined);
  try {
    await excludeFromTrust(plan.path);
  } catch (error) {
    await removeIt();
    throw new Error(`Glyph could not keep language servers out of the new folder, so it removed it. Nothing was checked out.${error instanceof Error && error.message ? ` ${error.message}` : ""}`);
  }
  try {
    await runGit([...ISOLATED, "checkout", "--force", "--detach", plan.headOid], plan.path, STEP);
  } catch (error) {
    await removeIt();
    throw new Error(`Git could not check out #${plan.number}, so Glyph removed the new folder. Nothing was checked out.${said(error)}`);
  }
  const added = (await listWorktrees(cwd)).find((entry) => entry.path === plan.path);
  if (!added) throw new Error("Git did not list the new worktree. Refresh Source Control’s Worktrees.");
  void recordTimelineEvent("git", `Pull request #${plan.number} checked out in ${plan.folder} at ${short(plan.headOid)}`, undefined, { workspaceRoot: cwd });
  return added;
}
