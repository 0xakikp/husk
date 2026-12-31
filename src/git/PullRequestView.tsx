import { useEffect, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, GitMergeIcon, GitPullRequestClosedIcon, GitPullRequestDraftIcon, GitPullRequestIcon, Refresh01Icon } from "@hugeicons/core-free-icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { displayEntryName } from "../explorer/entryNames";
import { GitDiffView, type DiffLineNotes } from "./GitDiffView";
import { splitDiffFiles, type DiffFileSection } from "./diffFiles";
import { diffLines } from "./patches";
import {
  checkStateDetail, decisionLabel, isStale, mergeText, readAge, reviewStateLabel, stateLabel, threadPlace, timeAgo,
  type CheckBucket, type PullRequestAdapter, type PullRequestCheck, type PullRequestContext, type PullRequestDetail, type PullRequestSummary,
  type LineAnchor, type PullRequestThreads, type ReviewThread,
} from "./pullRequests";
import type { ProviderRead } from "./useProviderRead";
import { requestAccountText } from "./githubCli";
import { useProviderRead } from "./useProviderRead";
import { MERGEABLE_STATES, PullRequestComposer, type ComposerIntent } from "./PullRequestComposer";
import { PullRequestCheckout } from "./PullRequestCheckout";
import { fetchPullRequestHead, planHeadFetch } from "./pullRequestWorktree";
import { requestAiReview } from "./aiReviewRequests";
import type { PullRequestCommentDraft } from "./pullRequestRequests";
import { usePrefs } from "../settings/preferences";

/* One pull request (PHASE10B §13). Its page is read when it is opened; its
   checks and its changes are read when their tab is first shown, and each
   part says when it was read. If a later read finds another head commit,
   the views read before it say they are out of date. Comments, reviews,
   review requests and merging go through the composer (§14), which
   publishes only what the person confirmed. */

type Tab = "overview" | "files" | "commits" | "checks" | "discussion";
const TABS: readonly { value: Tab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "files", label: "Files" },
  { value: "commits", label: "Commits" },
  { value: "checks", label: "Checks" },
  { value: "discussion", label: "Discussion" },
];
const BUCKET_ORDER: Record<CheckBucket, number> = { fail: 0, pending: 1, cancel: 2, pass: 3, skipping: 4 };
const BUCKET_LABEL: Record<CheckBucket, string> = { fail: "Failed", pending: "Running", cancel: "Cancelled", pass: "Passed", skipping: "Skipped" };
const MAX_SHOWN_DIFF_FILES = 300;

export type PullRequestViewProps = {
  adapter: PullRequestAdapter;
  context: PullRequestContext;
  number: number;
  repositoryKey: string;
  /** The branch checked out in this folder, to say when it is this one. */
  localBranch: string;
  /** Its row in the list, if it is listed: the header shows it while the
   *  page is read, and when the page cannot be read. */
  listed?: PullRequestSummary | null;
  now: number;
  onBack: () => void;
  /** Something was published, or may have been: rows in the list may have
   *  changed. */
  onChanged?: () => void;
  /** A finding from the AI review of this pull request's head, to draft as
   *  a comment on its line (PHASE10B §18), and that the view took it. */
  draftComment?: (PullRequestCommentDraft & { id: number }) | null;
  onDraftTaken?: () => void;
};

/** The line a finding names in these changes, where a comment would go: a
 *  new-side line of its file, or null when the changes have no such line. */
export function findingAnchor(sections: readonly DiffFileSection[], path: string, line: number): LineAnchor | null {
  const file = sections.find((section) => section.path === path && !section.binary);
  const found = file ? diffLines(file.text).find((row) => (row.kind === "addition" || row.kind === "context") && row.newLine === line) : undefined;
  return found ? { path, side: "RIGHT", line, text: found.text.slice(1) } : null;
}

const short = (oid: string | null) => oid ? oid.slice(0, 8) : "unknown";
/** How many files the pull request changes: its list's count, or the one
 *  the page gave when the list is unavailable. */
const fileTotal = (detail: PullRequestDetail): number | null => detail.files ? detail.files.total ?? detail.files.items.length : detail.changedFiles;
const filesText = (total: number) => `${total} ${total === 1 ? "file" : "files"}`;

export function StateMark({ summary }: { summary: Pick<PullRequestSummary, "state" | "draft"> }) {
  const label = stateLabel(summary);
  const icon = summary.state === "merged" ? GitMergeIcon : summary.state === "closed" ? GitPullRequestClosedIcon : summary.draft ? GitPullRequestDraftIcon : GitPullRequestIcon;
  return <span className="pr-state" data-state={label.toLowerCase()}><HugeiconsIcon icon={icon} size={13} aria-hidden="true" /><span>{label}</span></span>;
}

function ReadLine({ readAt, now, loading, what }: { readAt: number; now: number; loading: boolean; what: string }) {
  const stale = isStale(readAt, now);
  return <p className="pr-read" data-stale={stale}>{what} read {readAge(readAt, now)}{stale ? ". It may be out of date." : ""}{loading ? " · reading again…" : ""}</p>;
}

function Problem({ error, hasData, what, retry }: { error: string; hasData: boolean; what: string; retry: () => void }) {
  return <div className="pr-problem" role="alert">
    <p>{hasData ? `Could not read ${what} again, so what is shown is an earlier read. ` : ""}{error}</p>
    <button type="button" className="pr-button" onClick={retry}>Try again</button>
  </div>;
}

export function PullRequestView({ adapter, context, number, repositoryKey, localBranch, listed = null, now, onBack, onChanged, draftComment = null, onDraftTaken }: PullRequestViewProps) {
  const [tab, setTab] = useState<Tab>("overview");
  const [seen, setSeen] = useState<ReadonlySet<Tab>>(() => new Set(["overview"]));
  const [layout, setLayout] = useState<"unified" | "split">("unified");
  const [openError, setOpenError] = useState<string | null>(null);
  const [intent, setIntent] = useState<ComposerIntent | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Checking it out in its own folder (PHASE10B §16).
  const [checkingOut, setCheckingOut] = useState(false);
  // An AI review of the head that was read (PHASE10B §18).
  const aiEnabled = usePrefs().aiEnabled === true;
  const [aiFetch, setAiFetch] = useState<{ state: "idle" | "fetching" } | { state: "error"; message: string }>({ state: "idle" });
  // Why a finding from that review was not drafted as a comment.
  const [draftProblem, setDraftProblem] = useState<string | null>(null);
  const draftTaken = useRef(0);
  const key = `${repositoryKey}\0${number}`;
  const page = useProviderRead(key, (signal) => adapter.load(context, number, signal));
  const detail = page.data;
  // What the header shows: the page once read, else its row in the list.
  const heading: PullRequestSummary | null = detail ?? (listed?.number === number ? listed : null);
  const checks = useProviderRead(seen.has("checks") || seen.has("overview") ? `${key}\0checks` : null, (signal) => adapter.checks(context, number, signal));
  const diff = useProviderRead(seen.has("files") && detail ? `${key}\0diff` : null, (signal) => adapter.diff(context, number, detail?.headOid ?? null, signal));
  // The conversations on the code (PHASE10B §17), for Discussion and Files.
  const wantsThreads = !!adapter.threads && (seen.has("discussion") || seen.has("files"));
  const threads = useProviderRead(wantsThreads && detail ? `${key}\0threads` : null, (signal) => adapter.threads!(context, number, signal));
  const tabs = useRef<HTMLDivElement>(null);

  const choose = (next: Tab) => {
    setTab(next);
    setSeen((previous) => previous.has(next) ? previous : new Set([...previous, next]));
  };
  const moveTab = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((item) => item.value === tab);
    const next = event.key === "ArrowRight" ? TABS[(index + 1) % TABS.length] : event.key === "ArrowLeft" ? TABS[(index + TABS.length - 1) % TABS.length] : event.key === "Home" ? TABS[0] : event.key === "End" ? TABS[TABS.length - 1] : null;
    if (!next) return;
    event.preventDefault();
    choose(next.value);
    tabs.current?.querySelector<HTMLButtonElement>(`[data-tab="${next.value}"]`)?.focus();
  };
  const refresh = () => {
    page.refresh();
    if (seen.has("checks") || seen.has("overview")) checks.refresh();
    if (seen.has("files")) diff.refresh();
    if (wantsThreads) threads.refresh();
  };
  const browse = async (url: string | null) => {
    if (!url) return;
    setOpenError(null);
    try { await openUrl(url); }
    catch { setOpenError("Could not open your browser. Try again."); }
  };
  // Actions are offered on an open pull request, by a provider that has them.
  const canAct = !!(adapter.act && adapter.rules) && detail?.state === "open";
  const compose = (next: ComposerIntent) => { setNotice(null); setDraftProblem(null); setCheckingOut(false); setIntent(next); };
  const canCheckOut = !!adapter.checkoutRef && detail?.state === "open";
  // What the person reviewed: the changes, at the head they were read at,
  // or else the page as it was read.
  const reviewedHead = diff.data?.headOid ?? detail?.headOid ?? null;
  const canAiReview = aiEnabled && !!adapter.checkoutRef && !!detail && !!reviewedHead;
  /** Fetch exactly the head that was read, then open it in Source Control's
   *  AI review, which sends nothing until the person presses Review with AI. */
  const reviewWithAi = async () => {
    if (!detail) return;
    setNotice(null);
    setAiFetch({ state: "fetching" });
    try {
      const fetch = planHeadFetch(adapter, context, number, reviewedHead, "review what you read");
      await fetchPullRequestHead(fetch, "Nothing was sent.");
      requestAiReview({ kind: "pull", number, head: fetch.headOid, base: `refs/remotes/${fetch.remote}/${detail.base}` });
      setAiFetch({ state: "idle" });
    } catch (error) {
      setAiFetch({ state: "error", message: error instanceof Error ? error.message : "Glyph could not fetch this pull request’s head. Nothing was sent." });
    }
  };

  const files = useMemo(() => diff.data ? splitDiffFiles(diff.data.text, MAX_SHOWN_DIFF_FILES) : null, [diff.data]);
  /* A finding from the AI review of this head (PHASE10B §18) becomes a
     comment on its line once the changes are read, only when they were read
     at the head reviewed and show that line. The person edits and confirms
     it as any comment; otherwise nothing is drafted, with the reason. */
  useEffect(() => {
    if (!draftComment || draftTaken.current === draftComment.id) return;
    if (!seen.has("files")) { choose("files"); return; }
    if (detail ? !diff.data && !diff.error : !page.error) return;
    draftTaken.current = draftComment.id;
    onDraftTaken?.();
    setTab("files");
    const refuse = (why: string) => { setDraftProblem(`${why} Nothing was drafted; the finding stays in the AI review.`); };
    if (!detail || !diff.data || !files) return refuse(`Glyph could not read #${number}’s changes.`);
    if (!canAct) return refuse(`Comments cannot be published on #${number} here.`);
    if (diff.data.headOid !== draftComment.head) return refuse(`The AI review was of #${number} at ${short(draftComment.head)}, and its changes here were read at ${short(diff.data.headOid)}. Review the new head with AI.`);
    const anchor = findingAnchor(files.files, draftComment.path, draftComment.line);
    if (!anchor) return refuse(`${draftComment.path}, line ${draftComment.line} is not in #${number}’s changes as GitHub shows them, and GitHub takes comments only there.`);
    compose({ mode: "line", anchor, draft: draftComment.text });
    // choose and compose are rebuilt on every render; what they read is listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftComment, seen, detail, page.error, diff.data, diff.error, files, canAct, number]);
  // Conversations go under their lines only when they and the changes were
  // read at one head: then a line number names the same line in both.
  const linesMatch = !!(threads.data?.headOid && diff.data?.headOid && threads.data.headOid === diff.data.headOid);
  const anchored = useMemo(() => {
    const map = new Map<string, ReviewThread[]>();
    if (!linesMatch || !threads.data) return map;
    for (const thread of threads.data.threads) {
      if (thread.line === null || thread.outdated) continue;
      const at = `${thread.path}\0${thread.side}\0${thread.line}`;
      map.set(at, [...(map.get(at) ?? []), thread]);
    }
    return map;
  }, [linesMatch, threads.data]);
  const lineNotes = (path: string): DiffLineNotes | undefined => (anchored.size || canAct) ? {
    at: (side, line) => anchored.get(`${path}\0${side}\0${line}`)?.map((thread) => <Conversation key={thread.id} thread={thread} now={now} onCompose={canAct ? compose : null} inline />) ?? null,
    // A new comment names the head these changes were read at.
    onComment: canAct && diff.data?.headOid ? (side, line, text) => compose({ mode: "line", anchor: { path, side, line, text } }) : undefined,
  } : undefined;
  // The changes were read at another head than the page now shows.
  const diffBehind = !!(diff.data && detail?.headOid && diff.data.headOid && diff.data.headOid !== detail.headOid);
  const counts = checks.data ? checks.data.checks.reduce((sum, check) => ({ ...sum, [check.bucket]: (sum[check.bucket] ?? 0) + 1 }), {} as Partial<Record<CheckBucket, number>>) : null;
  const sortedChecks = useMemo(() => checks.data ? [...checks.data.checks].sort((a, b) => BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket] || Number(b.required === true) - Number(a.required === true) || a.name.localeCompare(b.name)) : [], [checks.data]);
  const tabCount = (value: Tab): string => {
    if (!detail) return "";
    if (value === "files") return fileTotal(detail)?.toString() ?? "";
    if (value === "commits") return detail.commits ? `${detail.commits.items.length}${detail.commits.limited ? "+" : ""}` : "";
    if (value === "checks") return counts?.fail ? `${counts.fail} failed` : checks.data ? `${checks.data.checks.length}` : "";
    if (value === "discussion") return detail.comments && detail.reviews ? `${detail.comments.items.length + detail.reviews.items.filter((review) => review.body).length + (threads.data?.threads.length ?? 0)}` : "";
    return "";
  };

  return <article className="pr-view" aria-label={`Pull request #${number}`} aria-busy={page.loading}>
    <header className="pr-view-header">
      <button type="button" className="pr-icon-button pr-back" onClick={onBack} aria-label="Back to the list" title="Back to the list"><HugeiconsIcon icon={ArrowLeft01Icon} size={15} /></button>
      <div className="pr-view-title">
        <h3><span className="pr-number">#{number}</span> {heading ? heading.title || "(no title)" : page.loading ? "Reading…" : "Unavailable"}</h3>
        {heading && <p className="pr-view-meta">
          <StateMark summary={heading} />
          <span>{heading.author?.login ?? "unknown author"}{heading.createdAt ? ` opened ${timeAgo(heading.createdAt, now)}` : ""}</span>
          <span className="pr-branches"><code title={heading.head}>{heading.crossRepository && heading.headOwner ? `${heading.headOwner}:` : ""}{heading.head}</code><span aria-hidden="true">→</span><span className="sr-only">into</span><code title={heading.base}>{heading.base}</code></span>
          {!heading.crossRepository && heading.head === localBranch && <span className="pr-here" title="The branch checked out in this folder">this branch</span>}
        </p>}
      </div>
      <div className="pr-header-actions">
        <button type="button" className="pr-icon-button" onClick={refresh} disabled={page.loading} aria-label="Read this pull request again" title="Read again"><HugeiconsIcon icon={Refresh01Icon} size={15} /></button>
        {canAct && <button type="button" className="pr-button" aria-expanded={intent?.mode === "write"} onClick={() => compose({ mode: "write" })} title="Comment, approve or request changes: you confirm before anything is published">Review…</button>}
        {canAiReview && <button type="button" className="pr-button" onClick={() => { void reviewWithAi(); }} disabled={aiFetch.state === "fetching"} title={`Fetch #${number} at the head you read, ${short(reviewedHead!)}, then review it with AI in Source Control: nothing is sent until you press Review with AI there`}>{aiFetch.state === "fetching" ? "Fetching…" : "Review with AI…"}</button>}
        {canCheckOut && <button type="button" className="pr-button" aria-expanded={checkingOut} onClick={() => { setNotice(null); setIntent(null); setCheckingOut(true); }} title="Check it out in its own folder, at the head you read: nothing from it runs">Check out…</button>}
        {heading?.url && <button type="button" className="pr-button" onClick={() => { void browse(heading.url); }} title={heading.url}>Open on GitHub ↗</button>}
      </div>
    </header>

    {page.error && <Problem error={page.error} hasData={!!detail} what="this pull request" retry={page.refresh} />}
    {openError && <p className="pr-problem" role="alert">{openError}</p>}
    {!detail ? (page.loading ? <p className="pr-note" role="status">Reading pull request #{number} from GitHub…</p> : null) : <>
      <div className="pr-tabs" role="tablist" aria-label="Pull request" ref={tabs} onKeyDown={moveTab}>
        {TABS.map((item) => <button key={item.value} type="button" role="tab" id={`pr-tab-${item.value}`} data-tab={item.value} aria-selected={tab === item.value} aria-controls={`pr-panel-${item.value}`} tabIndex={tab === item.value ? 0 : -1} onClick={() => choose(item.value)}>
          {item.label}{tabCount(item.value) && <span className="pr-tab-count" data-alert={item.value === "checks" && !!counts?.fail}>{tabCount(item.value)}</span>}
        </button>)}
      </div>
      <div className="pr-panel" role="tabpanel" id={`pr-panel-${tab}`} aria-labelledby={`pr-tab-${tab}`} tabIndex={0}>
        {tab === "overview" && <Overview detail={detail} now={now} loading={page.loading} checks={checks.data?.checks ?? null} checksError={checks.error} counts={counts} onChecks={() => choose("checks")} onCompose={canAct ? compose : null} />}
        {tab === "files" && <div className="pr-files">
          {diffBehind && <p className="pr-problem" role="status">These changes were read at {short(diff.data!.headOid)}; the pull request is now at {short(detail.headOid)}. Read them again to see its latest changes.</p>}
          {threads.data && diff.data && !linesMatch && threads.data.threads.length > 0 && <p className="pr-note" role="status">The conversations were read at {short(threads.data.headOid)} and these changes at {short(diff.data.headOid)}, so they are not shown on lines here. Read the pull request again, or see them in Discussion.</p>}
          {diff.error && <Problem error={diff.error} hasData={!!diff.data} what="the changes" retry={diff.refresh} />}
          {diff.loading && !diff.data && <p className="pr-note" role="status">Reading the changes from GitHub…</p>}
          {diff.data && files && <>
            <div className="pr-files-bar">
              <ReadLine readAt={diff.data.readAt} now={now} loading={diff.loading} what="Changes" />
              <div className="pr-segments" role="radiogroup" aria-label="Layout">
                <button type="button" role="radio" aria-checked={layout === "unified"} onClick={() => setLayout("unified")}>Unified</button>
                <button type="button" role="radio" aria-checked={layout === "split"} onClick={() => setLayout("split")}>Side by side</button>
              </div>
            </div>
            {(diff.data.limited || files.limited) && <p className="pr-problem" role="status">{diff.data.limited ? "The changes are more than Glyph reads at once, so the last file shown may be incomplete and later files are missing." : `Glyph shows the first ${MAX_SHOWN_DIFF_FILES} files.`} Open the pull request on GitHub for all of them.</p>}
            {files.files.length === 0 ? <p className="pr-note">{diff.data.text.trim() ? "These changes are in a form Glyph does not show." : "This pull request changes no files."}</p>
              : <ul className="pr-file-list">{files.files.map((file, index) => <li key={`${index}:${file.path}`}>
                  <details open={files.files.length <= 12 || undefined}>
                    <summary>
                      <span className="pr-file-kind" data-kind={file.kind}>{file.kind === "added" ? "A" : file.kind === "deleted" ? "D" : file.kind === "renamed" ? "R" : file.kind === "copied" ? "C" : "M"}</span>
                      <span className="pr-file-path" title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}>{file.oldPath ? `${displayEntryName(file.oldPath)} → ` : ""}{displayEntryName(file.path)}</span>
                      <span className="pr-file-counts" aria-label={`${file.additions} added lines, ${file.deletions} removed lines`}><span>+{file.additions}</span><span>−{file.deletions}</span></span>
                    </summary>
                    {file.binary ? <p className="pr-note">A binary file. Glyph does not show its contents.</p> : <GitDiffView text={file.text} title={`Changes to ${displayEntryName(file.path)}`} layout={layout} lineNotes={lineNotes(file.path)} />}
                  </details>
                </li>)}</ul>}
          </>}
          {detail.files && !diff.data && diff.error && <FileSummary detail={detail} />}
        </div>}
        {tab === "commits" && <div className="pr-commits">
          <ReadLine readAt={detail.readAt} now={now} loading={page.loading} what="Commits" />
          {!detail.commits ? <p className="pr-note">{detail.partial ?? "GitHub did not return this pull request’s commits."}</p>
            : detail.commits.items.length === 0 ? <p className="pr-note">No commits.</p>
            : <ol className="pr-commit-list">{detail.commits.items.map((commit) => <li key={commit.oid}>
                <code title={commit.oid}>{commit.oid.slice(0, 8)}</code>
                <span className="pr-commit-headline">{commit.headline || "(no message)"}</span>
                <span className="pr-commit-meta">{commit.authors.join(", ") || "unknown author"}{commit.committedAt ? ` · ${timeAgo(commit.committedAt, now)}` : ""}{commit.oid === detail.headOid ? " · head" : ""}</span>
              </li>)}</ol>}
          {detail.commits?.limited && <p className="pr-note">GitHub returned the first {detail.commits.items.length} commits. Open the pull request on GitHub for the rest.</p>}
        </div>}
        {tab === "checks" && <div className="pr-checks">
          {checks.error && <Problem error={checks.error} hasData={!!checks.data} what="the checks" retry={checks.refresh} />}
          {checks.loading && !checks.data && <p className="pr-note" role="status">Reading the checks from GitHub…</p>}
          {checks.data && <>
            <ReadLine readAt={checks.data.readAt} now={now} loading={checks.loading} what="Checks" />
            {!checks.data.requiredKnown && <p className="pr-note">Glyph could not read which checks the base branch requires, so none is marked required.</p>}
            {sortedChecks.length === 0 ? <p className="pr-note">No checks were reported for this pull request’s latest commit.</p>
              : <ul className="pr-check-list">{sortedChecks.map((check, index) => <CheckRow key={`${index}:${check.workflow}:${check.name}`} check={check} now={now} onOpen={browse} />)}</ul>}
          </>}
        </div>}
        {tab === "discussion" && <Discussion detail={detail} now={now} onCompose={canAct ? compose : null} threads={adapter.threads ? threads : null} />}
      </div>
      {notice && <p className="pr-done" role="status">{notice}</p>}
      {aiFetch.state === "error" && <p className="pr-problem" role="alert">{aiFetch.message}</p>}
      {draftProblem && <p className="pr-problem" role="alert">{draftProblem}</p>}
      {checkingOut && canCheckOut && <PullRequestCheckout adapter={adapter} context={context} number={number} headOid={reviewedHead} onClose={() => setCheckingOut(false)} />}
      <PullRequestComposer adapter={adapter} context={context} detail={detail} draftKey={`${context.repoRoot}\0${context.provider.host}/${context.provider.repository}\0${number}`}
        headOid={reviewedHead} changesRead={!!diff.data?.headOid} intent={canAct ? intent : null} onIntent={setIntent}
        onDone={(note) => { setNotice(note); refresh(); onChanged?.(); }} />
      <footer className="pr-view-footer">
        <span>Read as {requestAccountText(detail.account)}.</span>
        <span>{adapter.act ? "Glyph publishes only what you confirm, as the account it names before you do." : "Glyph reads this pull request and publishes nothing: comments, reviews and merging happen on GitHub."}</span>
      </footer>
    </>}
  </article>;
}

/** The changed files the page listed, when the changes themselves could not
 *  be read (GitHub refuses a diff that is too large). */
function FileSummary({ detail }: { detail: PullRequestDetail }) {
  if (!detail.files) return null;
  return <section className="pr-file-summary" aria-label="Changed files">
    <h4>Changed files{detail.files.limited ? ` (the first ${detail.files.items.length}${detail.files.total ? ` of ${detail.files.total}` : ""})` : ""}</h4>
    <ul className="pr-file-list">{detail.files.items.map((file) => <li key={file.path}><span className="pr-file-kind" data-kind={file.change ?? "modified"}>{file.change === "added" ? "A" : file.change === "deleted" ? "D" : file.change === "renamed" ? "R" : file.change === "copied" ? "C" : "M"}</span><span className="pr-file-path" title={file.path}>{displayEntryName(file.path)}</span><span className="pr-file-counts" aria-label={`${file.additions} added lines, ${file.deletions} removed lines`}><span>+{file.additions}</span><span>−{file.deletions}</span></span></li>)}</ul>
  </section>;
}

function Overview({ detail, now, loading, checks, checksError, counts, onChecks, onCompose }: { detail: PullRequestDetail; now: number; loading: boolean; checks: PullRequestCheck[] | null; checksError: string | null; counts: Partial<Record<CheckBucket, number>> | null; onChecks: () => void; onCompose: ((intent: ComposerIntent) => void) | null }) {
  const merge = mergeText(detail);
  const latest = detail.latestReviews?.filter((review) => review.state !== "pending" && review.state !== "commented") ?? null;
  const requiredFailing = checks?.filter((check) => check.required && check.bucket === "fail").length ?? 0;
  return <div className="pr-overview">
    <ReadLine readAt={detail.readAt} now={now} loading={loading} what="Pull request" />
    {detail.partial && <p className="pr-problem" role="status">{detail.partial}</p>}
    <dl className="pr-facts">
      <div><dt>Merge</dt><dd data-tone={merge.tone}>{merge.text}{detail.autoMerge ? ` Auto-merge is on (${detail.autoMerge}).` : ""}
        {onCompose && !detail.draft && detail.mergeStatus && MERGEABLE_STATES.has(detail.mergeStatus) && <button type="button" className="pr-link-button pr-act" onClick={() => onCompose({ mode: "merge" })}>Merge…</button>}</dd></div>
      <div><dt>Review</dt><dd>{decisionLabel(detail.decision)}{latest && latest.length ? ` · ${latest.map((review) => `${review.author ?? "someone"}: ${reviewStateLabel(review.state).toLowerCase()}`).join(", ")}` : ""}</dd></div>
      <div><dt>Requested</dt><dd>{detail.reviewRequests === null ? "Unavailable" : detail.reviewRequests.length ? detail.reviewRequests.map((request) => request.kind === "team" ? `team ${request.name}` : request.login).join(", ") : "No review requested"}
        {onCompose && <button type="button" className="pr-link-button pr-act" onClick={() => onCompose({ mode: "reviewers" })}>Request…</button>}</dd></div>
      <div><dt>Checks</dt><dd>{checksError && !checks ? "Unavailable: could not be read." : !checks ? "Reading…" : !checks.length ? "None reported" : <button type="button" className="pr-link-button" onClick={onChecks}>
        {[counts?.fail && `${counts.fail} failed`, counts?.pending && `${counts.pending} running`, counts?.pass && `${counts.pass} passed`, counts?.skipping && `${counts.skipping} skipped`, counts?.cancel && `${counts.cancel} cancelled`].filter(Boolean).join(" · ")}{requiredFailing ? ` · ${requiredFailing} required failing` : ""}
      </button>}</dd></div>
      <div><dt>Changes</dt><dd>{fileTotal(detail) === null ? "Unavailable" : filesText(fileTotal(detail)!)}{detail.additions !== null && detail.deletions !== null ? <> · <span className="pr-plus">+{detail.additions}</span> <span className="pr-minus">−{detail.deletions}</span></> : ""}</dd></div>
      <div><dt>Head</dt><dd><code title={detail.headOid ?? undefined}>{short(detail.headOid)}</code>{detail.crossRepository ? ` · from ${detail.headOwner ?? "a fork"}${detail.maintainerCanModify ? ", maintainers can push to it" : ""}` : ""}</dd></div>
      {detail.assignees.length > 0 && <div><dt>Assigned</dt><dd>{detail.assignees.join(", ")}</dd></div>}
      {detail.milestone && <div><dt>Milestone</dt><dd>{detail.milestone}</dd></div>}
      {detail.labels.length > 0 && <div><dt>Labels</dt><dd className="pr-row-labels">{detail.labels.map((label) => <span key={label.name} className="pr-label"><span aria-hidden="true" style={label.color ? { background: label.color } : undefined} />{label.name}</span>)}</dd></div>}
      {detail.state === "merged" && <div><dt>Merged</dt><dd>{detail.mergedBy ? `by ${detail.mergedBy.login} ` : ""}{detail.mergedAt ? timeAgo(detail.mergedAt, now) : ""}</dd></div>}
      {detail.state === "closed" && detail.closedAt && <div><dt>Closed</dt><dd>{timeAgo(detail.closedAt, now)}</dd></div>}
    </dl>
    <section className="pr-description" aria-label="Description">
      <h4>Description</h4>
      {detail.body ? <p className="pr-body-text">{detail.body}{detail.bodyLimited ? "\n\n… Glyph shows the first 40,000 characters. Open it on GitHub for the rest." : ""}</p> : <p className="pr-note">No description.</p>}
      <p className="pr-note">Shown as plain text, exactly as written: links and images in it are not opened.</p>
    </section>
  </div>;
}

function CheckRow({ check, now, onOpen }: { check: PullRequestCheck; now: number; onOpen: (url: string | null) => Promise<void> }) {
  const time = check.completedAt ? `finished ${timeAgo(check.completedAt, now)}` : check.startedAt ? `started ${timeAgo(check.startedAt, now)}` : "";
  return <li className="pr-check" data-bucket={check.bucket}>
    <span className="pr-check-mark" aria-hidden="true" />
    <span className="pr-check-text">
      <span className="pr-check-name">{check.workflow ? <span className="pr-check-workflow">{check.workflow} / </span> : null}{check.name}{check.required === true && <span className="pr-required">Required</span>}</span>
      <span className="pr-check-meta"><span className="sr-only">{BUCKET_LABEL[check.bucket]}: </span>{BUCKET_LABEL[check.bucket]}{checkStateDetail(check.bucket, check.state) ? ` (${checkStateDetail(check.bucket, check.state)})` : ""}{time ? ` · ${time}` : ""}{check.description ? ` · ${check.description}` : ""}</span>
    </span>
    {check.link && <button type="button" className="pr-button" title={check.link} onClick={() => { void onOpen(check.link); }}>Details on {check.linkHost} ↗</button>}
  </li>;
}

/** One conversation on the code: its comments, and Reply and Resolve when
 *  the person may act. A resolved one starts folded, as on GitHub. `inline`:
 *  shown under its line, which then names its place. */
function Conversation({ thread, now, onCompose, inline = false }: { thread: ReviewThread; now: number; onCompose: ((intent: ComposerIntent) => void) | null; inline?: boolean }) {
  const count = thread.comments.total ?? thread.comments.items.length;
  const state = [thread.resolved ? `resolved${thread.resolvedBy ? ` by ${thread.resolvedBy}` : ""}` : null, thread.outdated ? "outdated" : null].filter(Boolean).join(" · ");
  return <details className="pr-convo" data-resolved={thread.resolved || undefined} open={!thread.resolved || undefined}>
    <summary>
      {!inline && <code className="pr-convo-place" title={thread.path}>{threadPlace(thread)}</code>}
      <span className="pr-convo-meta">{count === 1 ? "1 comment" : `${count} comments`}{state ? ` · ${state}` : ""}</span>
    </summary>
    <ol className="pr-thread">{thread.comments.items.map((comment, index) => <li key={index}>
      <p className="pr-thread-meta"><strong>{comment.author ?? "someone"}</strong>{comment.createdAt ? ` · ${timeAgo(comment.createdAt, now)}` : ""}</p>
      {comment.minimized ? <p className="pr-note">Hidden on GitHub.</p> : <p className="pr-body-text">{comment.body}</p>}
    </li>)}</ol>
    {thread.comments.limited && <p className="pr-note">GitHub returned the first {thread.comments.items.length} comments. Open the pull request on GitHub for the rest.</p>}
    {onCompose && <div className="pr-convo-actions">
      <button type="button" className="pr-button" onClick={() => onCompose({ mode: "reply", thread })}>Reply…</button>
      <button type="button" className="pr-button" onClick={() => onCompose({ mode: "resolve", thread })} title={thread.resolved ? "Show it as open again: you confirm first" : "Fold it for everyone: you confirm first"}>{thread.resolved ? "Unresolve…" : "Resolve…"}</button>
    </div>}
  </details>;
}

function Discussion({ detail, now, onCompose, threads }: { detail: PullRequestDetail; now: number; onCompose: ((intent: ComposerIntent) => void) | null; threads: ProviderRead<PullRequestThreads> | null }) {
  type Entry = { kind: "comment" | "review"; author: string | null; body: string; at: string | null; label: string; minimized: boolean };
  const entries: Entry[] | null = detail.comments && detail.reviews ? [
    ...detail.comments.items.map((comment): Entry => ({ kind: "comment", author: comment.author, body: comment.body, at: comment.createdAt, label: "commented", minimized: comment.minimized })),
    ...detail.reviews.items.filter((review) => review.body || review.state !== "commented").map((review): Entry => ({ kind: "review", author: review.author, body: review.body, at: review.submittedAt, label: reviewStateLabel(review.state).toLowerCase(), minimized: false })),
  ].sort((a, b) => (Date.parse(a.at ?? "") || 0) - (Date.parse(b.at ?? "") || 0)) : null;
  return <div className="pr-discussion">
    <ReadLine readAt={detail.readAt} now={now} loading={false} what="Discussion" />
    {!entries ? <p className="pr-note">{detail.partial ?? "GitHub did not return this pull request’s discussion."}</p>
      : entries.length === 0 ? <p className="pr-note">No comments or reviews yet.</p>
      : <ol className="pr-thread">{entries.map((entry, index) => <li key={index} data-kind={entry.kind}>
          <p className="pr-thread-meta"><strong>{entry.author ?? "someone"}</strong> {entry.label}{entry.at ? ` · ${timeAgo(entry.at, now)}` : ""}</p>
          {entry.minimized ? <p className="pr-note">Hidden on GitHub.</p> : entry.body ? <p className="pr-body-text">{entry.body}</p> : null}
        </li>)}</ol>}
    {(detail.comments?.limited || detail.reviews?.limited) && <p className="pr-note">GitHub returned the first 100 of each. Open the pull request on GitHub for the rest.</p>}
    {onCompose && <div><button type="button" className="pr-button" onClick={() => onCompose({ mode: "write", kind: "comment" })}>Comment…</button></div>}
    {threads ? <section className="pr-convos" aria-labelledby="pr-convos-title">
      <h4 className="pr-convos-title" id="pr-convos-title">Conversations on the code</h4>
      {threads.error && <Problem error={threads.error} hasData={!!threads.data} what="the conversations" retry={threads.refresh} />}
      {threads.loading && !threads.data && <p className="pr-note" role="status">Reading the conversations from GitHub…</p>}
      {threads.data && (threads.data.threads.length === 0 ? <p className="pr-note">No conversations on lines of the code.</p>
        : <ul className="pr-convo-list">{[...threads.data.threads]
            .sort((a, b) => Number(a.resolved) - Number(b.resolved) || a.path.localeCompare(b.path) || (a.line ?? a.originalLine ?? 0) - (b.line ?? b.originalLine ?? 0))
            .map((thread) => <li key={thread.id}><Conversation thread={thread} now={now} onCompose={onCompose} /></li>)}</ul>)}
      {threads.data?.limited && <p className="pr-note">GitHub returned the first {threads.data.threads.length} conversations. Open the pull request on GitHub for the rest.</p>}
    </section>
      : <p className="pr-note">Inline review comments on lines of code are on GitHub; Glyph does not read them yet.</p>}
  </div>;
}
