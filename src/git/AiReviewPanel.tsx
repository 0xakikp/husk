import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { RepositorySnapshot } from "./client";
import {
  collectReview, currentReviewer, findingLocation, fixRequest, planFiles, requestReview, reviewPrompt, REVIEW_LIMIT_BYTES, severityLabel,
  type FilePlan, type ReviewFinding, type ReviewResult, type ReviewScope, type ReviewSource,
} from "./aiReview";
import { openComposer } from "../ai/bubbleStore";
import { useConfig, useKey } from "../ai/store";
import { usePrefs } from "../settings/preferences";
// The shared Git tool styles: this panel can be the first of them opened.
import "./RepositoryActions.css";

type Props = {
  snapshot: RepositorySnapshot;
  onClose: () => void;
  onOpenFile?: (path: string, name: string) => void;
};

type Run = {
  result: ReviewResult;
  at: Date;
  scope: ReviewScope;
  files: string[];
  reviewer: string;
  /** The repository as it was when the review was sent. */
  fingerprint: string;
};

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

export function AiReviewPanel({ snapshot, onClose, onOpenFile }: Props) {
  // Freeze the repository this review reads; the live snapshot only marks
  // the results as out of date.
  const initial = useRef(snapshot).current;
  const aiEnabled = usePrefs().aiEnabled;
  const config = useConfig();
  useKey(config.providerId);
  const reviewer = currentReviewer(initial.repoRoot);
  const [scope, setScope] = useState<ReviewScope>(() => defaultScope(initial));
  const [source, setSource] = useState<{ loading: boolean; error: string | null; data: ReviewSource | null }>({ loading: true, error: null, data: null });
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const request = useRef<AbortController | null>(null);
  const reading = useRef(0);

  useEffect(() => () => { request.current?.abort(); reading.current++; }, []);
  useEffect(() => {
    const generation = ++reading.current;
    setSource({ loading: true, error: null, data: null }); setChoice({});
    collectReview(initial, scope).then(
      (data) => { if (generation === reading.current) setSource({ loading: false, error: null, data }); },
      (error) => { if (generation === reading.current) setSource({ loading: false, error: error instanceof Error ? error.message : "Could not read the change.", data: null }); },
    );
  }, [initial, scope]);

  const plans = useMemo(() => source.data ? planFiles(source.data.files) : [], [source.data]);
  const chosen = (plan: FilePlan) => plan.sendable && (choice[plan.file.path] ?? plan.selected);
  const sending = plans.filter(chosen);
  const bytes = sending.reduce((total, plan) => total + plan.bytes, 0);
  const over = bytes > REVIEW_LIMIT_BYTES;
  const [preview, setPreview] = useState(false);
  const staged = initial.files.filter((file) => file.staged && !file.conflicted).length;
  const outgoing = initial.upstream && !initial.upstreamGone && !initial.detached && !initial.unborn;
  const stale = run !== null && run.fingerprint !== fingerprint(snapshot);
  const canReview = aiEnabled && reviewer.ready && !running && !source.loading && sending.length > 0 && !over;

  async function review() {
    if (!canReview) return;
    const controller = new AbortController();
    request.current = controller;
    setRunning(true); setRunError(null); setPicked(new Set());
    const files = sending.map((plan) => plan.file);
    try {
      const result = await requestReview(reviewer, scope, initial.branch, files, controller.signal);
      if (!controller.signal.aborted) setRun({ result, at: new Date(), scope, files: files.map((file) => file.path), reviewer: reviewer.label, fingerprint: fingerprint(snapshot) });
    } catch (error) {
      if (!controller.signal.aborted) setRunError(error instanceof Error ? error.message : "The review did not finish.");
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setRunning(false);
    }
  }
  const stop = () => { request.current?.abort(); request.current = null; setRunning(false); setRunError("Review stopped. Nothing was shown from it."); };

  const open = (finding: ReviewFinding) => {
    if (!onOpenFile) return;
    const path = `${initial.repoRoot.replace(/\/$/, "")}/${finding.path}`;
    onOpenFile(path, finding.path.split("/").pop() || finding.path);
    // The editor holds the reveal until this file's model is active.
    window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path, line: finding.line } }));
  };
  const askToFix = (findings: ReviewFinding[]) => openComposer(fixRequest(findings, initial.repoRoot));
  const toggle = (id: string) => setPicked((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const findings = run?.result.findings ?? [];
  const confident = findings.filter((finding) => finding.confidence !== "low");
  const tentative = findings.filter((finding) => finding.confidence === "low");
  const dropped = run ? droppedText(run.result.dropped) : "";
  const card = (finding: ReviewFinding) => <FindingCard key={finding.id} finding={finding} picked={picked.has(finding.id)} onToggle={() => toggle(finding.id)} onOpen={onOpenFile ? () => open(finding) : undefined} onFix={() => askToFix([finding])} />;

  return <section className="git-repository-actions git-ai-review" aria-label="AI review">
    <header><strong>AI review</strong><button type="button" aria-label="Close AI review" onClick={() => { request.current?.abort(); onClose(); }}>×</button></header>
    <div className="git-repository-action-body">
      <p className="git-action-hint">Glyph reads the change here and shows what would be sent. Nothing leaves this computer until you press <em>Review with AI</em>.</p>
      <fieldset className="git-ai-review-scope" disabled={running}>
        <legend>Change to review</legend>
        <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "staged"} onChange={() => setScope("staged")} /><span>Staged changes<span className="git-ai-review-count"> · {plural(staged, "file")}</span></span></label>
        <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "uncommitted"} disabled={initial.unborn} onChange={() => setScope("uncommitted")} /><span>All uncommitted changes<span className="git-ai-review-count"> · {initial.unborn ? "no commits yet" : plural(initial.files.length, "file")}</span></span></label>
        <label className="git-action-checkbox"><input type="radio" name="ai-review-scope" checked={scope === "outgoing"} disabled={!outgoing} onChange={() => setScope("outgoing")} /><span>Outgoing commits<span className="git-ai-review-count"> · {outgoing ? `${plural(initial.ahead, "commit")} not on ${initial.upstream}` : "no upstream"}</span></span></label>
      </fieldset>
      {source.loading ? <p role="status" className="git-action-hint">Reading the change…</p>
        : source.error ? <p role="alert" className="git-action-error">{source.error}</p>
        : source.data?.tooLarge ? <p className="git-action-warning">This change is larger than Glyph reads at once. Stage part of it and review the staged changes.</p>
        : !plans.length ? <p className="git-action-hint">{scope === "staged" ? "Nothing is staged." : scope === "uncommitted" ? "There are no uncommitted changes." : "There are no outgoing changes."}</p>
        : <>
          <fieldset className="git-ai-review-files" disabled={running}>
            <legend>Files to send</legend>
            {plans.map((plan) => {
              const meta = `${plan.file.binary ? "binary" : `+${plan.file.added} −${plan.file.removed}`}${plan.sendable && plan.bytes ? ` · ${kb(plan.bytes)}` : ""}${plan.note ? ` · ${plan.note}` : ""}`;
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
          {over && <p className="git-action-warning">This is more than one review can send ({kb(REVIEW_LIMIT_BYTES)}). Deselect files, or review the staged changes.</p>}
          {sending.length > 0 && <details className="git-ai-review-preview" onToggle={(event) => setPreview(event.currentTarget.open)}><summary>Show exactly what is sent</summary>{preview && <pre>{reviewPrompt(scope, initial.branch, sending.map((plan) => plan.file))}</pre>}</details>}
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
        <p className="git-action-hint">Reviewed {plural(run.files.length, "file")} at {run.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} with {run.reviewer}. Edits made after that are not reflected.</p>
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

function droppedText(dropped: ReviewResult["dropped"]): string {
  const parts = [
    dropped.ungrounded ? `${plural(dropped.ungrounded, "finding")} that did not quote code in the change` : "",
    dropped.invalid ? `${plural(dropped.invalid, "finding")} that named no file sent or was incomplete` : "",
    dropped.nonActionable ? `${plural(dropped.nonActionable, "style note")}` : "",
    dropped.overLimit ? `${plural(dropped.overLimit, "finding")} over the limit of 8` : "",
  ].filter(Boolean);
  return parts.length ? `Not shown: ${parts.join("; ")}.` : "";
}

function FindingCard({ finding, picked, onToggle, onOpen, onFix }: { finding: ReviewFinding; picked: boolean; onToggle: () => void; onOpen?: () => void; onFix: () => void }) {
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
      <pre className="git-ai-evidence" aria-label={`Code from the change, ${location}`}>{finding.evidence.map((line, index) => <span key={index} className={line.kind === "+" ? "is-added" : line.kind === "-" ? "is-removed" : undefined}>{`${line.newLine === undefined ? "" : line.newLine}`.padStart(5)} {line.kind} {line.text}{"\n"}</span>)}</pre>
      {finding.suggestion && <div className="git-ai-suggestion"><strong>Suggested correction</strong><p className="git-ai-finding-text">{finding.suggestion}</p></div>}
      <div className="git-ai-finding-actions">
        {finding.confidence && <span className="git-ai-confidence">Confidence: {finding.confidence}</span>}
        <label className="git-action-checkbox"><input type="checkbox" checked={picked} onChange={onToggle} />Select</label>
        <button type="button" onClick={onFix}>Ask Glyph to fix</button>
      </div>
    </article>
  </li>;
}
