import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { accountName, readActiveGitHubAccount, validGitHubLogin, type AccountRef } from "../connections/connectionModel";
import { accountSourceText, getAccountStore } from "../connections/accountAssignments";
import { EXACT_INPUT } from "./exactInput";
import {
  MERGE_METHODS, REVIEWERS_MAX, bodyProblem, mergeText, parseReviewers, threadPlace, threadSeen,
  type LineAnchor, type MergeMethod, type MergeStatus, type PullRequestAction, type PullRequestAdapter, type PullRequestContext, type PullRequestDetail,
  type RepositoryRules, type ReviewThread,
} from "./pullRequests";
import { useProviderRead } from "./useProviderRead";

/* Publishing to a pull request (PHASE10B §14). Nothing is published until
   the person has taken three steps. First they write or choose. Then they
   read a confirmation that names the account, the repository, the pull
   request, its head commit and the exact text. Then they press the button
   that names the action.
   Glyph never approves, comments, requests reviews or merges by itself. A
   finding from the AI review of the head (§18) comes here as a comment on
   its line, as text to edit and confirm like any other.
   Conversations on the code (§17) come here too: a reply, a comment on a
   line, and resolving one, which has nothing to write and so opens at the
   confirmation.
   The native command reads the pull request again first, and publishes
   nothing if its head is no longer the one confirmed. */

export type WriteKind = "comment" | "approve" | "request-changes";
/** What the composer opens to. Without a kind, the draft's own kind is kept.
 *  `resolve` resolves an open conversation and unresolves a resolved one. */
export type ComposerIntent =
  | { mode: "write"; kind?: WriteKind }
  | { mode: "merge" }
  | { mode: "reviewers" }
  | { mode: "reply"; thread: ReviewThread }
  | { mode: "resolve"; thread: ReviewThread }
  /** `draft`: a finding's text (§18), used only when the line has no draft yet. */
  | { mode: "line"; anchor: LineAnchor; draft?: string };

const WRITE_KINDS: readonly { value: WriteKind; label: string; placeholder: string }[] = [
  { value: "comment", label: "Comment", placeholder: "Write a comment. GitHub shows it with Markdown." },
  { value: "approve", label: "Approve", placeholder: "Add a comment to the approval (optional)." },
  { value: "request-changes", label: "Request changes", placeholder: "Say what needs to change." },
];

/** The states GitHub merges from now, without overriding a rule. */
export const MERGEABLE_STATES: ReadonlySet<MergeStatus> = new Set<MergeStatus>(["clean", "unstable", "has-hooks"]);
const CAN_MERGE = new Set(["write", "maintain", "admin"]);
const CAN_REQUEST = new Set(["triage", "write", "maintain", "admin"]);

/** What was written, per pull request, for the session: closing the
 *  composer or opening another pull request keeps it. `notes`: replies and
 *  comments on lines, each kept for its conversation or line. */
type Draft = { kind: WriteKind; text: string; reviewers: string; method: MergeMethod | null; notes: Readonly<Record<string, string>> };
const EMPTY: Draft = { kind: "comment", text: "", reviewers: "", method: null, notes: {} };
const noteKey = (intent: ComposerIntent): string | null =>
  intent.mode === "reply" ? `reply\0${intent.thread.id}` : intent.mode === "line" ? `line\0${intent.anchor.path}\0${intent.anchor.side}\0${intent.anchor.line}` : null;
/** A line to comment on, in words. */
export const linePlace = (anchor: LineAnchor) => `${anchor.path}, ${anchor.side === "LEFT" ? "old line" : "line"} ${anchor.line}`;
const commentsText = (count: number) => count === 1 ? "1 comment" : `${count} comments`;
const drafts = new Map<string, Draft>();
/** For tests. */
export function resetPullRequestDrafts(): void { drafts.clear(); }

export type Publisher = { account: AccountRef; name: string; source: string } | { account: null; problem: string };

const NAMED = "Glyph publishes only as an account it can name.";
const envProblem = (variable: string) => `${NAMED} gh uses ${variable} from the environment Glyph started in, and Glyph does not know whose it is. Assign an account to this repository in Source Control to publish from here.`;

/** The account that would publish: the one the workspace reads as, or gh's
 *  active account by name. Never a token Glyph cannot name. */
export async function resolvePublisher(context: PullRequestContext): Promise<Publisher> {
  const effective = context.account;
  const named = (account: AccountRef): Publisher => ({ account, name: accountName(account, getAccountStore().accounts), source: accountSourceText(effective) });
  if (effective.account) return named(effective.account);
  if (effective.envToken) return { account: null, problem: envProblem(effective.envToken) };
  const active = await readActiveGitHubAccount(effective.host);
  if (active.envToken) return { account: null, problem: envProblem(active.envToken) };
  if (!active.login || !validGitHubLogin(active.login)) return { account: null, problem: `No GitHub CLI account is signed in on ${effective.host}. Sign in with gh auth login, or assign an account to this repository in Source Control.` };
  return named({ host: effective.host, login: active.login });
}

export type Availability = { write: string | null; review: string | null; merge: string | null; reviewers: string | null };

/** Why each action is not offered, or null where it is. GitHub still
 *  decides: this only avoids offering what it would refuse. */
export function availability(detail: PullRequestDetail, headOid: string | null, publisher: AccountRef | null, rules: RepositoryRules | null, rulesReading: boolean): Availability {
  const every = (why: string): Availability => ({ write: why, review: why, merge: why, reviewers: why });
  if (detail.state !== "open") return every(`It is ${detail.state} now, so Glyph offers no actions on it.`);
  if (!headOid) return every("Glyph did not read its head commit, so it cannot make sure it publishes on what you reviewed. Read it again.");
  if (rules?.archived) return every("The repository is archived on GitHub, so it takes no comments, reviews or merges.");
  const who = publisher?.login ?? "The account";
  const own = !!publisher && !!detail.author && detail.author.login.toLowerCase() === publisher.login.toLowerCase();
  const level = rules?.permission ?? null;
  const unread = rulesReading ? `Checking what ${who} may do in this repository…` : `Glyph could not read what ${who} may do in this repository`;
  const merge = !level ? (rulesReading ? unread : `${unread}, so it does not offer merging.`)
    : !CAN_MERGE.has(level) ? `${who} has ${level} access to this repository, which does not let it merge.`
    : detail.draft ? "A draft cannot merge until it is marked ready for review."
    : !detail.mergeStatus || !MERGEABLE_STATES.has(detail.mergeStatus) ? mergeText(detail).text
    : !rules!.methods.length ? "GitHub reported no merge method this repository allows."
    : null;
  const reviewers = !level ? (rulesReading ? unread : `${unread}, so it does not offer requesting reviews.`)
    : !CAN_REQUEST.has(level) ? `${who} has ${level} access to this repository, which does not let it request reviews.`
    : null;
  return { write: null, review: own ? "GitHub does not let an account approve its own pull request, or request changes on it." : null, merge, reviewers };
}

const short = (oid: string) => oid.slice(0, 8);
const methodLabel = (method: MergeMethod) => MERGE_METHODS.find((item) => item.value === method)!.label;
const names = (list: string[]) => list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;

/** What the button says, and what the note after publishing says. */
function wording(action: PullRequestAction, number: number, base: string, login: string, where: string): { button: string; question: string; done: string } {
  switch (action.kind) {
    case "reply": return { button: "Publish reply", question: `Publish this reply on ${where}?`, done: `Your reply on ${where} was published as ${login}.` };
    case "resolve": return { button: "Resolve conversation", question: `Resolve the conversation on ${where}?`, done: `You resolved the conversation on ${where} as ${login}.` };
    case "unresolve": return { button: "Unresolve conversation", question: `Unresolve the conversation on ${where}?`, done: `You unresolved the conversation on ${where} as ${login}.` };
    case "line-comment": return { button: "Publish comment", question: `Publish this comment on ${where}?`, done: `Your comment on ${where} was published as ${login}.` };
    case "comment": return { button: "Publish comment", question: `Publish this comment on #${number}?`, done: `Your comment on #${number} was published as ${login}.` };
    case "approve": return { button: "Approve", question: `Approve #${number}?`, done: `You approved #${number} as ${login}.` };
    case "request-changes": return { button: "Request changes", question: `Request changes on #${number}?`, done: `You requested changes on #${number} as ${login}.` };
    case "merge": return { button: methodLabel(action.method), question: `${methodLabel(action.method)} #${number} into ${base}?`, done: `GitHub accepted ${methodLabel(action.method).toLowerCase()} for #${number} as ${login}.` };
    case "request-reviewers": return { button: "Request reviews", question: `Request reviews on #${number} from ${names(action.reviewers)}?`, done: `Reviews on #${number} were requested from ${names(action.reviewers)} as ${login}.` };
  }
}

export type PullRequestComposerProps = {
  adapter: PullRequestAdapter;
  context: PullRequestContext;
  detail: PullRequestDetail;
  /** The repository and the pull request, for the draft. */
  draftKey: string;
  /** The head commit the person reviewed: their changes' when read, else
   *  the page's. */
  headOid: string | null;
  /** Its changes were read in Glyph at `headOid`. */
  changesRead: boolean;
  intent: ComposerIntent | null;
  onIntent: (intent: ComposerIntent | null) => void;
  /** GitHub accepted it (with the note to show), or may have (null): the
   *  view reads the pull request again either way. */
  onDone: (note: string | null) => void;
};

export function PullRequestComposer({ adapter, context, detail, draftKey, headOid, changesRead, intent, onIntent, onDone }: PullRequestComposerProps) {
  // Nothing is looked up until the composer is first opened.
  const [opened, setOpened] = useState(false);
  if (intent && !opened) setOpened(true);
  const publisher = useProviderRead(opened ? `${draftKey}\0publisher` : null, () => resolvePublisher(context));
  const account = publisher.data?.account ?? null;
  const rules = useProviderRead(account && adapter.rules ? `${draftKey}\0rules\0${account.host}/${account.login}` : null, (signal) => adapter.rules!(context, account!, signal));

  const [draft, setDraftState] = useState<Draft>(() => drafts.get(draftKey) ?? EMPTY);
  const setDraft = (next: Partial<Draft> | ((previous: Draft) => Partial<Draft>)) => setDraftState((previous) => {
    const value = { ...previous, ...(typeof next === "function" ? next(previous) : next) };
    drafts.set(draftKey, value);
    return value;
  });
  const setNote = (key: string, text: string) => setDraft((previous) => ({ notes: { ...previous.notes, [key]: text } }));
  const [step, setStep] = useState<"compose" | "confirm" | "publishing">("compose");
  const [problem, setProblem] = useState<{ text: string; uncertain: boolean } | null>(null);
  // Whether an AI finding filled the line's note, or the person's own was kept.
  const [aiDraft, setAiDraft] = useState<"drafted" | "kept" | null>(null);

  const section = useRef<HTMLElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const shownIntent = useRef<ComposerIntent | null>(null);
  useEffect(() => {
    const previous = shownIntent.current;
    shownIntent.current = intent;
    if (!intent) {
      // Closed: the keyboard goes back to what opened it.
      if (previous && opener.current?.isConnected) opener.current.focus();
      return;
    }
    if (!previous) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (intent.mode === "write" && intent.kind) setDraft({ kind: intent.kind });
    // A finding fills an empty note only; the person's own text is kept.
    if (intent.mode === "line" && intent.draft !== undefined) {
      const lineKey = noteKey(intent)!;
      const own = !!(drafts.get(draftKey) ?? EMPTY).notes[lineKey]?.trim();
      if (!own) setNote(lineKey, intent.draft);
      setAiDraft(own ? "kept" : "drafted");
    } else setAiDraft(null);
    // Resolving has nothing to write: it opens at the confirmation.
    setStep(intent.mode === "resolve" ? "confirm" : "compose");
    setProblem(null);
    // Resolving opens at its confirmation, which takes the keyboard.
    window.requestAnimationFrame(() => (intent.mode === "resolve" ? summary.current : section.current?.querySelector<HTMLElement>("[data-first]") ?? section.current?.querySelector<HTMLElement>("button"))?.focus());
    // setDraft only writes state and the session's map.
  }, [intent]);
  useEffect(() => {
    if (step === "confirm") summary.current?.focus();
  }, [step]);

  if (!intent) return null;

  const allowed = availability(detail, headOid, account, rules.data, rules.loading);
  const methods = rules.data?.methods ?? [];
  const method = draft.method && methods.includes(draft.method) ? draft.method : rules.data?.defaultMethod ?? methods[0] ?? null;
  const parsed = parseReviewers(draft.reviewers);
  const kind = draft.kind;
  const textProblem = intent.mode === "write" ? bodyProblem(draft.text, kind !== "approve") : null;
  const key = noteKey(intent);
  const note = key ? draft.notes[key] ?? "" : "";
  const noteProblem = key ? bodyProblem(note, true) : null;
  const where = intent.mode === "reply" || intent.mode === "resolve" ? threadPlace(intent.thread) : intent.mode === "line" ? linePlace(intent.anchor) : "";

  // The one action this step would publish, or why there is none yet.
  const planned: { action: PullRequestAction | null; why: string | null } = !publisher.data ? { action: null, why: null }
    : !account ? { action: null, why: null }
    : intent.mode === "reply" || intent.mode === "line" || intent.mode === "resolve"
      ? allowed.write ? { action: null, why: allowed.write }
        : intent.mode === "resolve" ? { action: { kind: intent.thread.resolved ? "unresolve" : "resolve", thread: threadSeen(intent.thread) }, why: null }
        : noteProblem ? { action: null, why: note.trim() ? noteProblem : null }
        : intent.mode === "reply" ? { action: { kind: "reply", thread: threadSeen(intent.thread), body: note }, why: null }
        : { action: { kind: "line-comment", path: intent.anchor.path, line: intent.anchor.line, side: intent.anchor.side, body: note }, why: null }
    : intent.mode === "write"
      ? (allowed.write ?? (kind !== "comment" ? allowed.review : null)) ? { action: null, why: allowed.write ?? allowed.review }
        : textProblem ? { action: null, why: draft.text.trim() || kind === "approve" ? textProblem : null }
        : { action: { kind, body: draft.text }, why: null }
    : intent.mode === "merge"
      ? allowed.merge ? { action: null, why: allowed.merge }
        : method ? { action: { kind: "merge", method }, why: null } : { action: null, why: null }
      : allowed.reviewers ? { action: null, why: allowed.reviewers }
        : parsed.invalid ? { action: null, why: `“${parsed.invalid}” is not a GitHub login or an org/team name.` }
        : parsed.names.length > REVIEWERS_MAX ? { action: null, why: `Glyph requests at most ${REVIEWERS_MAX} reviews at once.` }
        : parsed.names.length ? { action: { kind: "request-reviewers", reviewers: parsed.names }, why: null } : { action: null, why: null };
  const action = planned.action;

  const close = () => { if (step !== "publishing") onIntent(null); };
  const keys = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (step === "confirm" && intent.mode !== "resolve") setStep("compose");
    else close();
  };
  const next = () => { if (action) { setProblem(null); setStep("confirm"); } };

  const publish = async () => {
    if (!action || !account || !headOid || !adapter.act || step !== "confirm") return;
    // Where a problem is shown: resolving has no step to write in.
    const back = intent.mode === "resolve" ? "confirm" : "compose";
    setStep("publishing");
    setProblem(null);
    try {
      const result = await adapter.act(context, { account, number: detail.number, headOid }, action);
      if (result.outcome === "published") {
        // Only what was published is cleared; other replies stay.
        setDraft((previous) => key ? { notes: Object.fromEntries(Object.entries(previous.notes).filter(([name]) => name !== key)) } : { ...EMPTY, notes: previous.notes });
        setStep("compose");
        onDone(wording(action, detail.number, detail.base, account.login, where).done);
        onIntent(null);
        return;
      }
      setStep(back);
      setProblem({ uncertain: true, text: `Glyph could not tell whether GitHub published it.${result.said ? ` ${result.said}` : ""} The pull request is being read again: check it before you try again, so nothing is published twice.` });
      onDone(null);
    } catch (error) {
      setStep(back);
      setProblem({ uncertain: false, text: error instanceof Error && error.message ? error.message : "Glyph could not publish it. Nothing was published." });
    }
  };

  const who = account ? accountName(account, getAccountStore().accounts) : null;
  const words = action && account ? wording(action, detail.number, detail.base, account.login, where) : null;
  const title = intent.mode === "merge" ? `Merge #${detail.number}` : intent.mode === "reviewers" ? `Request reviews on #${detail.number}`
    : intent.mode === "reply" ? `Reply on ${where}` : intent.mode === "line" ? `Comment on ${where}` : intent.mode === "resolve" ? `${intent.thread.resolved ? "Unresolve" : "Resolve"} the conversation on ${where}` : `Review #${detail.number}`;
  const thread = intent.mode === "reply" || intent.mode === "resolve" ? intent.thread : null;
  const last = thread?.comments.items[thread.comments.items.length - 1] ?? null;

  return <section className="pr-composer" aria-label={title} ref={section} onKeyDown={keys} data-step={step}>
    {step === "compose" ? <>
      <div className="pr-composer-head">
        {intent.mode === "write"
          ? <div className="pr-segments" role="radiogroup" aria-label="What to publish">
              {WRITE_KINDS.map((item) => {
                const blocked = item.value === "comment" ? null : allowed.review;
                return <button key={item.value} type="button" role="radio" aria-checked={kind === item.value} disabled={!!blocked} title={blocked ?? undefined} onClick={() => setDraft({ kind: item.value })}>{item.label}</button>;
              })}
            </div>
          : <p className="pr-composer-title">{intent.mode === "merge" ? <>Merge #{detail.number} into <code>{detail.base}</code></>
              : intent.mode === "reply" ? <>Reply on <code>{where}</code></>
              : intent.mode === "line" ? <>Comment on <code>{where}</code></>
              : intent.mode === "resolve" ? title
              : `Request reviews on #${detail.number}`}</p>}
        <button type="button" className="pr-icon-button" onClick={close} aria-label="Close without publishing" title="Close without publishing (Esc)"><HugeiconsIcon icon={Cancel01Icon} size={14} /></button>
      </div>

      {intent.mode === "write" && <textarea {...EXACT_INPUT} className="pr-composer-text" data-field="" rows={4} aria-label={WRITE_KINDS.find((item) => item.value === kind)!.label} placeholder={WRITE_KINDS.find((item) => item.value === kind)!.placeholder}
        data-first="" value={draft.text} onChange={(event) => setDraft({ text: event.target.value })}
        onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); next(); } }} />}
      {intent.mode === "line" && <pre className="pr-composer-line" aria-label="The line, as you read it">{intent.anchor.text || " "}</pre>}
      {intent.mode === "line" && aiDraft && <p className="pr-note">{aiDraft === "drafted"
        ? "Drafted from an AI review finding. Read it and change what you need: it is published only when you confirm."
        : "You already had a comment drafted for this line, so it is kept and the AI finding was not added."}</p>}
      {intent.mode === "reply" && last && <p className="pr-composer-quote"><strong>{last.author ?? "someone"}</strong>: {last.minimized ? "(hidden on GitHub)" : last.body.split("\n")[0]}</p>}
      {key && <textarea {...EXACT_INPUT} className="pr-composer-text" data-field="" rows={3} aria-label={intent.mode === "reply" ? "Reply" : "Comment on this line"}
        placeholder={intent.mode === "reply" ? "Write a reply. GitHub shows it with Markdown." : "Write a comment on this line. GitHub shows it with Markdown."}
        data-first="" value={note} onChange={(event) => setNote(key, event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); next(); } }} />}
      {intent.mode === "merge" && !allowed.merge && <>
        <div className="pr-segments" role="radiogroup" aria-label="Merge method">
          {methods.map((item, index) => <button key={item} type="button" role="radio" aria-checked={method === item} data-first={index === 0 ? "" : undefined} onClick={() => setDraft({ method: item })}>{methodLabel(item)}</button>)}
        </div>
        {method && <p className="pr-note">{MERGE_METHODS.find((item) => item.value === method)!.detail} Glyph does not ask GitHub to delete {detail.head}.</p>}
        <p className="pr-note" data-tone={mergeText(detail).tone}>{mergeText(detail).text}</p>
      </>}
      {intent.mode === "reviewers" && !allowed.reviewers && <>
        <input {...EXACT_INPUT} className="pr-search" data-field="" data-first="" aria-label="Request reviews from" placeholder="Logins or org/team, separated by commas" value={draft.reviewers}
          onChange={(event) => setDraft({ reviewers: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); next(); } }} />
        <p className="pr-note">{detail.reviewRequests?.length ? `Already requested: ${detail.reviewRequests.map((request) => request.kind === "team" ? request.name : request.login).join(", ")}. ` : ""}Up to {REVIEWERS_MAX} at once. GitHub notifies each of them.</p>
      </>}

      {problem && <div className="pr-problem" role="alert"><p>{problem.text}</p></div>}
      {planned.why && <p className="pr-note" role="status">{planned.why}</p>}
      <div className="pr-composer-bar">
        <p className="pr-account" role="status">
          {publisher.loading ? "Finding the account that would publish…"
            : publisher.error ? `Glyph could not tell which account would publish: ${publisher.error}`
            : publisher.data?.account ? <>Publishes as <strong>{publisher.data.name}</strong>, {publisher.data.source}.</>
            : publisher.data ? publisher.data.problem : null}
        </p>
        <div className="pr-composer-actions">
          <button type="button" className="pr-button" onClick={close}>Cancel</button>
          <button type="button" className="pr-button" data-primary="true" disabled={!action} onClick={next} title="Read what will be published before it is">Continue…</button>
        </div>
      </div>
    </> : <>
      <div className="pr-confirm" ref={summary} tabIndex={-1} aria-labelledby="pr-confirm-question">
        <p className="pr-composer-title" id="pr-confirm-question">{words?.question}</p>
        <dl className="pr-facts">
          <div><dt>As</dt><dd>{who} on {account?.host}</dd></div>
          <div><dt>On</dt><dd>{context.provider.repository} #{detail.number} · {detail.title || "(no title)"}</dd></div>
          <div><dt>Head</dt><dd><code title={headOid ?? undefined}>{headOid ? short(headOid) : "unknown"}</code>{changesRead ? " · the changes you read" : " · as the page was read"}</dd></div>
          {thread && <div><dt>Conversation</dt><dd>{where} · {commentsText(threadSeen(thread).comments)}{thread.resolved ? " · resolved" : ""}</dd></div>}
          {intent.mode === "line" && <div><dt>Line</dt><dd><code className="pr-confirm-line">{intent.anchor.text || " "}</code></dd></div>}
        </dl>
        {action && (action.kind === "comment" || action.kind === "approve" || action.kind === "request-changes" || action.kind === "reply" || action.kind === "line-comment") && action.body && <p className="pr-confirm-text" aria-label="Exactly what will be published">{action.body}</p>}
        {!action && <p className="pr-note" role="status">{planned.why ?? (publisher.loading ? "Finding the account that would publish…" : publisher.error ? `Glyph could not tell which account would publish: ${publisher.error}` : publisher.data && !publisher.data.account ? publisher.data.problem : "")}</p>}
        {action && <p className="pr-note">
          {action.kind === "merge" ? `GitHub merges it only while its head is ${headOid ? short(headOid) : "unchanged"} and the repository’s rules allow it; Glyph never overrides them.`
            : action.kind === "request-reviewers" ? "GitHub notifies each of them."
            : action.kind === "resolve" ? "GitHub collapses a resolved conversation for everyone; anyone who can write to the repository can unresolve it."
            : action.kind === "unresolve" ? "GitHub shows the conversation as open again, for everyone."
            : action.kind === "line-comment" ? `Everyone who can see the repository can read it. GitHub places it on this line of ${headOid ? short(headOid) : "the head you read"}, or refuses it if the line is not in its changes.`
            : "Everyone who can see the repository can read it."}
          {action.kind === "approve" && !changesRead ? " You have not read its changes in Glyph." : ""}
          {" "}{thread ? `Glyph reads #${detail.number} and the conversation again first, and publishes nothing if either changed.` : `Glyph reads #${detail.number} again first and publishes nothing if it changed.`}
        </p>}
      </div>
      {problem && <div className="pr-problem" role="alert"><p>{problem.text}</p></div>}
      <div className="pr-composer-bar">
        <p className="pr-account" role="status">{step === "publishing" ? `Publishing as ${account?.login}…` : ""}</p>
        <div className="pr-composer-actions">
          {intent.mode === "resolve"
            ? <button type="button" className="pr-button" disabled={step === "publishing"} onClick={close}>Cancel</button>
            : <button type="button" className="pr-button" disabled={step === "publishing"} onClick={() => setStep("compose")}>Back to editing</button>}
          <button type="button" className="pr-button" data-primary="true" disabled={step === "publishing" || !action} onClick={() => { void publish(); }}>{step === "publishing" ? "Publishing…" : words?.button ?? (intent.mode === "resolve" ? (intent.thread.resolved ? "Unresolve conversation" : "Resolve conversation") : "Publish")}</button>
        </div>
      </div>
    </>}
  </section>;
}
