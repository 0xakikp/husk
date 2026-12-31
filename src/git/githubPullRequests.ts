import { invoke } from "@tauri-apps/api/core";
import type { AccountRef } from "../connections/connectionModel";
import { runGitHubCli, type GitHubCliOutput } from "./githubCli";
import {
  blockText, bodyProblem, count, externalLink, isoTime, lineText, objectName, personLogin, registerPullRequestAdapter, titleProblem, validBranchName,
  type CheckBucket, type FileChange, type Limited, type MergeMethod, type MergeStatus, type Mergeable, type PullRequestAction,
  type PullRequestActionResult, type PullRequestActionTarget, type PullRequestAdapter, type PullRequestCreated, type PullRequestProposal,
  type PullRequestCheck, type PullRequestChecks, type PullRequestComment, type PullRequestCommit,
  type PullRequestContext, type PullRequestDetail, type PullRequestDiff, type PullRequestFile,
  type PullRequestFilter, type PullRequestLabel, type PullRequestList, type PullRequestPerson,
  type PullRequestReviewEntry, type PullRequestSummary, type RepositoryPermission, type RepositoryRules,
  type PullRequestThreads, type ReviewDecision, type ReviewRequest, type ReviewState, type ReviewThread, type ReviewThreadComment,
} from "./pullRequests";

/* GitHub pull requests, through the GitHub CLI (PHASE10B §13, §14).

   Every read is one of the read-only commands Glyph's runner allows (pr
   list, view, checks and diff, repo view; PHASE10B §12), names the
   repository with --repo, and runs as the account the workspace shows.
   The conversations on the code are read by a native command with one
   fixed query (§17), as the same account.
   The one way to publish is `act`: one action the person confirmed, sent
   to the native command as typed fields, as the account they confirmed.
   Nothing here checks out or runs anything.

   The JSON shapes are those of gh 2.92.0 (its --help and its source). Each
   field is checked on its own: one that is missing or malformed becomes
   "unavailable", and the rest of the page is still shown. */

const SUMMARY_FIELDS = "number,title,url,state,isDraft,author,headRefName,baseRefName,isCrossRepository,headRepositoryOwner,createdAt,updatedAt,reviewDecision,labels";
const CORE_FIELDS = `${SUMMARY_FIELDS},body,headRefOid,baseRefOid,additions,deletions,changedFiles,closedAt,mergedAt,mergedBy,assignees,milestone,mergeable,mergeStateStatus,maintainerCanModify,autoMergeRequest`;
const SECTION_FIELDS = "files,commits,reviewRequests,latestReviews,reviews,comments";
const CHECK_FIELDS = "name,state,bucket,description,link,workflow,startedAt,completedAt";

/** gh reads the first 100 of each of these. */
const PROVIDER_PAGE = 100;
const BODY_MAX = 40_000;
const COMMENT_MAX = 20_000;
/** As much of a diff as the workspace keeps. The runner itself stops at
 *  256 KiB of output and says so. */
const DIFF_MAX = 1_000_000;
export const MAX_LIST = 300;

type Json = Record<string, unknown>;
const object = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] | null => Array.isArray(value) ? value : null;

function notAborted(signal?: AbortSignal) { if (signal?.aborted) throw new Error("The request was cancelled."); }

function repository(context: PullRequestContext): string {
  const { host, repository: name, kind } = context.provider;
  if (kind !== "github" || !host || !name) throw new Error("Glyph reads pull requests only from GitHub repositories.");
  return `${host}/${name}`;
}

function pullNumber(number: number): string {
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error("That is not a pull request number.");
  return String(number);
}

/** The first line gh wrote, as plain text, for the person to read. */
function ghSaid(output: GitHubCliOutput): string {
  const line = lineText(output.stderr.split("\n").find((text) => text.trim()) ?? "", 240);
  return line ? ` The GitHub CLI said: “${line}”` : "";
}

function failure(output: GitHubCliOutput, context: PullRequestContext, what: string): Error {
  const text = output.stderr;
  if (output.exit_code === 4 || /auth login|authentication|not logged|HTTP 401|bad credentials/i.test(text)) {
    return new Error(context.account.source === "gh-active"
      ? "GitHub needs a sign-in for this repository. Sign in with gh auth login, or choose an account for this repository in Source Control."
      : `GitHub did not accept ${context.account.account?.login ?? "the assigned account"} for this repository. Check that account in Settings → Connections, or choose another in Source Control.`);
  }
  if (/rate limit/i.test(text)) return new Error("GitHub’s rate limit for this account was reached. Nothing was assumed; try again later.");
  if (/HTTP 403|HTTP 404|could not resolve to a (repository|pullrequest)|not found/i.test(text)) {
    return new Error(`GitHub did not show ${what} to this account: it does not exist, or the account cannot see it.${ghSaid(output)}`);
  }
  return new Error(`Glyph could not read ${what} from GitHub. Check the network and this account’s access, then try again.${ghSaid(output)}`);
}

async function gh(args: string[], context: PullRequestContext, signal?: AbortSignal): Promise<GitHubCliOutput> {
  notAborted(signal);
  const account = context.account.source === "gh-active" ? null : context.account.account;
  const output = await runGitHubCli(args, { cwd: context.repoRoot, account, timeoutSecs: 45 });
  notAborted(signal);
  if (output.timed_out || output.exit_code == null) throw new Error("GitHub did not answer in time. Nothing was assumed; try again.");
  return output;
}

function parse(text: string, what: string): unknown {
  try { return JSON.parse(text); }
  catch { throw new Error(`GitHub returned ${what} in a form Glyph cannot read. Nothing was assumed.`); }
}

// ── Fields ─────────────────────────────────────────────────────────────────

function person(value: unknown): PullRequestPerson | null {
  if (!object(value)) return null;
  const login = personLogin(value.login);
  return login ? { login, bot: value.is_bot === true || login.startsWith("app/") } : null;
}

function decision(value: unknown): ReviewDecision | null {
  return value === "APPROVED" ? "approved" : value === "CHANGES_REQUESTED" ? "changes-requested" : value === "REVIEW_REQUIRED" ? "review-required" : null;
}

function labels(value: unknown): PullRequestLabel[] {
  return (list(value) ?? []).slice(0, 30).flatMap((label) => {
    const name = object(label) ? lineText(label.name, 60) : null;
    if (!name) return [];
    const color = object(label) && typeof label.color === "string" && /^[a-f\d]{6}$/i.test(label.color) ? `#${label.color.toLowerCase()}` : null;
    return [{ name, color }];
  });
}

/** This pull request's own page on this repository's host, and nothing else. */
function pageUrl(value: unknown, context: PullRequestContext, number: number): string | null {
  const web = context.provider.webUrl;
  if (typeof value !== "string" || !web) return null;
  try {
    const url = new URL(value);
    const repo = new URL(web);
    if (url.protocol !== "https:" || url.origin !== repo.origin || url.username || url.password || url.search || url.hash || url.pathname !== `${repo.pathname}/pull/${number}`) return null;
    return url.toString();
  } catch { return null; }
}

/** A comment's or a review's place on that page. */
function discussionUrl(value: unknown, page: string | null): string | null {
  if (typeof value !== "string" || !page) return null;
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}` === page && !url.username && !url.password && !url.search && /^#(?:issuecomment-|pullrequestreview-|discussion_r)\d{1,20}$/.test(url.hash) ? url.toString() : null;
  } catch { return null; }
}

/** The fields every row needs. Without them it is not a pull request Glyph
 *  can show, and the whole answer is refused. */
function summary(raw: unknown, context: PullRequestContext): PullRequestSummary {
  const invalid = () => new Error("GitHub returned a pull request Glyph cannot read. Nothing was assumed.");
  if (!object(raw) || !Number.isSafeInteger(raw.number) || Number(raw.number) <= 0) throw invalid();
  const number = Number(raw.number);
  const title = lineText(raw.title, 300);
  const head = lineText(raw.headRefName, 255);
  const base = lineText(raw.baseRefName, 255);
  const state = raw.state === "OPEN" ? "open" : raw.state === "CLOSED" ? "closed" : raw.state === "MERGED" ? "merged" : null;
  if (title === null || !head || !base || !state || typeof raw.isDraft !== "boolean") throw invalid();
  const owner = object(raw.headRepositoryOwner) ? personLogin(raw.headRepositoryOwner.login) : null;
  return {
    number, title, state, head, base,
    url: pageUrl(raw.url, context, number),
    draft: raw.isDraft && state === "open",
    author: person(raw.author),
    crossRepository: raw.isCrossRepository === true,
    headOwner: owner,
    createdAt: isoTime(raw.createdAt),
    updatedAt: isoTime(raw.updatedAt),
    decision: decision(raw.reviewDecision),
    labels: labels(raw.labels),
  };
}

function limited<T>(items: T[], raw: unknown[], total: number | null): Limited<T> {
  return { items, limited: raw.length >= PROVIDER_PAGE || (total !== null && total > items.length), total };
}

const CHANGES: Record<string, FileChange> = { ADDED: "added", MODIFIED: "modified", DELETED: "deleted", RENAMED: "renamed", COPIED: "copied", CHANGED: "changed" };

/** A path as the provider gives it: relative, with no `.`/`..` step. */
function filePath(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > 1024 || /[\u0000-\u001f\u007f]/.test(value) || value.startsWith("/")) return null;
  return value.split("/").some((part) => !part || part === "." || part === "..") ? null : value;
}

function files(value: unknown, total: number | null): Limited<PullRequestFile> | null {
  const rows = list(value);
  if (!rows) return null;
  const items = rows.slice(0, PROVIDER_PAGE).flatMap((row): PullRequestFile[] => {
    const path = object(row) ? filePath(row.path) : null;
    if (!path || !object(row)) return [];
    return [{ path, additions: count(row.additions) ?? 0, deletions: count(row.deletions) ?? 0, change: CHANGES[String(row.changeType)] ?? null }];
  });
  return limited(items, rows, total);
}

function commits(value: unknown): Limited<PullRequestCommit> | null {
  const rows = list(value);
  if (!rows) return null;
  const items = rows.slice(0, PROVIDER_PAGE).flatMap((row): PullRequestCommit[] => {
    const oid = object(row) ? objectName(row.oid) : null;
    if (!oid || !object(row)) return [];
    // A login when the provider links one, else the commit's own name. The
    // address is never kept.
    const authors = (list(row.authors) ?? []).slice(0, 8).flatMap((author) => {
      const name = object(author) ? personLogin(author.login) ?? lineText(author.name, 80) : null;
      return name ? [name] : [];
    });
    return [{ oid, headline: lineText(row.messageHeadline, 300) ?? "", authors, committedAt: isoTime(row.committedDate) }];
  });
  return limited(items, rows, null);
}

const REVIEW_STATES: Record<string, ReviewState> = { APPROVED: "approved", CHANGES_REQUESTED: "changes-requested", COMMENTED: "commented", DISMISSED: "dismissed", PENDING: "pending" };

function reviewEntries(value: unknown): PullRequestReviewEntry[] | null {
  const rows = list(value);
  if (!rows) return null;
  return rows.slice(0, PROVIDER_PAGE).flatMap((row): PullRequestReviewEntry[] => {
    const state = object(row) ? REVIEW_STATES[String(row.state)] : undefined;
    if (!state || !object(row)) return [];
    return [{
      state,
      author: object(row.author) ? personLogin(row.author.login) : null,
      body: blockText(row.body, COMMENT_MAX).text,
      submittedAt: isoTime(row.submittedAt),
      commit: object(row.commit) ? objectName(row.commit.oid) : null,
    }];
  });
}

function comments(value: unknown, page: string | null): Limited<PullRequestComment> | null {
  const rows = list(value);
  if (!rows) return null;
  const items = rows.slice(0, PROVIDER_PAGE).flatMap((row): PullRequestComment[] => {
    if (!object(row)) return [];
    return [{
      author: object(row.author) ? personLogin(row.author.login) : null,
      body: blockText(row.body, COMMENT_MAX).text,
      createdAt: isoTime(row.createdAt),
      url: discussionUrl(row.url, page),
      minimized: row.isMinimized === true,
    }];
  });
  return limited(items, rows, null);
}

function reviewRequests(value: unknown): ReviewRequest[] | null {
  const rows = list(value);
  if (!rows) return null;
  return rows.slice(0, PROVIDER_PAGE).flatMap((row): ReviewRequest[] => {
    if (!object(row)) return [];
    if (row.__typename === "Team") {
      const name = lineText(row.slug, 120) || lineText(row.name, 120);
      return name ? [{ kind: "team", name }] : [];
    }
    const login = personLogin(row.login);
    return login ? [{ kind: "user", login }] : [];
  });
}

const MERGEABLE: Record<string, Mergeable> = { MERGEABLE: "mergeable", CONFLICTING: "conflicting", UNKNOWN: "unknown" };
const MERGE_STATUS: Record<string, MergeStatus> = { CLEAN: "clean", BEHIND: "behind", BLOCKED: "blocked", DIRTY: "dirty", DRAFT: "draft", HAS_HOOKS: "has-hooks", UNSTABLE: "unstable", UNKNOWN: "unknown" };

function detail(raw: unknown, sections: unknown, partial: string | null, context: PullRequestContext, readAt: number): PullRequestDetail {
  const base = summary(raw, context);
  const core = raw as Json;
  const parts = object(sections) ? sections : {};
  const body = blockText(core.body, BODY_MAX);
  const reviews = reviewEntries(parts.reviews);
  return {
    ...base,
    body: body.text,
    bodyLimited: body.limited,
    headOid: objectName(core.headRefOid),
    baseOid: objectName(core.baseRefOid),
    additions: count(core.additions),
    deletions: count(core.deletions),
    changedFiles: count(core.changedFiles),
    mergedAt: isoTime(core.mergedAt),
    closedAt: isoTime(core.closedAt),
    mergedBy: person(core.mergedBy),
    assignees: (list(core.assignees) ?? []).slice(0, 20).flatMap((assignee) => {
      const login = object(assignee) ? personLogin(assignee.login) : null;
      return login ? [login] : [];
    }),
    milestone: object(core.milestone) ? lineText(core.milestone.title, 120) : null,
    files: files(parts.files, count(core.changedFiles)),
    commits: commits(parts.commits),
    reviewRequests: reviewRequests(parts.reviewRequests),
    latestReviews: reviewEntries(parts.latestReviews),
    reviews: reviews && limited(reviews, list(parts.reviews)!, null),
    comments: comments(parts.comments, base.url),
    mergeable: MERGEABLE[String(core.mergeable)] ?? null,
    mergeStatus: MERGE_STATUS[String(core.mergeStateStatus)] ?? null,
    autoMerge: object(core.autoMergeRequest) ? lineText(core.autoMergeRequest.mergeMethod, 20)?.toLowerCase() ?? null : null,
    maintainerCanModify: typeof core.maintainerCanModify === "boolean" ? core.maintainerCanModify : null,
    partial,
    account: context.account,
    readAt,
  };
}

// ── Requests ───────────────────────────────────────────────────────────────

export function listArguments(repo: string, filter: PullRequestFilter, limit: number): string[] {
  const args = ["pr", "list", "--repo", repo, "--state", filter.state === "draft" ? "open" : filter.state, "--limit", String(limit), "--json", SUMMARY_FIELDS];
  if (filter.state === "draft") args.push("--draft");
  if (filter.involvement === "authored") args.push("--author", "@me");
  if (filter.involvement === "assigned") args.push("--assignee", "@me");
  if (filter.involvement === "review-requested") args.push("--search", "review-requested:@me");
  return args;
}

async function listPullRequests(context: PullRequestContext, filter: PullRequestFilter, limit: number, signal?: AbortSignal): Promise<PullRequestList> {
  const repo = repository(context);
  const shown = Math.max(1, Math.min(MAX_LIST, Math.floor(limit)));
  // One more than is shown, to know whether there are more.
  const output = await gh(listArguments(repo, filter, shown + 1), context, signal);
  if (output.exit_code !== 0) throw failure(output, context, "this repository’s pull requests");
  if (output.truncated) throw new Error("GitHub returned more than Glyph reads at once. Narrow the list with a filter.");
  const rows = list(parse(output.stdout || "[]", "the pull requests"));
  if (!rows) throw new Error("GitHub returned the pull requests in a form Glyph cannot read. Nothing was assumed.");
  const items = rows.slice(0, shown).map((row) => summary(row, context));
  // Most recently updated first, whichever order the provider used.
  items.sort((a, b) => (Date.parse(b.updatedAt ?? "") || 0) - (Date.parse(a.updatedAt ?? "") || 0) || b.number - a.number);
  return { items, more: rows.length > shown, filter, account: context.account, readAt: Date.now() };
}

async function loadPullRequest(context: PullRequestContext, number: number, signal?: AbortSignal): Promise<PullRequestDetail> {
  const repo = repository(context);
  const target = pullNumber(number);
  const what = `pull request #${target}`;
  const view = (fields: string) => gh(["pr", "view", target, "--repo", repo, "--json", fields], context, signal);
  const whole = await view(`${CORE_FIELDS},${SECTION_FIELDS}`);
  if (whole.exit_code === 0 && !whole.truncated) {
    const raw = parse(whole.stdout, what);
    return checked(detail(raw, raw, null, context, Date.now()), number);
  }
  // The whole page failed or was too long. Read the page itself; its files,
  // commits, reviews and comments are then unavailable, not empty.
  const core = await view(CORE_FIELDS);
  if (core.exit_code !== 0) throw failure(core, context, what);
  if (core.truncated) throw new Error("GitHub returned more than Glyph reads at once for this pull request. Open it on GitHub instead.");
  // The page itself was readable, so this is not about access to it: a
  // provider limit, a timeout or a field this server lacks. gh's own words
  // say which; Glyph does not guess.
  const partial = whole.truncated
    ? "This pull request’s files, commits, reviews and comments are more than Glyph reads at once, so they are shown as unavailable."
    : `GitHub did not return this pull request’s files, commits, reviews and comments, so they are shown as unavailable.${ghSaid(whole)}`;
  return checked(detail(parse(core.stdout, what), null, partial, context, Date.now()), number);
}

/** The answer must be the pull request that was asked for. */
function checked(result: PullRequestDetail, number: number): PullRequestDetail {
  if (result.number !== number) throw new Error("GitHub answered with another pull request than the one asked for. Nothing was shown.");
  return result;
}

const BUCKETS: readonly CheckBucket[] = ["pass", "fail", "pending", "skipping", "cancel"];
const checkKey = (name: string, workflow: string) => `${workflow}\0${name}`;

function checkRows(text: string): PullRequestCheck[] {
  const rows = list(parse(text || "[]", "the checks"));
  if (!rows || rows.length > 1000) throw new Error("GitHub returned the checks in a form Glyph cannot read. Nothing was assumed.");
  return rows.map((row): PullRequestCheck => {
    const bucket = object(row) ? BUCKETS.find((value) => value === row.bucket) : undefined;
    const name = object(row) ? lineText(row.name, 200) : null;
    if (!object(row) || !bucket || !name) throw new Error("GitHub returned a check Glyph cannot read. Nothing was assumed.");
    const link = externalLink(row.link);
    return {
      name, bucket,
      workflow: lineText(row.workflow, 200) ?? "",
      state: (lineText(row.state, 40) ?? "").toLowerCase().replace(/_/g, " "),
      description: lineText(row.description, 400) ?? "",
      link: link?.url ?? null,
      linkHost: link?.host ?? null,
      startedAt: isoTime(row.startedAt),
      completedAt: isoTime(row.completedAt),
      required: null,
    };
  });
}

/** gh fails with this, and no output, for a pull request without checks. */
const noChecks = (output: GitHubCliOutput, required: boolean) =>
  output.exit_code !== 0 && !output.stdout.trim() && (required ? /^no required checks reported\b/i : /^no checks reported\b/i).test(output.stderr.trim());

async function loadChecks(context: PullRequestContext, number: number, signal?: AbortSignal): Promise<PullRequestChecks> {
  const repo = repository(context);
  const target = pullNumber(number);
  const command = ["pr", "checks", target, "--repo", repo, "--json", CHECK_FIELDS];
  const all = await gh(command, context, signal);
  if (noChecks(all, false)) return { checks: [], requiredKnown: true, readAt: Date.now() };
  // 8: checks pending; 1: a check failed. With --json gh still writes them.
  if (![0, 1, 8].includes(all.exit_code!) || !all.stdout.trim()) throw failure(all, context, `the checks of pull request #${target}`);
  if (all.truncated) throw new Error("This pull request has more checks than Glyph reads at once. View them on GitHub.");
  const checks = checkRows(all.stdout);
  // Which of them the base branch requires. A failure here leaves that
  // unknown; it never marks a check as not required.
  let required: Set<string> | null = null;
  try {
    const output = await gh([...command, "--required"], context, signal);
    if (noChecks(output, true)) required = new Set();
    else if ([0, 1, 8].includes(output.exit_code!) && output.stdout.trim() && !output.truncated) required = new Set(checkRows(output.stdout).map((check) => checkKey(check.name, check.workflow)));
  } catch { notAborted(signal); }
  return {
    checks: checks.map((check) => ({ ...check, required: required ? required.has(checkKey(check.name, check.workflow)) : null })),
    requiredKnown: required !== null,
    readAt: Date.now(),
  };
}

async function loadDiff(context: PullRequestContext, number: number, headOid: string | null, signal?: AbortSignal): Promise<PullRequestDiff> {
  const repo = repository(context);
  const target = pullNumber(number);
  const output = await gh(["pr", "diff", target, "--repo", repo, "--color", "never"], context, signal);
  if (output.exit_code !== 0) throw failure(output, context, `the changes of pull request #${target}`);
  // gh pr diff reads the head as it is now, and the page was read at
  // headOid: the head is read again afterwards, so a newer head's changes are
  // never shown as headOid's (Phase 12 audit).
  if (headOid) {
    const now = await gh(["pr", "view", target, "--repo", repo, "--json", "headRefOid"], context, signal);
    if (now.exit_code !== 0) throw failure(now, context, `the head of pull request #${target}`);
    const after = parse(now.stdout, "the pull request");
    if (!object(after) || objectName(after.headRefOid) !== headOid) {
      throw new Error(`Pull request #${target} changed while Glyph read its changes, so they are not shown as the ones you read. Refresh to read it again.`);
    }
  }
  const text = output.stdout.replace(/\r\n/g, "\n");
  return { text: text.slice(0, DIFF_MAX), limited: output.truncated || text.length > DIFF_MAX, headOid, readAt: Date.now() };
}

// ── Conversations on the code (PHASE10B §17) ───────────────────────────────

/** GitHub's node ids: `PRRT_…`, or the older base64. */
const NODE_ID = /^[A-Za-z\d_=+/-]{1,200}$/;
const lineNumber = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 10_000_000 ? value : null;

function threadComments(value: unknown, total: number | null, page: string | null): Limited<ReviewThreadComment> | null {
  const rows = list(value);
  if (!rows) return null;
  const items = rows.slice(0, PROVIDER_PAGE).flatMap((row): ReviewThreadComment[] => {
    if (!object(row)) return [];
    return [{
      author: object(row.author) ? personLogin(row.author.login) : null,
      body: blockText(row.body, COMMENT_MAX).text,
      createdAt: isoTime(row.createdAt),
      url: discussionUrl(row.url, page),
      minimized: row.isMinimized === true,
      commit: object(row.originalCommit) ? objectName(row.originalCommit.oid) : null,
    }];
  });
  return limited(items, rows, total);
}

/** A thread Glyph can name exactly, or null: without its id, file and side
 *  it could be neither placed nor answered. */
function reviewThread(row: unknown, page: string | null): ReviewThread | null {
  if (!object(row)) return null;
  const id = typeof row.id === "string" && NODE_ID.test(row.id) ? row.id : null;
  const path = filePath(row.path);
  const side = row.diffSide === "LEFT" || row.diffSide === "RIGHT" ? row.diffSide : null;
  const comments = object(row.comments) ? threadComments(row.comments.nodes, count(row.comments.totalCount), page) : null;
  if (!id || !path || !side || !comments) return null;
  return {
    id, path, side, comments,
    line: lineNumber(row.line),
    originalLine: lineNumber(row.originalLine),
    startLine: lineNumber(row.startLine),
    resolved: row.isResolved === true,
    outdated: row.isOutdated === true,
    resolvedBy: object(row.resolvedBy) ? personLogin(row.resolvedBy.login) : null,
  };
}

/** Called only from here, as `connection_gh_pr_act` is. */
async function readThreads(request: { account: AccountRef | null; host: string; repository: string; number: number }): Promise<GitHubCliOutput> {
  try {
    return await invoke<GitHubCliOutput>("connection_gh_pr_threads", { request: { ...request, account: request.account ? { host: request.account.host, login: request.account.login } : null } });
  } catch (error) {
    throw new Error(typeof error === "string" && error ? error : error instanceof Error && error.message ? error.message : "Glyph could not run the GitHub CLI. Nothing was read.");
  }
}

async function loadThreads(context: PullRequestContext, number: number, signal?: AbortSignal): Promise<PullRequestThreads> {
  repository(context);
  const target = pullNumber(number);
  const what = `the conversations on pull request #${target}`;
  notAborted(signal);
  const account = context.account.source === "gh-active" ? null : context.account.account;
  const output = await readThreads({ account, host: context.provider.host!, repository: context.provider.repository!, number });
  notAborted(signal);
  if (output.timed_out || output.exit_code == null) throw new Error("GitHub did not answer in time. Nothing was assumed; try again.");
  if (output.exit_code !== 0) throw failure(output, context, what);
  if (output.truncated) throw new Error("The conversations on this pull request are more than Glyph reads at once. Open it on GitHub to read them.");
  const data = parse(output.stdout, what);
  const pull = object(data) && object(data.data) && object(data.data.repository) && object(data.data.repository.pullRequest) ? data.data.repository.pullRequest : null;
  const threads = pull && object(pull.reviewThreads) ? pull.reviewThreads : null;
  const rows = threads ? list(threads.nodes) : null;
  if (!pull || !threads || !rows) throw new Error(`GitHub returned ${what} in a form Glyph cannot read. Nothing was assumed.`);
  if (pull.number !== number) throw new Error("GitHub answered with another pull request than the one asked for. Nothing was shown.");
  const page = context.provider.webUrl ? pageUrl(`${context.provider.webUrl}/pull/${number}`, context, number) : null;
  const shown = rows.slice(0, PROVIDER_PAGE).map((row) => reviewThread(row, page)).filter((thread): thread is ReviewThread => thread !== null);
  const total = count(threads.totalCount);
  return { threads: shown, limited: rows.length >= PROVIDER_PAGE || (total !== null && total > shown.length), total, headOid: objectName(pull.headRefOid), readAt: Date.now() };
}

// ── Acting (PHASE10B §14) ──────────────────────────────────────────────────

const RULE_FIELDS = "viewerPermission,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed,viewerDefaultMergeMethod,isArchived,defaultBranchRef";

function permission(value: unknown): RepositoryPermission | null {
  return value === "ADMIN" ? "admin" : value === "MAINTAIN" ? "maintain" : value === "WRITE" ? "write" : value === "TRIAGE" ? "triage" : value === "READ" ? "read" : null;
}

function mergeMethod(value: unknown): MergeMethod | null {
  return value === "MERGE" ? "merge" : value === "SQUASH" ? "squash" : value === "REBASE" ? "rebase" : null;
}

/** What `account` may do in the repository: read as that account, so the
 *  permission is its own. */
async function loadRules(context: PullRequestContext, account: AccountRef, signal?: AbortSignal): Promise<RepositoryRules> {
  const name = repository(context);
  if (account.host !== context.provider.host) throw new Error("That account is on another host than this repository.");
  notAborted(signal);
  const output = await runGitHubCli(["repo", "view", name, "--json", RULE_FIELDS], { cwd: context.repoRoot, account, timeoutSecs: 45 });
  notAborted(signal);
  if (output.timed_out || output.exit_code == null) throw new Error("GitHub did not answer in time. Nothing was assumed; try again.");
  if (output.exit_code !== 0) {
    throw new Error(output.exit_code === 4 || /HTTP 401|bad credentials|auth login/i.test(output.stderr)
      ? `GitHub did not accept ${account.login} for this repository. Check that account in Settings → Connections, or choose another in Source Control.`
      : `Glyph could not read what ${account.login} may do in this repository.${ghSaid(output)}`);
  }
  const data = parse(output.stdout, "this repository");
  if (!object(data)) throw new Error("GitHub returned this repository in a form Glyph cannot read. Nothing was assumed.");
  const methods = ([["merge", data.mergeCommitAllowed], ["squash", data.squashMergeAllowed], ["rebase", data.rebaseMergeAllowed]] as const)
    .filter(([, allowed]) => allowed === true).map(([method]) => method);
  const usual = mergeMethod(data.viewerDefaultMergeMethod);
  const defaultBranch = object(data.defaultBranchRef) && typeof data.defaultBranchRef.name === "string" && validBranchName(data.defaultBranchRef.name) ? data.defaultBranchRef.name : null;
  return { permission: permission(data.viewerPermission), methods, defaultMethod: usual && methods.includes(usual) ? usual : null, archived: data.isArchived === true, defaultBranch, readAt: Date.now() };
}

/** One action as the native command takes it: typed fields, never gh
 *  arguments. It reads the pull request again as the same account and
 *  publishes nothing unless it is still open at `headOid`; its refusals
 *  come back as errors in Glyph's words. Called only from here, so only the
 *  main window's grant includes it (windowCommands.test.ts). */
async function actOnPullRequest(request: { account: AccountRef; repository: string; number: number; headOid: string; action: PullRequestAction }): Promise<GitHubCliOutput> {
  try {
    return await invoke<GitHubCliOutput>("connection_gh_pr_act", { request: { ...request, account: { host: request.account.host, login: request.account.login } } });
  } catch (error) {
    throw new Error(typeof error === "string" && error ? error : error instanceof Error && error.message ? error.message : "Glyph could not run the GitHub CLI. Nothing was published.");
  }
}

/** A server error or a broken connection can come after GitHub acted: Go's
 *  HTTP client (gh) reports a dropped connection as EOF, an HTTP/2 GOAWAY or
 *  lost connection, or a deadline exceeded (Phase 12 audit). */
const UNCERTAIN = /HTTP 5\d\d|timed? ?out|connection reset|\bEOF\b|broken pipe|http2:|GOAWAY|stream error|deadline exceeded|request canceled|closed network connection|server closed|connection (?:lost|aborted|closed)/i;

async function act(context: PullRequestContext, target: PullRequestActionTarget, action: PullRequestAction): Promise<PullRequestActionResult> {
  const { kind, host, repository: name } = context.provider;
  if (kind !== "github" || !host || !name || target.account.host !== host) throw new Error("Glyph publishes only to this repository on its own GitHub host. Nothing was published.");
  pullNumber(target.number);
  if (!objectName(target.headOid)) throw new Error("Glyph did not read this pull request’s head commit, so it cannot make sure it publishes on what you reviewed. Nothing was published.");
  const output = await actOnPullRequest({ account: target.account, repository: name, number: target.number, headOid: target.headOid, action });
  const said = ghSaid(output).trim();
  if (output.timed_out || output.exit_code == null) return { outcome: "unknown", said };
  if (output.exit_code !== 0) {
    if (UNCERTAIN.test(output.stderr)) return { outcome: "unknown", said };
    throw new Error(`GitHub did not accept it, so nothing was published.${ghSaid(output)}`);
  }
  return { outcome: "published", said };
}

// ── Creating (PHASE10B §15) ────────────────────────────────────────────────

/** Called only from here, as `connection_gh_pr_act` is. */
async function createOnGitHub(request: { account: AccountRef; repository: string } & PullRequestProposal): Promise<GitHubCliOutput> {
  try {
    return await invoke<GitHubCliOutput>("connection_gh_pr_create", { request: { ...request, account: { host: request.account.host, login: request.account.login } } });
  } catch (error) {
    throw new Error(typeof error === "string" && error ? error : error instanceof Error && error.message ? error.message : "Glyph could not run the GitHub CLI. Nothing was created.");
  }
}

async function create(context: PullRequestContext, account: AccountRef, proposal: PullRequestProposal): Promise<PullRequestCreated> {
  const { kind, host, repository: name } = context.provider;
  if (kind !== "github" || !host || !name || account.host !== host) throw new Error("Glyph creates pull requests only in this repository on its own GitHub host. Nothing was created.");
  if (!validBranchName(proposal.base) || !validBranchName(proposal.head) || proposal.base === proposal.head) throw new Error("Glyph cannot name those branches exactly. Nothing was created.");
  const problem = titleProblem(proposal.title) ?? bodyProblem(proposal.body, false);
  if (problem) throw new Error(`${problem} Nothing was created.`);
  const output = await createOnGitHub({ account, repository: name, ...proposal, title: proposal.title.trim() });
  const said = ghSaid(output).trim();
  if (output.timed_out || output.exit_code == null) return { outcome: "unknown", said, number: null };
  if (output.exit_code !== 0) {
    if (UNCERTAIN.test(output.stderr)) return { outcome: "unknown", said, number: null };
    throw new Error(`GitHub did not accept it, so nothing was created.${ghSaid(output)}`);
  }
  // gh prints the new pull request's address; its number is the last part.
  const prefix = `https://${host}/${name}/pull/`.toLowerCase();
  const address = output.stdout.split("\n").map((line) => line.trim()).find((line) => line.toLowerCase().startsWith(prefix));
  const tail = address?.slice(prefix.length) ?? "";
  return { outcome: "published", said, number: /^\d{1,10}$/.test(tail) ? Number(tail) : null };
}

export const githubPullRequests: PullRequestAdapter = {
  noun: "pull request",
  list: listPullRequests,
  load: loadPullRequest,
  checks: loadChecks,
  diff: loadDiff,
  threads: loadThreads,
  rules: loadRules,
  act,
  create,
  // GitHub keeps every pull request's head here, forks' included.
  checkoutRef: (number) => `refs/pull/${pullNumber(number)}/head`,
};

registerPullRequestAdapter("github", githubPullRequests);
