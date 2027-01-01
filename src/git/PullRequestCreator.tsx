import { useEffect, useId, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { accountName } from "../connections/connectionModel";
import { getAccountStore } from "../connections/accountAssignments";
import { repositorySnapshot, structuredLog, type RepositorySnapshot } from "./client";
import { reviewBranch, type ReviewProvider } from "./review";
import { EXACT_INPUT } from "./exactInput";
import { resolvePublisher } from "./PullRequestComposer";
import { bodyProblem, titleProblem, validBranchName, type PullRequestAdapter, type PullRequestContext, type PullRequestProposal } from "./pullRequests";
import { useProviderRead } from "./useProviderRead";

/* Creating a pull request (PHASE10B §15), in the composer's three steps:
   the person writes it, reads a confirmation that names the account, the
   repository, both branches, the head commit and the exact text, and then
   presses Create. Nothing is created without all three.
   Glyph proposes only a branch GitHub already has, in the same repository,
   with nothing left to push or pull, so the request holds what the person
   sees here. gh takes no head commit, so GitHub uses the branch as it has
   it; Glyph reads the folder again just before and creates nothing if the
   branch moved. */

/** What was written, per repository and branch, for the session. `null`:
 *  not changed, so the default (the default branch, the head commit's
 *  subject) is used once read. */
type Draft = { base: string | null; title: string | null; body: string; draft: boolean };
const EMPTY: Draft = { base: null, title: null, body: "", draft: false };
const drafts = new Map<string, Draft>();
/** For tests. */
export function resetPullRequestProposals(): void { drafts.clear(); }

const commits = (count: number) => `${count} commit${count === 1 ? "" : "s"}`;

/** Why the branch checked out here cannot be proposed from Glyph, or null. */
export function proposalProblem(snapshot: RepositorySnapshot, provider: ReviewProvider): string | null {
  const { branch, upstream } = snapshot;
  if (snapshot.unborn) return "This branch has no commits yet, so there is nothing to propose.";
  if (snapshot.detached) return "No branch is checked out in this folder. Check out the branch you want to propose.";
  if (!upstream) return `${branch} is not on GitHub yet. Publish it${provider.remote ? ` to ${provider.remote}` : ""} first: Glyph proposes only a branch GitHub already has.`;
  if (!provider.remote || snapshot.upstreamRemote !== provider.remote || !snapshot.upstreamRef?.startsWith("refs/heads/")) return `${branch} tracks ${upstream}, which is not a branch of ${provider.repository}. Glyph proposes only a branch of the same repository; prepare this one on GitHub instead.`;
  if (snapshot.upstreamGone) return `${upstream} is gone from ${provider.remote}. Publish ${branch} again first.`;
  if (snapshot.ahead > 0) return `${commits(snapshot.ahead)} on ${branch} ${snapshot.ahead === 1 ? "is" : "are"} not on ${provider.remote} yet. Push first, so the pull request holds what you see here.`;
  if (snapshot.behind > 0) return `${upstream} has ${commits(snapshot.behind)} that this folder does not. Pull first, so you propose what you have read.`;
  return null;
}

/** A read of the head commit per snapshot read: a new one reads it again. */
const snapshotReads = new WeakMap<RepositorySnapshot, number>();
let nextRead = 0;
const snapshotRead = (snapshot: RepositorySnapshot) => {
  if (!snapshotReads.has(snapshot)) snapshotReads.set(snapshot, ++nextRead);
  return snapshotReads.get(snapshot)!;
};

export type PullRequestCreated = { number: number | null; note: string };

export type PullRequestCreatorProps = {
  adapter: PullRequestAdapter;
  context: PullRequestContext;
  snapshot: RepositorySnapshot;
  /** The branch as GitHub names it (`reviewBranch`). */
  branch: string;
  /** The repository and the branch, for the draft. */
  draftKey: string;
  onClose: () => void;
  /** The folder changed since the workspace read it: read it again, so the
   *  form shows what is there now. */
  onFolderChanged?: () => void;
  /** GitHub created it (with the note to show), or may have (null): the
   *  workspace reads its list again either way. */
  onCreated: (created: PullRequestCreated | null) => void;
};

export function PullRequestCreator({ adapter, context, snapshot, branch, draftKey, onClose, onFolderChanged, onCreated }: PullRequestCreatorProps) {
  const blocked = proposalProblem(snapshot, context.provider);
  const publisher = useProviderRead(`${draftKey}\0publisher`, () => resolvePublisher(context));
  const account = publisher.data?.account ?? null;
  const rules = useProviderRead(account && adapter.rules ? `${draftKey}\0rules\0${account.host}/${account.login}` : null, (signal) => adapter.rules!(context, account!, signal));
  // The branch's last commit, local only: what GitHub has, as last fetched.
  const head = useProviderRead(blocked ? null : `${draftKey}\0head\0${snapshotRead(snapshot)}`, async () => (await structuredLog(1, context.repoRoot))[0] ?? null);

  const [draft, setDraftState] = useState<Draft>(() => drafts.get(draftKey) ?? EMPTY);
  const setDraft = (next: Partial<Draft>) => setDraftState((previous) => {
    const value = { ...previous, ...next };
    drafts.set(draftKey, value);
    return value;
  });
  const [step, setStep] = useState<"compose" | "confirm" | "creating">("compose");
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ proposal: PullRequestProposal; hash: string; shortHash: string; subject: string } | null>(null);

  const section = useRef<HTMLElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const baseId = useId();
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => (section.current?.querySelector<HTMLElement>("[data-first]") ?? section.current?.querySelector<HTMLElement>("button"))?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      // Closed: the keyboard goes back to what opened it.
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  useEffect(() => {
    if (step === "confirm") summary.current?.focus();
  }, [step]);

  const base = (draft.base ?? rules.data?.defaultBranch ?? "").trim();
  const title = draft.title ?? head.data?.subject ?? "";
  const why = blocked ? null
    : rules.data?.archived ? "The repository is archived on GitHub, so it takes no new pull requests."
    : head.error ? `Glyph could not read ${branch}’s last commit: ${head.error}`
    : !base ? (rules.loading ? null : rules.error ? `Glyph could not read the repository’s default branch. Name the branch to propose ${branch} into.` : `Name the branch to propose ${branch} into.`)
    : !validBranchName(base) ? `“${base}” is not a branch name Git allows.`
    : base === branch ? `A pull request needs a base other than ${branch} itself.`
    : head.loading && draft.title === null ? null
    : titleProblem(title) ?? bodyProblem(draft.body, false);
  const proposal: PullRequestProposal | null = !why && !blocked && account && head.data && !rules.loading
    ? { base, head: branch, title: title.trim(), body: draft.body, draft: draft.draft } : null;

  const close = () => { if (step !== "creating") onClose(); };
  const keys = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (step === "confirm") setStep("compose");
    else close();
  };
  const next = () => {
    if (!proposal || !head.data) return;
    setProblem(null);
    setConfirmed({ proposal, hash: head.data.hash, shortHash: head.data.shortHash, subject: head.data.subject });
    setStep("confirm");
  };
  const submitKeys = (event: React.KeyboardEvent, plainEnter: boolean) => {
    if (event.key === "Enter" && (plainEnter || event.metaKey || event.ctrlKey)) { event.preventDefault(); next(); }
  };

  const create = async () => {
    if (!confirmed || !account || !adapter.create || step !== "confirm") return;
    setStep("creating");
    setProblem(null);
    const { proposal: confirmedProposal } = confirmed;
    try {
      // The folder is read again: nothing is created if the branch moved
      // since it was confirmed.
      const [now, latest] = await Promise.all([repositorySnapshot(context.repoRoot), structuredLog(1, context.repoRoot)]);
      const moved = !now ? "Glyph could not read the repository again."
        : proposalProblem(now, context.provider)
          ?? (reviewBranch(now, context.provider) !== confirmedProposal.head || latest[0]?.hash !== confirmed.hash ? `${confirmedProposal.head} moved since you confirmed it.` : null);
      if (moved) {
        setStep("compose");
        setProblem(`${moved} Nothing was created. Read it again, then create the pull request.`);
        onFolderChanged?.();
        return;
      }
      const result = await adapter.create(context, account, confirmedProposal);
      if (result.outcome === "published") {
        drafts.delete(draftKey);
        onCreated({ number: result.number, note: result.number ? `Pull request #${result.number} was created as ${account.login}.` : `GitHub created the pull request as ${account.login}.` });
        return;
      }
      setStep("compose");
      setProblem(`Glyph could not tell whether GitHub created it.${result.said ? ` ${result.said}` : ""} The list is being read again: check it before you try again, so nothing is created twice.`);
      onCreated(null);
    } catch (error) {
      setStep("compose");
      setProblem(error instanceof Error && error.message ? error.message : "Glyph could not create it. Nothing was created.");
    }
  };

  const who = account ? accountName(account, getAccountStore().accounts) : null;
  const repository = context.provider.repository;

  return <section className="pr-composer pr-creator" aria-label="New pull request" ref={section} onKeyDown={keys} data-step={step}>
    {step === "compose" ? <>
      <div className="pr-composer-head">
        <p className="pr-composer-title">New pull request</p>
        <button type="button" className="pr-icon-button" onClick={close} aria-label="Close without creating" title="Close without creating (Esc)"><HugeiconsIcon icon={Cancel01Icon} size={14} /></button>
      </div>
      {blocked ? <p className="pr-note" role="status">{blocked}</p> : <>
        <div className="pr-creator-branches">
          <label className="pr-creator-label" htmlFor={baseId}>Into</label>
          <input {...EXACT_INPUT} id={baseId} className="pr-search pr-creator-base" value={draft.base ?? rules.data?.defaultBranch ?? ""}
            placeholder={rules.loading ? "Reading the default branch…" : "Base branch"} onChange={(event) => setDraft({ base: event.target.value })} onKeyDown={(event) => submitKeys(event, true)} />
          <span className="pr-creator-label">From</span>
          <span className="pr-creator-head"><code>{branch}</code>{head.data ? <> at <code title={head.data.hash}>{head.data.shortHash}</code></> : head.loading ? " · reading its last commit…" : null}</span>
        </div>
        <input {...EXACT_INPUT} className="pr-search pr-creator-title" data-first="" aria-label="Title" placeholder="Title" value={title}
          onChange={(event) => setDraft({ title: event.target.value })} onKeyDown={(event) => submitKeys(event, true)} />
        <textarea {...EXACT_INPUT} className="pr-composer-text" data-field="" rows={6} aria-label="Description" placeholder="Describe the change (optional). GitHub shows it with Markdown."
          value={draft.body} onChange={(event) => setDraft({ body: event.target.value })} onKeyDown={(event) => submitKeys(event, false)} />
        <label className="pr-creator-draft"><input type="checkbox" checked={draft.draft} onChange={(event) => setDraft({ draft: event.target.checked })} />Create as a draft</label>
      </>}
      {problem && <div className="pr-problem" role="alert"><p>{problem}</p></div>}
      {why && <p className="pr-note" role="status">{why}</p>}
      <div className="pr-composer-bar">
        <p className="pr-account" role="status">
          {blocked ? null
            : publisher.loading ? "Finding the account that would create it…"
            : publisher.error ? `Glyph could not tell which account would create it: ${publisher.error}`
            : publisher.data?.account ? <>Creates as <strong>{publisher.data.name}</strong>, {publisher.data.source}.</>
            : publisher.data ? publisher.data.problem : null}
        </p>
        <div className="pr-composer-actions">
          <button type="button" className="pr-button" onClick={close}>Cancel</button>
          <button type="button" className="pr-button" data-primary="true" disabled={!proposal} onClick={next} title="Read what will be created before it is">Continue…</button>
        </div>
      </div>
    </> : confirmed && <>
      <div className="pr-confirm" ref={summary} tabIndex={-1} aria-labelledby="pr-create-question">
        <p className="pr-composer-title" id="pr-create-question">Create this {confirmed.proposal.draft ? "draft " : ""}pull request on {repository}?</p>
        <dl className="pr-facts">
          <div><dt>As</dt><dd>{who} on {account?.host}</dd></div>
          <div><dt>Into</dt><dd><code>{confirmed.proposal.base}</code></dd></div>
          <div><dt>From</dt><dd><code>{confirmed.proposal.head}</code> at <code title={confirmed.hash}>{confirmed.shortHash}</code> · {confirmed.subject || "(no subject)"}</dd></div>
          <div><dt>Opens</dt><dd>{confirmed.proposal.draft ? "As a draft, which cannot merge until it is marked ready for review" : "Ready for review"}</dd></div>
          <div><dt>Title</dt><dd>{confirmed.proposal.title}</dd></div>
        </dl>
        {confirmed.proposal.body && <p className="pr-confirm-text" aria-label="Exactly what will be published">{confirmed.proposal.body}</p>}
        <p className="pr-note">
          Everyone who can see the repository can read it. GitHub creates it from {confirmed.proposal.head} as GitHub has it, which was {confirmed.shortHash} when this folder last fetched.
          {" "}Glyph reads the folder again first and creates nothing if the branch moved.
        </p>
      </div>
      <div className="pr-composer-bar">
        <p className="pr-account" role="status">{step === "creating" ? `Creating as ${account?.login}…` : ""}</p>
        <div className="pr-composer-actions">
          <button type="button" className="pr-button" disabled={step === "creating"} onClick={() => setStep("compose")}>Back to editing</button>
          <button type="button" className="pr-button" data-primary="true" disabled={step === "creating"} onClick={() => { void create(); }}>{step === "creating" ? "Creating…" : "Create pull request"}</button>
        </div>
      </div>
    </>}
  </section>;
}
