import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { accountName, readActiveGitHubAccount, validGitHubLogin, type AccountRef } from "../connections/connectionModel";
import { accountSourceText, getAccountStore } from "../connections/accountAssignments";
import { EXACT_INPUT } from "./exactInput";
import {
  MERGE_METHODS, REVIEWERS_MAX, bodyProblem, mergeText, parseReviewers,
  type MergeMethod, type MergeStatus, type PullRequestAction, type PullRequestAdapter, type PullRequestContext, type PullRequestDetail, type RepositoryRules,
} from "./pullRequests";
import { useProviderRead } from "./useProviderRead";

/* Publishing to a pull request (PHASE10B §14). Nothing is published until
   the person has taken three steps. First they write or choose. Then they
   read a confirmation that names the account, the repository, the pull
   request, its head commit and the exact text. Then they press the button
   that names the action.
   Glyph never approves, comments, requests reviews or merges by itself. An
   AI draft (10C) would come here as text, to be confirmed like any other.
   The native command reads the pull request again first, and publishes
   nothing if its head is no longer the one confirmed. */

export type WriteKind = "comment" | "approve" | "request-changes";
/** What the composer opens to. Without a kind, the draft's own kind is kept. */
export type ComposerIntent = { mode: "write"; kind?: WriteKind } | { mode: "merge" } | { mode: "reviewers" };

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
 *  composer or opening another pull request keeps it. */
type Draft = { kind: WriteKind; text: string; reviewers: string; method: MergeMethod | null };
const EMPTY: Draft = { kind: "comment", text: "", reviewers: "", method: null };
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
function wording(action: PullRequestAction, number: number, base: string, login: string): { button: string; question: string; done: string } {
  switch (action.kind) {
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
  const setDraft = (next: Partial<Draft>) => setDraftState((previous) => {
    const value = { ...previous, ...next };
    drafts.set(draftKey, value);
    return value;
  });
  const [step, setStep] = useState<"compose" | "confirm" | "publishing">("compose");
  const [problem, setProblem] = useState<{ text: string; uncertain: boolean } | null>(null);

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
    setStep("compose");
    setProblem(null);
    window.requestAnimationFrame(() => (section.current?.querySelector<HTMLElement>("[data-first]") ?? section.current?.querySelector<HTMLElement>("button"))?.focus());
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

  // The one action this step would publish, or why there is none yet.
  const planned: { action: PullRequestAction | null; why: string | null } = !publisher.data ? { action: null, why: null }
    : !account ? { action: null, why: null }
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
    if (step === "confirm") setStep("compose");
    else close();
  };
  const next = () => { if (action) { setProblem(null); setStep("confirm"); } };

  const publish = async () => {
    if (!action || !account || !headOid || !adapter.act || step !== "confirm") return;
    setStep("publishing");
    setProblem(null);
    try {
      const result = await adapter.act(context, { account, number: detail.number, headOid }, action);
      if (result.outcome === "published") {
        drafts.delete(draftKey);
        setDraftState(EMPTY);
        setStep("compose");
        onDone(wording(action, detail.number, detail.base, account.login).done);
        onIntent(null);
        return;
      }
      setStep("compose");
      setProblem({ uncertain: true, text: `Glyph could not tell whether GitHub published it.${result.said ? ` ${result.said}` : ""} The pull request is being read again: check it before you try again, so nothing is published twice.` });
      onDone(null);
    } catch (error) {
      setStep("compose");
      setProblem({ uncertain: false, text: error instanceof Error && error.message ? error.message : "Glyph could not publish it. Nothing was published." });
    }
  };

  const who = account ? accountName(account, getAccountStore().accounts) : null;
  const words = action && account ? wording(action, detail.number, detail.base, account.login) : null;
  const title = intent.mode === "merge" ? `Merge #${detail.number}` : intent.mode === "reviewers" ? `Request reviews on #${detail.number}` : `Review #${detail.number}`;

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
          : <p className="pr-composer-title">{intent.mode === "merge" ? <>Merge #{detail.number} into <code>{detail.base}</code></> : `Request reviews on #${detail.number}`}</p>}
        <button type="button" className="pr-icon-button" onClick={close} aria-label="Close without publishing" title="Close without publishing (Esc)"><HugeiconsIcon icon={Cancel01Icon} size={14} /></button>
      </div>

      {intent.mode === "write" && <textarea {...EXACT_INPUT} className="pr-composer-text" rows={4} aria-label={WRITE_KINDS.find((item) => item.value === kind)!.label} placeholder={WRITE_KINDS.find((item) => item.value === kind)!.placeholder}
        data-first="" value={draft.text} onChange={(event) => setDraft({ text: event.target.value })}
        onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); next(); } }} />}
      {intent.mode === "merge" && !allowed.merge && <>
        <div className="pr-segments" role="radiogroup" aria-label="Merge method">
          {methods.map((item, index) => <button key={item} type="button" role="radio" aria-checked={method === item} data-first={index === 0 ? "" : undefined} onClick={() => setDraft({ method: item })}>{methodLabel(item)}</button>)}
        </div>
        {method && <p className="pr-note">{MERGE_METHODS.find((item) => item.value === method)!.detail} Glyph does not ask GitHub to delete {detail.head}.</p>}
        <p className="pr-note" data-tone={mergeText(detail).tone}>{mergeText(detail).text}</p>
      </>}
      {intent.mode === "reviewers" && !allowed.reviewers && <>
        <input {...EXACT_INPUT} className="pr-search" data-first="" aria-label="Request reviews from" placeholder="Logins or org/team, separated by commas" value={draft.reviewers}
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
        </dl>
        {action && (action.kind === "comment" || action.kind === "approve" || action.kind === "request-changes") && action.body && <p className="pr-confirm-text" aria-label="Exactly what will be published">{action.body}</p>}
        <p className="pr-note">
          {action?.kind === "merge" ? `GitHub merges it only while its head is ${headOid ? short(headOid) : "unchanged"} and the repository’s rules allow it; Glyph never overrides them.`
            : action?.kind === "request-reviewers" ? "GitHub notifies each of them."
            : "Everyone who can see the repository can read it."}
          {action?.kind === "approve" && !changesRead ? " You have not read its changes in Glyph." : ""}
          {" "}Glyph reads #{detail.number} again first and publishes nothing if it changed.
        </p>
      </div>
      <div className="pr-composer-bar">
        <p className="pr-account" role="status">{step === "publishing" ? `Publishing as ${account?.login}…` : ""}</p>
        <div className="pr-composer-actions">
          <button type="button" className="pr-button" disabled={step === "publishing"} onClick={() => setStep("compose")}>Back to editing</button>
          <button type="button" className="pr-button" data-primary="true" disabled={step === "publishing"} onClick={() => { void publish(); }}>{step === "publishing" ? "Publishing…" : words?.button}</button>
        </div>
      </div>
    </>}
  </section>;
}
