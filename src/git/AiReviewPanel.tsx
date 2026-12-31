import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { RepositorySnapshot } from "./client";
import {
  collectReview, currentReviewer, findingLocation, fixRequest, planFiles, requestReview, reviewChoices, reviewPrompt, REVIEW_LIMIT_BYTES, selectionEndLine, severityLabel, shortRef,
  type FilePlan, type ReviewChoices, type ReviewFinding, type ReviewResult, type ReviewScope, type ReviewSource, type ReviewTarget,
} from "./aiReview";
import type { AiReviewRequest } from "./aiReviewRequests";
import type { PullRequestCommentDraft } from "./pullRequestRequests";
import { openComposer } from "../ai/bubbleStore";
import { useConfig, useKey } from "../ai/store";
import { usePrefs } from "../settings/preferences";
// The shared Git tool styles: this panel can be the first of them opened.
import "./RepositoryActions.css";

type Props = {
  snapshot: RepositorySnapshot;
  onClose: () => void;
  onOpenFile?: (path: string, name: string) => void;
  /** Opened from elsewhere: a commit, a branch to compare with, or editor code. */
  request?: AiReviewRequest | null;
  /** Drafts a finding of a pull request's review as a comment on its line
   *  there (PHASE10B §18); nothing is published until the person confirms. */
  onDraftComment?: (number: number, comment: PullRequestCommentDraft) => void;
};

type Run = {
  result: ReviewResult;
  at: Date;
  files: string[];
  reviewer: string;
  /** The revision the line numbers belong to, for a commit or a branch. */
  linesAt?: string;
  /** Editor code, not a change. */
  selection: boolean;
  /** The repository as it was when the review was sent. */
  fingerprint: string;
  /** A pull request's review: its number and the head its lines are at. */
  pull?: { number: number; head: string };
};

type Selection = { path: string; startLine: number; text: string } | { error: string };

/** Changes when a file's status, the branch or the outgoing commits change.
 *  Edits to a file that was already modified do not show here, which is why
 *  the results always say later edits are not reflected. */
const fingerprint = (snapshot: RepositorySnapshot) => [snapshot.branch, snapshot.ahead, ...snapshot.files.map((file) => `${file.index}${file.work}${file.path}`)].join("\n");
const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const wrappable = (path: string) => path.split(/(\/)/).map((piece, index) => piece === "/" ? <Fragment key={index}>/<wbr /></Fragment> : piece);

function defaultScope(snapshot: RepositorySnapshot): ReviewScope {
  if (snapshot.files.some((file) => file.staged && !file.conflicted)) return "staged";
  if (snapshot.files.length && !snapshot.unborn) return "uncommitted";
  if (snapshot.upstream && !snapshot.upstreamGone && snapshot.ahead > 0) return "outgoing";
  return "staged";
}

/* macOS shows /tmp, /var and /etc through /private: Git reports the
   repository by one name, the editor may hold the file by the other. */
const unaliased = (path: string) => path.replace(/^\/private(?=\/(?:tmp|var|etc)\/)/, "");

/** Editor code, by its path from the repository root, or why it cannot be reviewed here. */
function selectionIn(request: Extract<AiReviewRequest, { kind: "selection" }>, repoRoot: string): Selection {
  const root = unaliased(repoRoot.replace(/\/+$/, ""));
  const file = unaliased(request.file);
  if (!file.startsWith(`${root}/`)) return { error: `That file is not in ${root.split("/").pop() || root}, the repository Source Control shows. Open its folder first.` };
  return { path: file.slice(root.length + 1), startLine: Math.max(1, Math.floor(request.startLine)), text: request.text };
}

export function AiReviewPanel({ snapshot, onClose, onOpenFile, request = null, onDraftComment }: Props) {
  // Freeze the repository this review reads; the live snapshot only marks
  // the results as out of date.
  const initial = useRef(snapshot).current;
  const aiEnabled = usePrefs().aiEnabled;
  const config = useConfig();
  useKey(config.providerId);
  const reviewer = currentReviewer(initial.repoRoot);
  const selection = useMemo(() => request?.kind === "selection" ? selectionIn(request, initial.repoRoot) : null, [request, initial.repoRoot]);
  const [scope, setScope] = useState<ReviewScope>(() => request ? request.kind : defaultScope(initial));
  const [commit, setCommit] = useState(request?.kind === "commit" ? request.commit : "");
  const [base, setBase] = useState(request?.kind === "branch" ? request.base : "");
  const pull = request?.kind === "pull" ? request : null;
  const [choices, setChoices] = useState<ReviewChoices | null>(null);
  const [source, setSource] = useState<{ loading: boolean; error: string | null; data: ReviewSource | null }>({ loading: true, error: null, data: null });
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const inFlight = useRef<AbortController | null>(null);
  const reading = useRef(0);

  useEffect(() => () => { inFlight.current?.abort(); reading.current++; }, []);
  useEffect(() => {
    let live = true;
    reviewChoices(initial).then(
      (found) => { if (!live) return; setChoices(found); setCommit((current) => current || found.commits[0]?.hash || ""); setBase((current) => current || found.defaultBase || ""); },
      () => { if (live) setChoices({ commits: [], branches: [], defaultBase: null }); },
    );
    return () => { live = false; };
  }, [initial]);

  const target: ReviewTarget | { error: string } | null = scope === "commit" ? (commit ? { scope, commit } : choices ? { error: "There are no commits to review yet." } : null)
    : scope === "branch" ? (base ? { scope, base } : choices ? { error: "There is no other branch to compare with." } : null)
    : scope === "pull" ? (pull ? { scope, number: pull.number, head: pull.head, base: pull.base } : { error: "Open the review from a pull request." })
    : scope === "selection" ? (!selection ? { error: "Select code in the editor, then choose Review Selection with AI." } : "error" in selection ? selection : { scope, ...selection })
    : { scope };
  const targetKey = target === null ? "" : "error" in target ? `error:${target.error}` : target.scope === "selection" ? "selection" : target.scope === "commit" ? `commit:${target.commit}` : target.scope === "branch" ? `branch:${target.base}` : target.scope === "pull" ? `pull:${target.number}:${target.head}:${target.base}` : target.scope;

  useEffect(() => {
    const generation = ++reading.current;
    setChoice({});
    if (target === null) { setSource({ loading: true, error: null, data: null }); return; }
    if ("error" in target) { setSource({ loading: false, error: target.error, data: null }); return; }
    setSource({ loading: true, error: null, data: null });
    collectReview(initial, target).then(
      (data) => { if (generation === reading.current) setSource({ loading: false, error: null, data }); },
      (error) => { if (generation === reading.current) setSource({ loading: false, error: error instanceof Error ? error.message : "Could not read the change.", data: null }); },
    );
    // targetKey stands for target, which is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, targetKey]);

  const plans = useMemo(() => source.data ? planFiles(source.data.files) : [], [source.data]);
  const chosen = (plan: FilePlan) => plan.sendable && (choice[plan.file.path] ?? plan.selected);
  const sending = plans.filter(chosen);
  const bytes = sending.reduce((total, plan) => total + plan.bytes, 0);
  const over = bytes > REVIEW_LIMIT_BYTES;
  const [preview, setPreview] = useState(false);
  const staged = initial.files.filter((file) => file.staged && !file.conflicted).length;
  const outgoing = initial.upstream && !initial.upstreamGone && !initial.detached && !initial.unborn;
  const stale = run !== null && run.fingerprint !== fingerprint(snapshot);
  const canReview = aiEnabled && reviewer.ready && !running && !source.loading && !!source.data && sending.length > 0 && !over;

  async function review() {
    if (!canReview || !source.data) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setRunning(true); setRunError(null); setPicked(new Set());
    const files = sending.map((plan) => plan.file);
    const read = source.data;
    try {
      const result = await requestReview(reviewer, read, initial.branch, files, controller.signal);
      if (!controller.signal.aborted) setRun({ result, at: new Date(), files: files.map((file) => file.path), reviewer: reviewer.label, linesAt: read.linesAt, selection: read.scope === "selection", fingerprint: fingerprint(snapshot), pull: read.target.scope === "pull" ? { number: read.target.number, head: read.target.head } : undefined });
    } catch (error) {
      if (!controller.signal.aborted) setRunError(error instanceof Error ? error.message : "The review did not finish.");
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) setRunning(false);
    }
  }
  const stop = () => { inFlight.current?.abort(); inFlight.current = null; setRunning(false); setRunError("Review stopped. Nothing was shown from it."); };

  const open = (finding: ReviewFinding) => {
    if (!onOpenFile) return;
    // Selected code opens by the editor's own name for the file.
    const path = request?.kind === "selection" && selection && !("error" in selection) && finding.path === selection.path
      ? request.file : `${initial.repoRoot.replace(/\/$/, "")}/${finding.path}`;
    onOpenFile(path, finding.path.split("/").pop() || finding.path);
    // The editor holds the reveal until this file's model is active.
    window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path, line: finding.line } }));
  };
  const askToFix = (findings: ReviewFinding[]) => openComposer(fixRequest(findings, initial.repoRoot, run?.linesAt));
  const toggle = (id: string) => setPicked((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const findings = run?.result.findings ?? [];
  const confident = findings.filter((finding) => finding.confidence !== "low");
  const tentative = findings.filter((finding) => finding.confidence === "low");
  const dropped = run ? droppedText(run.result.dropped, run.selection) : "";
  const card = (finding: ReviewFinding) => <FindingCard key={finding.id} finding={finding} picked={picked.has(finding.id)} onToggle={() => toggle(finding.id)} onOpen={onOpenFile ? () => open(finding) : undefined} onFix={() => askToFix([finding])}
    draft={run?.pull && onDraftComment ? { number: run.pull.number, run: () => onDraftComment(run.pull!.number, { head: run.pull!.head, path: finding.path, line: finding.line, text: findingComment(finding) }) } : undefined} />;

  // A requested commit that is not among the recent ones is still offered.
  const commits = choices?.commits ?? [];
  const commitOptions = commit && !commits.some((entry) => entry.hash === commit) ? [{ hash: commit, short: commit.slice(0, 8), subject: "" }, ...commits] : commits;
  const branches = choices?.branches ?? [];
  const branchOptions = base && !branches.some((branch) => branch.ref === base) ? [{ ref: base, name: shortRef(base), kind: base.startsWith("refs/remotes/") ? "remote" as const : "local" as const }, ...branches] : branches;
  const shownCommit = commitOptions.find((entry) => entry.hash === commit);
  const empty = scope === "staged" ? "Nothing is staged." : scope === "uncommitted" ? "There are no uncommitted changes." : scope === "outgoing" ? "There are no outgoing changes."
    : scope === "commit" ? "This commit changes no files." : scope === "branch" ? `This branch has no changes since it diverged from ${shortRef(base)}.`
    : scope === "pull" && pull ? `#${pull.number} has no changes since it diverged from ${shortRef(pull.base)}.` : "There is nothing to review.";
  const tooLarge = scope === "commit" || scope === "branch" || scope === "pull" ? "This change is larger than Glyph reads at once. Review its commits one at a time instead."
    : "This change is larger than Glyph reads at once. Stage part of it and review the staged changes.";
  const selectionLabel = selection && !("error" in selection) ? `${selection.path}:${selection.startLine}–${selectionEndLine(selection.startLine, selection.text)}` : null;

  return <section className="git-repository-actions git-ai-review" aria-label="AI review">
    <header><strong>AI review</strong><button type="button" aria-label="Close AI review" onClick={() => { inFlight.current?.abort(); onClose(); }}>×</button></header>
    <div className="git-repository-action-body">
      <p className="git-action-hint">Glyph reads the change here and shows what would be sent. Nothing leaves this computer until you press <em>Review with AI</em>.</p>
      <fieldset className="git-ai-review-scope" disabled={running}>
        <legend>Change to review</legend>
        {pull && <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "pull"} onChange={() => setScope("pull")} /><span>Pull request #{pull.number}<span className="git-ai-review-count"> · head {pull.head.slice(0, 8)} against {shortRef(pull.base)}</span></span></label>}
        <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "staged"} onChange={() => setScope("staged")} /><span>Staged changes<span className="git-ai-review-count"> · {plural(staged, "file")}</span></span></label>
        <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "uncommitted"} disabled={initial.unborn} onChange={() => setScope("uncommitted")} /><span>All uncommitted changes<span className="git-ai-review-count"> · {initial.unborn ? "no commits yet" : plural(initial.files.length, "file")}</span></span></label>
        <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "outgoing"} disabled={!outgoing} onChange={() => setScope("outgoing")} /><span>Outgoing commits<span className="git-ai-review-count"> · {outgoing ? `${plural(initial.ahead, "commit")} not on ${initial.upstream}` : "no upstream"}</span></span></label>
        <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "commit"} disabled={initial.unborn} onChange={() => setScope("commit")} /><span>One commit<span className="git-ai-review-count"> · {initial.unborn ? "no commits yet" : shownCommit ? shownCommit.short : "choose one"}</span></span></label>
        {scope === "commit" && commitOptions.length > 0 && <select className="git-ai-review-pick" aria-label="Commit to review" value={commit} onChange={(event) => setCommit(event.target.value)}>
          {commitOptions.map((entry) => <option key={entry.hash} value={entry.hash}>{entry.short}{entry.subject ? ` · ${entry.subject}` : ""}</option>)}
        </select>}
        <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "branch"} disabled={initial.unborn} onChange={() => setScope("branch")} /><span>This branch against another<span className="git-ai-review-count"> · {initial.unborn ? "no commits yet" : base ? shortRef(base) : "choose one"}</span></span></label>
        {scope === "branch" && branchOptions.length > 0 && <select className="git-ai-review-pick" aria-label="Branch to compare with" value={base} onChange={(event) => setBase(event.target.value)}>
          {(["local", "remote"] as const).map((kind) => {
            const group = branchOptions.filter((branch) => branch.kind === kind);
            return group.length ? <optgroup key={kind} label={kind === "local" ? "Local branches" : "Remote branches"}>{group.map((branch) => <option key={branch.ref} value={branch.ref}>{branch.name}</option>)}</optgroup> : null;
          })}
        </select>}
        {selection && <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "selection"} onChange={() => setScope("selection")} /><span>Selected code<span className="git-ai-review-count"> · {selectionLabel ?? "not in this repository"}</span></span></label>}
      </fieldset>
      {scope === "branch" && base && <p className="git-action-hint">{base.startsWith("refs/remotes/")
        ? `Compares this branch's commits with ${shortRef(base)} as last fetched, from where they diverged. Uncommitted changes are not included, and a pull request may differ if either side changed since.`
        : `Compares this branch's commits with ${shortRef(base)}, from where they diverged. Uncommitted changes are not included.`}</p>}
      {scope === "pull" && pull && <p className="git-action-hint">Reviews #{pull.number} at the head you read, {pull.head.slice(0, 8)}, fetched to refs/glyph/pull/{pull.number}, from where it diverged from {shortRef(pull.base)} as last fetched. Line numbers are that head's; the files in this folder may differ.</p>}
      {source.loading ? <p role="status" className="git-action-hint">Reading the change…</p>
        : source.error ? <p role="alert" className="git-action-error">{source.error}</p>
        : source.data?.tooLarge ? <p className="git-action-warning">{tooLarge}</p>
        : !plans.length ? <p className="git-action-hint">{empty}</p>
        : <>
          <fieldset className="git-ai-review-files" disabled={running}>
            <legend>Files to send</legend>
            {plans.map((plan) => {
              const size = plan.file.binary ? "binary" : plan.file.change === "selected" ? plural(plan.file.hunks.reduce((total, hunk) => total + hunk.lines.length, 0), "line") : `+${plan.file.added} −${plan.file.removed}`;
              const meta = `${size}${plan.sendable && plan.bytes ? ` · ${kb(plan.bytes)}` : ""}${plan.note ? ` · ${plan.note}` : ""}`;
              // The visible path breaks after each folder; its spoken name does not.
              return <label key={plan.file.path} className="git-action-checkbox git-ai-review-file">
                <input type="checkbox" aria-label={`${plan.file.path}, ${meta}`} checked={chosen(plan)} disabled={!plan.sendable} onChange={(event) => setChoice((current) => ({ ...current, [plan.file.path]: event.target.checked }))} />
                <span className="git-ai-review-file-text">
                  <span className="git-ai-review-path" title={plan.file.path}>{wrappable(plan.file.path)}</span>
                  <span className="git-ai-review-file-meta">{meta}</span>
                </span>
              </label>;
            })}
          </fieldset>
          {source.data && source.data.unread.length > 0 && <p className="git-action-hint">{plural(source.data.unread.length, "untracked file")} not read: over the limit of 40, or unreadable.</p>}
          <p className="git-ai-review-send">{sending.length ? `Sends ${plural(sending.length, "file")} · ${kb(bytes)} to ${reviewer.label}.` : "No file is selected."} {reviewer.billing}</p>
          {over && <p className="git-action-warning">This is more than one review can send ({kb(REVIEW_LIMIT_BYTES)}). {scope === "selection" ? "Select less code." : "Deselect files to send less."}</p>}
          {sending.length > 0 && source.data && <details className="git-ai-review-preview" onToggle={(event) => setPreview(event.currentTarget.open)}><summary>Show exactly what is sent</summary>{preview && <pre>{reviewPrompt(source.data, initial.branch, sending.map((plan) => plan.file))}</pre>}</details>}
        </>}
      {!aiEnabled && <p className="git-action-warning">AI features are turned off in Settings.</p>}
      {aiEnabled && !reviewer.ready && <p className="git-action-warning">Add an API key for {reviewer.config.provider.label} in Settings, or choose another provider.</p>}
      <div className="git-ai-review-run">
        {running
          ? <><span role="status" className="git-action-hint">Reviewing with {reviewer.label}…</span><button type="button" onClick={stop}>Stop</button></>
          : <button type="button" className="git-ai-review-primary" disabled={!canReview} onClick={() => void review()}>{run ? "Review again" : "Review with AI"}</button>}
      </div>
      {runError && <p role="alert" className="git-action-error">{runError}</p>}
      {run && !running && <section className="git-ai-review-results" aria-label="Review findings">
        <p className="git-action-hint">Reviewed {plural(run.files.length, "file")} at {run.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} with {run.reviewer}.{run.linesAt ? ` Line numbers are as of ${run.linesAt}; the files may have changed since.` : " Edits made after that are not reflected."}</p>
        {stale && <p className="git-action-warning" role="status">The repository changed after this review. Findings may be out of date; review again.</p>}
        {run.result.summary && <p className="git-ai-review-summary"><strong>Reviewer's summary.</strong> {run.result.summary}</p>}
        {findings.length === 0
          ? <p className="git-ai-review-empty">No actionable findings. This is the reviewer's opinion, not a guarantee.</p>
          : <ol className="git-ai-findings" aria-label="Findings">{confident.map(card)}</ol>}
        {tentative.length > 0 && <details className="git-ai-tentative"><summary>{plural(tentative.length, "lower-confidence finding")}</summary><ol className="git-ai-findings">{tentative.map(card)}</ol></details>}
        {dropped && <p className="git-action-hint">{dropped}</p>}
      </section>}
    </div>
    {run && !running && picked.size > 0 && <footer className="git-ai-review-group">
      <button type="button" onClick={() => askToFix(findings.filter((finding) => picked.has(finding.id)))}>Ask Glyph to fix {plural(picked.size, "selected finding")}</button>
      <span>Opens Ask Glyph with the request filled in. Edits come back for review before anything is written.</span>
    </footer>}
  </section>;
}

function droppedText(dropped: ReviewResult["dropped"], selection: boolean): string {
  const parts = [
    dropped.ungrounded ? `${plural(dropped.ungrounded, "finding")} that did not quote ${selection ? "the selected code" : "code in the change"}` : "",
    dropped.invalid ? `${plural(dropped.invalid, "finding")} that named no file sent or was incomplete` : "",
    dropped.nonActionable ? `${plural(dropped.nonActionable, "style note")}` : "",
    dropped.overLimit ? `${plural(dropped.overLimit, "finding")} over the limit of 8` : "",
  ].filter(Boolean);
  return parts.length ? `Not shown: ${parts.join("; ")}.` : "";
}

/** A finding as a comment's text, for the person to edit before publishing. */
const findingComment = (finding: ReviewFinding) =>
  [finding.title, finding.explanation, finding.suggestion ? `Suggested correction: ${finding.suggestion}` : ""].filter(Boolean).join("\n\n");

function FindingCard({ finding, picked, onToggle, onOpen, onFix, draft }: { finding: ReviewFinding; picked: boolean; onToggle: () => void; onOpen?: () => void; onFix: () => void; draft?: { number: number; run: () => void } }) {
  const titleId = `git-ai-finding-${finding.id.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const location = findingLocation(finding);
  return <li className={`git-ai-finding is-${finding.severity}`}>
    <article aria-labelledby={titleId}>
      <div className="git-ai-finding-head">
        <span className="git-ai-severity">{severityLabel(finding.severity)}</span>
        <h3 id={titleId}>{finding.title}</h3>
      </div>
      {onOpen
        ? <button type="button" className="git-ai-finding-location" aria-label={`Open ${location}`} onClick={onOpen}>{wrappable(location)}</button>
        : <span className="git-ai-finding-location">{wrappable(location)}</span>}
      {finding.explanation && <p className="git-ai-finding-text">{finding.explanation}</p>}
      <pre className="git-ai-evidence" aria-label={`Quoted code, ${location}`}>{finding.evidence.map((line, index) => <span key={index} className={line.kind === "+" ? "is-added" : line.kind === "-" ? "is-removed" : undefined}>{`${line.newLine === undefined ? "" : line.newLine}`.padStart(5)} {line.kind} {line.text}{"\n"}</span>)}</pre>
      {finding.suggestion && <div className="git-ai-suggestion"><strong>Suggested correction</strong><p className="git-ai-finding-text">{finding.suggestion}</p></div>}
      <div className="git-ai-finding-actions">
        {finding.confidence && <span className="git-ai-confidence">Confidence: {finding.confidence}</span>}
        <label className="git-action-checkbox"><input type="checkbox" checked={picked} onChange={onToggle} />Select</label>
        <button type="button" onClick={onFix}>Ask Glyph to fix</button>
        {draft && <button type="button" onClick={draft.run} title={`Opens #${draft.number} with this finding as a comment on its line: you edit it and confirm before anything is published`}>Draft a comment on #{draft.number}…</button>}
      </div>
    </article>
  </li>;
}
