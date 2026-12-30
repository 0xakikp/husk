import type { EffectiveAccount } from "../connections/accountAssignments";
import type { AccountRef } from "../connections/connectionModel";
import type { ReviewProvider } from "./review";

/* The hosted code review model (PHASE10B §13, §14): a pull request on
   GitHub, a merge request on GitLab. The review workspace reads this model
   and acts on it through an adapter, so a second provider adds an adapter,
   never a second workspace.

   Everything here was read from the provider, so it is untrusted text and
   may be out of date:
   - each read carries when it was made and the account it was made as;
   - a part the provider did not return is `null` ("unavailable"), never an
     empty list, so "no reviews" is never shown for "reviews not read";
   - text loses control and bidirectional formatting characters and is
     bounded; a link is kept only when it is where it claims to be. */

export type PullRequestState = "open" | "closed" | "merged";
export type PullRequestStateFilter = "open" | "draft" | "closed" | "merged" | "all";
export type PullRequestInvolvement = "all" | "authored" | "review-requested" | "assigned";
export type PullRequestFilter = { state: PullRequestStateFilter; involvement: PullRequestInvolvement };
export const DEFAULT_PULL_REQUEST_FILTER: PullRequestFilter = { state: "open", involvement: "all" };

export const STATE_FILTERS: readonly { value: PullRequestStateFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "draft", label: "Draft" },
  { value: "merged", label: "Merged" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];
/** "Me" is the account the list is read as, which the workspace names. */
export const INVOLVEMENT_FILTERS: readonly { value: PullRequestInvolvement; label: string; detail: string }[] = [
  { value: "all", label: "Everyone’s", detail: "Every pull request in the repository" },
  { value: "authored", label: "Created by me", detail: "Opened by the account the list is read as" },
  { value: "review-requested", label: "Needs my review", detail: "A review is requested from the account the list is read as" },
  { value: "assigned", label: "Assigned to me", detail: "Assigned to the account the list is read as" },
];

export type ReviewDecision = "approved" | "changes-requested" | "review-required";
export type PullRequestPerson = { login: string; bot: boolean };
export type PullRequestLabel = { name: string; color: string | null };

export type PullRequestSummary = {
  number: number;
  title: string;
  /** Kept only when it is this pull request's page on the provider. */
  url: string | null;
  state: PullRequestState;
  draft: boolean;
  author: PullRequestPerson | null;
  head: string;
  base: string;
  /** From a fork: the head branch is in `headOwner`'s repository. */
  crossRepository: boolean;
  headOwner: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** Null: the provider reported no decision. */
  decision: ReviewDecision | null;
  labels: PullRequestLabel[];
};

/** One read of the list. `more`: the provider has more than `items`. */
export type PullRequestList = {
  items: PullRequestSummary[];
  more: boolean;
  filter: PullRequestFilter;
  account: EffectiveAccount;
  readAt: number;
};

export type FileChange = "added" | "modified" | "deleted" | "renamed" | "copied" | "changed";
export type PullRequestFile = { path: string; additions: number; deletions: number; change: FileChange | null };
export type PullRequestCommit = { oid: string; headline: string; authors: string[]; committedAt: string | null };
export type ReviewState = "approved" | "changes-requested" | "commented" | "dismissed" | "pending";
export type PullRequestReviewEntry = { author: string | null; state: ReviewState; body: string; submittedAt: string | null; commit: string | null };
export type PullRequestComment = { author: string | null; body: string; createdAt: string | null; url: string | null; minimized: boolean };
export type ReviewRequest = { kind: "user"; login: string } | { kind: "team"; name: string };
export type Mergeable = "mergeable" | "conflicting" | "unknown";
export type MergeStatus = "clean" | "behind" | "blocked" | "dirty" | "draft" | "has-hooks" | "unstable" | "unknown";

/** A bounded list the provider may have cut short: `total` is how many it
 *  says there are, when it says. */
export type Limited<T> = { items: T[]; limited: boolean; total: number | null };

export type PullRequestDetail = PullRequestSummary & {
  body: string;
  bodyLimited: boolean;
  /** The commits the page was read at. A later read with another head means
   *  the pull request changed. */
  headOid: string | null;
  baseOid: string | null;
  additions: number | null;
  deletions: number | null;
  /** How many files the page says it changes, kept when the list of them
   *  is unavailable. */
  changedFiles: number | null;
  mergedAt: string | null;
  closedAt: string | null;
  mergedBy: PullRequestPerson | null;
  assignees: string[];
  milestone: string | null;
  /** Null for each part the provider did not return for this account. */
  files: Limited<PullRequestFile> | null;
  commits: Limited<PullRequestCommit> | null;
  reviewRequests: ReviewRequest[] | null;
  latestReviews: PullRequestReviewEntry[] | null;
  reviews: Limited<PullRequestReviewEntry> | null;
  comments: Limited<PullRequestComment> | null;
  mergeable: Mergeable | null;
  mergeStatus: MergeStatus | null;
  /** The merge method auto-merge will use, when it is on. */
  autoMerge: string | null;
  maintainerCanModify: boolean | null;
  /** Why the parts above are null, in Glyph's words. */
  partial: string | null;
  account: EffectiveAccount;
  readAt: number;
};

export type CheckBucket = "pass" | "fail" | "pending" | "skipping" | "cancel";
export type PullRequestCheck = {
  name: string;
  workflow: string;
  /** The provider's own word for the state, lowercased. */
  state: string;
  bucket: CheckBucket;
  description: string;
  /** Where its details are, on any https host; `linkHost` is shown first. */
  link: string | null;
  linkHost: string | null;
  startedAt: string | null;
  completedAt: string | null;
  /** Null: which checks are required could not be read. */
  required: boolean | null;
};
export type PullRequestChecks = { checks: PullRequestCheck[]; requiredKnown: boolean; readAt: number };

/** GitHub's own words for each bucket, which the bucket already says. */
const BUCKET_STATES: Record<CheckBucket, readonly string[]> = { fail: ["failure", "failed"], pending: ["in progress", "pending", "running"], cancel: ["cancelled"], pass: ["success", "passed"], skipping: ["skipped"] };
/** A check's state when it says more than its bucket (timed out, queued,
 *  action required…), lowercased with spaces; otherwise null. */
export function checkStateDetail(bucket: CheckBucket, state: string): string | null {
  const word = state.toLowerCase().replace(/_/g, " ").trim();
  return word && !BUCKET_STATES[bucket].includes(word) ? word : null;
}

/** The whole change as one unified diff. `limited`: cut short, so the last
 *  file may be incomplete and later files are missing. */
export type PullRequestDiff = { text: string; limited: boolean; headOid: string | null; readAt: number };

export type PullRequestContext = { repoRoot: string; provider: ReviewProvider; account: EffectiveAccount };

// ── Acting on a pull request (PHASE10B §14) ────────────────────────────────

export type MergeMethod = "merge" | "squash" | "rebase";
export const MERGE_METHODS: readonly { value: MergeMethod; label: string; detail: string }[] = [
  { value: "merge", label: "Merge commit", detail: "Its commits join the base branch through a merge commit." },
  { value: "squash", label: "Squash and merge", detail: "Its changes become one commit on the base branch." },
  { value: "rebase", label: "Rebase and merge", detail: "Its commits are added one by one on top of the base branch." },
];

// ── Conversations on the code (PHASE10B §17) ───────────────────────────────

/** LEFT: the base's side of a diff (a removed line). RIGHT: the head's (an
 *  added or unchanged line). */
export type DiffSide = "LEFT" | "RIGHT";
export type ReviewThreadComment = { author: string | null; body: string; createdAt: string | null; url: string | null; minimized: boolean; commit: string | null };
/** A review thread: comments on a line of a file. */
export type ReviewThread = {
  id: string;
  path: string;
  /** The line in the latest changes; null once they no longer have it. */
  line: number | null;
  /** The line in the commit it was written on. */
  originalLine: number | null;
  /** The first line, when it covers several. */
  startLine: number | null;
  side: DiffSide;
  resolved: boolean;
  outdated: boolean;
  resolvedBy: string | null;
  comments: Limited<ReviewThreadComment>;
};
/** `headOid`: the head the conversations' lines refer to, as read. */
export type PullRequestThreads = { threads: ReviewThread[]; limited: boolean; total: number | null; headOid: string | null; readAt: number };
/** A conversation as the person read it: nothing is published if it is not
 *  so when the action runs. */
export type ThreadSeen = { id: string; comments: number; resolved: boolean };
export const threadSeen = (thread: ReviewThread): ThreadSeen => ({ id: thread.id, comments: thread.comments.total ?? thread.comments.items.length, resolved: thread.resolved });
/** A line to comment on, in the changes read at the reviewed head. `text`:
 *  the line as shown, for the person to check. */
export type LineAnchor = { path: string; line: number; side: DiffSide; text: string };
/** Where a conversation is, in words. */
export function threadPlace(thread: Pick<ReviewThread, "path" | "line" | "originalLine" | "startLine" | "side">): string {
  const line = thread.line ?? thread.originalLine;
  if (line === null) return thread.path;
  // A conversation on the old side is on a removed or unchanged line of the
  // base: its number counts the old file's lines, not the new one's.
  const old = thread.side === "LEFT" ? "old " : "";
  return thread.startLine !== null && thread.startLine < line ? `${thread.path}, ${old}lines ${thread.startLine}–${line}` : `${thread.path}, ${old}line ${line}`;
}

/** One action the person confirmed. Text is published exactly as written. */
export type PullRequestAction =
  | { kind: "comment"; body: string }
  | { kind: "approve"; body: string }
  | { kind: "request-changes"; body: string }
  | { kind: "merge"; method: MergeMethod }
  | { kind: "request-reviewers"; reviewers: string[] }
  | { kind: "reply"; thread: ThreadSeen; body: string }
  | { kind: "resolve"; thread: ThreadSeen }
  | { kind: "unresolve"; thread: ThreadSeen }
  | { kind: "line-comment"; path: string; line: number; side: DiffSide; body: string };

export type RepositoryPermission = "admin" | "maintain" | "write" | "triage" | "read";
/** What an account may do in the repository, as the provider says. */
export type RepositoryRules = {
  /** Null: not reported. */
  permission: RepositoryPermission | null;
  /** The merge methods the repository allows. */
  methods: MergeMethod[];
  /** The account's usual method, when the repository allows it. */
  defaultMethod: MergeMethod | null;
  archived: boolean;
  /** The repository's default branch, where a new pull request usually goes. */
  defaultBranch: string | null;
  readAt: number;
};

/** Who publishes, on which pull request, at which head commit. */
export type PullRequestActionTarget = { account: AccountRef; number: number; headOid: string };

/** "published": the provider accepted it. "unknown": it may have been
 *  published, so the workspace reads the pull request again before the
 *  person tries again. `said`: the provider's own words, if any. */
export type PullRequestActionResult = { outcome: "published" | "unknown"; said: string };

/** A new pull request as the person confirmed it (PHASE10B §15): `head` is a
 *  branch already on the provider, in the same repository. */
export type PullRequestProposal = { base: string; head: string; title: string; body: string; draft: boolean };
/** `number`: the new pull request's, when the provider said it. */
export type PullRequestCreated = PullRequestActionResult & { number: number | null };

/** What a provider must supply. The reads publish, approve, merge, check out
 *  and run nothing. `rules` and `act` are optional: without them the
 *  workspace offers no actions. `act` publishes one action the person
 *  confirmed, as the account the confirmation named, and only while the
 *  pull request is open at the head commit they reviewed; it throws when
 *  nothing was published. */
export type PullRequestAdapter = {
  /** "pull request" or "merge request", for the workspace's wording. */
  noun: string;
  list(context: PullRequestContext, filter: PullRequestFilter, limit: number, signal?: AbortSignal): Promise<PullRequestList>;
  load(context: PullRequestContext, number: number, signal?: AbortSignal): Promise<PullRequestDetail>;
  checks(context: PullRequestContext, number: number, signal?: AbortSignal): Promise<PullRequestChecks>;
  diff(context: PullRequestContext, number: number, headOid: string | null, signal?: AbortSignal): Promise<PullRequestDiff>;
  /** The conversations on lines of its code (PHASE10B §17). */
  threads?(context: PullRequestContext, number: number, signal?: AbortSignal): Promise<PullRequestThreads>;
  rules?(context: PullRequestContext, account: AccountRef, signal?: AbortSignal): Promise<RepositoryRules>;
  act?(context: PullRequestContext, target: PullRequestActionTarget, action: PullRequestAction): Promise<PullRequestActionResult>;
  /** Creates one pull request the person confirmed, as `account`; throws
   *  when nothing was created. */
  create?(context: PullRequestContext, account: AccountRef, proposal: PullRequestProposal): Promise<PullRequestCreated>;
  /** The ref the provider keeps each pull request's head under, on the
   *  repository's own remote (PHASE10B §16). */
  checkoutRef?(number: number): string;
};

/** GitHub takes up to 65,536 characters in a comment; the native command
 *  checks the same limits. */
export const BODY_MAX_CHARS = 65_536;
const BODY_MAX_BYTES = 120_000;
export const REVIEWERS_MAX = 15;

/** Why `body` cannot be published, or null. */
export function bodyProblem(body: string, required: boolean): string | null {
  if (body.includes("\u0000")) return "The text has a character GitHub does not take (U+0000). Remove it to continue.";
  const characters = [...body].length;
  if (characters > BODY_MAX_CHARS || new TextEncoder().encode(body).length > BODY_MAX_BYTES) return `The text is longer than GitHub takes in one comment: ${characters.toLocaleString("en-US")} characters of ${BODY_MAX_CHARS.toLocaleString("en-US")}.`;
  if (required && !body.trim()) return "Write something to continue.";
  return null;
}

export const TITLE_MAX_CHARS = 256;

/** Why `title` cannot be a pull request's title, or null. */
export function titleProblem(title: string): string | null {
  const trimmed = title.trim();
  if (!trimmed) return "Give it a title to continue.";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(trimmed)) return "A title is one line, without control characters.";
  const characters = [...trimmed].length;
  return characters > TITLE_MAX_CHARS ? `A title takes up to ${TITLE_MAX_CHARS} characters; this one has ${characters.toLocaleString("en-US")}.` : null;
}

/** A branch name as Git allows one, which can never read as an option; the
 *  native command checks the same. */
export function validBranchName(name: string): boolean {
  return name.length > 0 && name.length <= 255 && !name.startsWith("-") && name !== "@" && !name.endsWith(".")
    && !name.includes("..") && !name.includes("@{")
    && name.split("/").every((part) => part.length > 0 && !part.startsWith(".") && !part.endsWith(".lock"))
    // eslint-disable-next-line no-control-regex
    && !/[\u0000-\u0020\u007f~^:?*[\\]/.test(name);
}

/** The same names the native command takes: a login, or a team as
 *  org/team-slug. */
const REVIEWER = /^[A-Za-z\d][A-Za-z\d._-]{0,99}(?:\/[A-Za-z\d][A-Za-z\d._-]{0,99})?$/;

/** "octo, @team/core" → ["octo", "team/core"], each once; `invalid` is the
 *  first word that is neither, as written. */
export function parseReviewers(text: string): { names: string[]; invalid: string | null } {
  const names: string[] = [];
  for (const word of text.split(/[\s,]+/)) {
    if (!word) continue;
    const name = word.replace(/^@/, "");
    if (!REVIEWER.test(name)) return { names, invalid: word };
    if (!names.some((known) => known.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  return { names, invalid: null };
}

const adapters = new Map<ReviewProvider["kind"], PullRequestAdapter>();
/** Called once by each provider's module. */
export function registerPullRequestAdapter(kind: ReviewProvider["kind"], adapter: PullRequestAdapter): void {
  adapters.set(kind, adapter);
}
/** Null when Glyph has no in-app reviews for the provider (GitLab today). */
export function pullRequestAdapter(provider: ReviewProvider | null): PullRequestAdapter | null {
  return provider && provider.repository && provider.host ? adapters.get(provider.kind) ?? null : null;
}

/** The provider's "merge request" or "pull request", before an adapter exists. */
export function reviewNoun(provider: ReviewProvider | null): string {
  return pullRequestAdapter(provider)?.noun ?? (provider?.kind === "gitlab" ? "merge request" : "pull request");
}

// ── Untrusted provider text ────────────────────────────────────────────────

/* Control characters, zero-width characters and bidirectional formatting:
   they can make a title, a branch or a comment read as something it is not.
   A block keeps its newlines and tabs. */
const HIDDEN_LINE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const HIDDEN_BLOCK = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** One line of provider text, or null when it is not text. */
export function lineText(value: unknown, max = 300): string | null {
  if (typeof value !== "string") return null;
  return value.slice(0, max * 4).replace(/[\t\r\n]+/g, " ").replace(HIDDEN_LINE, "\ufffd").replace(/ {2,}/g, " ").trim().slice(0, max);
}

/** Provider text with its paragraphs, bounded. */
export function blockText(value: unknown, max: number): { text: string; limited: boolean } {
  if (typeof value !== "string") return { text: "", limited: false };
  const text = value.slice(0, max).replace(/\r\n?/g, "\n").replace(HIDDEN_BLOCK, "\ufffd");
  return { text: text.trimEnd(), limited: value.length > max };
}

/** A login as the provider writes it; GitHub writes an app as "app/name". */
export function personLogin(value: unknown): string | null {
  return typeof value === "string" && /^(?:app\/)?[A-Za-z\d](?:[A-Za-z\d._-]{0,98})(?:\[bot\])?$/.test(value) ? value : null;
}

/** An RFC 3339 time, or null. Go's zero time (year 1) means "not set". */
export function isoTime(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && time > 0 ? value : null;
}

/** A count the provider gave, or null. */
export function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** A full object name, or null. */
export function objectName(value: unknown): string | null {
  return typeof value === "string" && /^(?:[a-f\d]{40}|[a-f\d]{64})$/.test(value) ? value : null;
}

/** Any https page without credentials, with the host to show before opening. */
export function externalLink(value: unknown): { url: string; host: string } | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || !url.hostname) return null;
    return { url: url.toString(), host: url.host };
  } catch { return null; }
}

// ── What the workspace says about a read ───────────────────────────────────

/** After this long a read is called out as possibly out of date. */
export const STALE_AFTER_MS = 5 * 60_000;

export function isStale(readAt: number, now: number): boolean {
  return now - readAt >= STALE_AFTER_MS;
}

/** "just now", "4 min ago", "2 h ago", then the date. */
export function readAge(readAt: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - readAt) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(readAt).toISOString().slice(0, 10);
}

/** How long ago the provider says something happened: "3 d ago". */
export function timeAgo(iso: string | null, now: number): string {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const minutes = Math.floor(Math.max(0, now - then) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} d ago`;
  return iso.slice(0, 10);
}

export function stateLabel(summary: Pick<PullRequestSummary, "state" | "draft">): string {
  return summary.state === "merged" ? "Merged" : summary.state === "closed" ? "Closed" : summary.draft ? "Draft" : "Open";
}

export function decisionLabel(decision: ReviewDecision | null): string {
  return decision === "approved" ? "Approved" : decision === "changes-requested" ? "Changes requested" : decision === "review-required" ? "Review required" : "No review decision";
}

export function reviewStateLabel(state: ReviewState): string {
  return state === "approved" ? "Approved" : state === "changes-requested" ? "Requested changes" : state === "commented" ? "Commented" : state === "dismissed" ? "Dismissed" : "Pending";
}

/** What the provider says about merging, without claiming more than it did:
 *  "unknown" stays unknown, and "blocked" does not say by what. */
export function mergeText(detail: Pick<PullRequestDetail, "state" | "draft" | "mergeable" | "mergeStatus">): { tone: "ok" | "warn" | "muted"; text: string } {
  if (detail.state === "merged") return { tone: "muted", text: "Merged." };
  if (detail.state === "closed") return { tone: "muted", text: "Closed without merging." };
  if (detail.mergeable === null && detail.mergeStatus === null) return { tone: "muted", text: "Unavailable: the provider did not report whether this can merge." };
  if (detail.mergeable === "conflicting" || detail.mergeStatus === "dirty") return { tone: "warn", text: "Conflicts with the base branch. They must be resolved before it can merge." };
  if (detail.draft || detail.mergeStatus === "draft") return { tone: "muted", text: "A draft. It cannot merge until it is marked ready for review." };
  switch (detail.mergeStatus) {
    case "blocked": return { tone: "warn", text: "Blocked by the repository’s rules: a required review, a required check or another branch protection rule is not met." };
    case "behind": return { tone: "warn", text: "Behind the base branch, which the repository requires to be up to date before merging." };
    case "unstable": return { tone: "warn", text: "Can merge, but a check that is not required has failed or is still running." };
    case "has-hooks": return { tone: "ok", text: "Can merge. The repository runs its own hooks before merging." };
    case "clean": return { tone: "ok", text: "Can merge: no conflicts, and the repository’s requirements are met." };
    default: return detail.mergeable === "mergeable"
      ? { tone: "muted", text: "No conflicts with the base branch. The provider has not said whether the repository’s requirements are met." }
      : { tone: "muted", text: "The provider has not worked out yet whether this can merge. Refresh in a moment." };
  }
}
