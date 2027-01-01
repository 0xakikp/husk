import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, GitPullRequestIcon, Refresh01Icon } from "@hugeicons/core-free-icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { repositorySnapshot, type RepositorySnapshot } from "./client";
import { useGitRoot } from "./openedRepository";
import { useGitWorkspaceQuery } from "./useGitWorkspaceQuery";
import { detectReviewProvider, reviewBranch, reviewListUrl, type ReviewProvider } from "./review";
import { repositoryRequestAccount } from "./githubCli";
import { GitHubRequestAccount } from "./GitHubRequestAccount";
import { useAccountStore, type EffectiveAccount } from "../connections/accountAssignments";
import { displayEntryName } from "../explorer/entryNames";
import { EXACT_INPUT } from "./exactInput";
import {
  DEFAULT_PULL_REQUEST_FILTER, INVOLVEMENT_FILTERS, STATE_FILTERS, decisionLabel, isStale, pullRequestAdapter, readAge, reviewNoun, timeAgo,
  type PullRequestContext, type PullRequestFilter, type PullRequestSummary,
} from "./pullRequests";
import "./githubPullRequests";
import { MAX_LIST } from "./githubPullRequests";
import { onPullRequestRequest, takePullRequestRequest, type PullRequestCommentDraft } from "./pullRequestRequests";
import { useProviderRead } from "./useProviderRead";
import { PullRequestView, StateMark } from "./PullRequestView";
import { PullRequestCreator } from "./PullRequestCreator";
import "./PullRequests.css";

/* The review workspace (PHASE10B §13): a repository's pull requests, and
   one of them at a time. It reads the provider only when it is opened,
   when a filter or a pull request is chosen, and on Refresh; never on a
   timer. It publishes only what the person confirms in a pull request's
   composer (PHASE10B §14). */

const PAGE = 30;
type Local = { snapshot: RepositorySnapshot; provider: ReviewProvider; branch: string; account: EffectiveAccount | null };

/** The filter last used for each repository, for the session. */
const lastFilter = new Map<string, PullRequestFilter>();
/** For tests. */
export function resetPullRequestFilters(): void { lastFilter.clear(); }

export function useNow(active: boolean, everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [active, everyMs]);
  return now;
}

function accountKey(account: EffectiveAccount | null): string {
  return account ? `${account.host}\0${account.account?.login ?? ""}\0${account.source}\0${account.envToken ?? ""}` : "";
}

export function PullRequestsPanel({ onClose, active = true }: { onClose: () => void; active?: boolean }) {
  const root = useGitRoot();
  const store = useAccountStore();
  // Local only: Git and Glyph's own account records. `store`: an account was
  // assigned elsewhere, so who the requests run as is read again.
  const loadLocal = useCallback(async (cwd: string): Promise<Local | null> => {
    void store;
    const snapshot = await repositorySnapshot(cwd);
    if (!snapshot) return null;
    const provider = await detectReviewProvider(snapshot);
    const account = pullRequestAdapter(provider) && provider.host ? await repositoryRequestAccount(snapshot.repoRoot, provider.host) : null;
    return { snapshot, provider, branch: reviewBranch(snapshot, provider), account };
  }, [store]);
  const local = useGitWorkspaceQuery(root, loadLocal);
  // The repository on screen stays until its replacement has been read, so
  // an account change does not blank the workspace.
  const kept = useRef<{ root: string; value: Local | null } | null>(null);
  if (!local.loading && !local.error) kept.current = { root, value: local.data };
  const shown = kept.current?.root === root ? kept.current.value : null;
  const adapter = pullRequestAdapter(shown?.provider ?? null);
  const context = useMemo<PullRequestContext | null>(
    () => shown && adapter && shown.account ? { repoRoot: shown.snapshot.repoRoot, provider: shown.provider, account: shown.account } : null,
    [shown, adapter],
  );
  const repositoryKey = context ? `${context.repoRoot}\0${context.provider.host}/${context.provider.repository}\0${accountKey(context.account)}` : null;

  const [filter, setFilterState] = useState<PullRequestFilter>(() => lastFilter.get(root) ?? DEFAULT_PULL_REQUEST_FILTER);
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [openError, setOpenError] = useState<string | null>(null);
  const [requestNote, setRequestNote] = useState<string | null>(null);
  // A new pull request being written (PHASE10B §15), in the detail pane.
  const [creating, setCreating] = useState(false);
  const [createdNote, setCreatedNote] = useState<string | null>(null);
  const [shownRoot, setShownRoot] = useState(root);
  if (shownRoot !== root) {
    // Another repository: its own filter, and no pull request of the last one.
    setShownRoot(root);
    setFilterState(lastFilter.get(root) ?? DEFAULT_PULL_REQUEST_FILTER);
    setLimit(PAGE); setSelected(null); setSearch(""); setOpenError(null); setRequestNote(null); setCreating(false); setCreatedNote(null);
  }
  const setFilter = useCallback((next: PullRequestFilter) => {
    lastFilter.set(root, next);
    setFilterState(next); setLimit(PAGE);
  }, [root]);

  // Requests from Source Control and the Command Center, taken once the
  // repository is known, so a numbered request is checked against it.
  const repoRoot = shown?.snapshot.repoRoot ?? null;
  const ready = active && !local.loading && kept.current?.root === root;
  // The list is read only after a waiting request has been taken, so a
  // filter asked for from the Command Center is the first one read.
  const [checked, setChecked] = useState(false);
  // A finding to draft as a comment (PHASE10B §18), until the view takes it.
  const [comment, setComment] = useState<(PullRequestCommentDraft & { id: number; number: number }) | null>(null);
  const commentId = useRef(0);
  useEffect(() => {
    const take = () => {
      if (!ready) return;
      setChecked(true);
      const request = takePullRequestRequest();
      if (!request) return;
      setRequestNote(null);
      if (request.filter) setFilter(request.filter);
      // A numbered pull request is opened only for the repository shown.
      if (request.number && request.root && request.root !== repoRoot) setRequestNote(`Pull request #${request.number} belongs to another repository than the one shown here, so it was not opened.`);
      else if (request.create && request.root && request.root !== repoRoot) setRequestNote("That branch belongs to another repository than the one shown here, so no pull request was started.");
      else if (request.create) { setCreatedNote(null); setCreating(true); }
      else if (request.number) {
        setCreating(false); setSelected(request.number);
        // Only for the repository it was reviewed in.
        setComment(request.comment && request.root === repoRoot ? { ...request.comment, number: request.number, id: ++commentId.current } : null);
      }
      else if (request.filter) setSelected(null);
    };
    take();
    return onPullRequestRequest(take);
  }, [ready, repoRoot, setFilter]);

  const listKey = checked && repositoryKey ? `${repositoryKey}\0${filter.state}\0${filter.involvement}` : null;
  const list = useProviderRead(listKey && `${listKey}\0${limit}`, (signal) => adapter!.list(context!, filter, limit, signal));
  // Growing the list keeps the rows already shown while more are read.
  const rows = useRef<{ key: string; items: PullRequestSummary[] } | null>(null);
  if (list.data && listKey) rows.current = { key: listKey, items: list.data.items };
  const items = rows.current && rows.current.key === listKey ? rows.current.items : [];
  const now = useNow(active);

  const needle = search.trim().toLocaleLowerCase();
  const filtered = useMemo(() => !needle ? items : items.filter((item) =>
    [`#${item.number}`, item.title, item.head, item.base, item.author?.login ?? "", ...item.labels.map((label) => label.name)].some((value) => value.toLocaleLowerCase().includes(needle))), [items, needle]);

  const browse = async (url: string | null) => {
    if (!url) return;
    setOpenError(null);
    try { await openUrl(url); }
    catch { setOpenError("Could not open your browser. Try again."); }
  };

  const noun = reviewNoun(shown?.provider ?? null);
  const title = noun === "merge request" ? "Merge requests" : "Pull requests";
  const repository = shown?.provider.repository ? `${shown.provider.repository}` : null;
  const stateWord = STATE_FILTERS.find((item) => item.value === filter.state)!.label.toLowerCase();
  const involvement = INVOLVEMENT_FILTERS.find((item) => item.value === filter.involvement)!;
  const listFocus = useRef<HTMLUListElement>(null);
  const moveFocus = (event: React.KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = [...(listFocus.current?.querySelectorAll<HTMLButtonElement>("button.pr-row") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (next) { event.preventDefault(); next.focus(); }
  };

  return (
    <section className="pr-workspace" aria-label={title} data-detail={selected !== null || creating}>
      <header className="pr-header">
        <div className="pr-heading">
          <HugeiconsIcon icon={GitPullRequestIcon} size={15} aria-hidden="true" />
          <h2>{title}</h2>
          {repository && <span className="pr-repository" title={`${shown!.provider.host} / ${repository}`}>{displayEntryName(repository)}<span> · {shown!.provider.host}</span></span>}
        </div>
        <div className="pr-header-actions">
          {context && adapter?.create && <button type="button" className="pr-button pr-new" disabled={creating} onClick={() => { local.refresh(); setCreatedNote(null); setCreating(true); }} title="Propose this folder’s branch: you read what will be created before it is">New pull request</button>}
          <button type="button" className="pr-icon-button" onClick={() => { local.refresh(); list.refresh(); }} disabled={local.loading || list.loading} aria-label={`Refresh ${title.toLowerCase()}`} title={`Read the ${noun}s again`}><HugeiconsIcon icon={Refresh01Icon} size={15} /></button>
          <button type="button" className="pr-icon-button" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`} title="Close"><HugeiconsIcon icon={Cancel01Icon} size={15} /></button>
        </div>
      </header>

      {local.loading && !shown ? <p className="pr-note" role="status">Reading the repository…</p>
        : local.error && !shown ? <div className="pr-empty"><p role="alert">{local.error}</p><button type="button" className="pr-button" onClick={local.refresh}>Try again</button></div>
        : !shown ? <div className="pr-empty"><p>This folder is not a Git repository, so it has no {noun}s.</p></div>
        : !context || !adapter ? <div className="pr-empty">
            <p>{shown.provider.kind === "gitlab" ? "Glyph does not read GitLab merge requests yet. Open them on GitLab." : shown.provider.explanation}</p>
            {reviewListUrl(shown.provider) && <button type="button" className="pr-button" onClick={() => { void browse(reviewListUrl(shown.provider)); }}>Open {noun}s ↗</button>}
            {openError && <p role="alert">{openError}</p>}
          </div>
        : <div className="pr-body">
            <div className="pr-list-pane">
              <div className="pr-filters">
                <div className="pr-segments" role="radiogroup" aria-label="State">
                  {STATE_FILTERS.map((item) => <button key={item.value} type="button" role="radio" aria-checked={filter.state === item.value} onClick={() => setFilter({ ...filter, state: item.value })}>{item.label}</button>)}
                </div>
                <div className="pr-segments pr-segments-quiet" role="radiogroup" aria-label="Whose">
                  {INVOLVEMENT_FILTERS.map((item) => <button key={item.value} type="button" role="radio" aria-checked={filter.involvement === item.value} title={item.detail} onClick={() => setFilter({ ...filter, involvement: item.value })}>{item.label}</button>)}
                </div>
                <input {...EXACT_INPUT} type="search" className="pr-search" data-field="" aria-label={`Filter the ${noun}s already loaded`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter what is loaded…" />
              </div>
              <p className="pr-account"><GitHubRequestAccount repoRoot={context.repoRoot} host={context.provider.host} used={list.data?.account} /></p>
              <div className="pr-list-status" aria-live="polite">
                {list.loading && !items.length ? <span role="status">Reading {noun}s from GitHub…</span>
                  : list.data ? <span data-stale={isStale(list.data.readAt, now)}>
                      {items.length}{list.data.more ? "+" : ""} {stateWord === "all" ? "" : `${stateWord} `}{items.length === 1 && !list.data.more ? noun : `${noun}s`}{needle ? ` · ${filtered.length} match${filtered.length === 1 ? "" : "es"}` : ""} · read {readAge(list.data.readAt, now)}{isStale(list.data.readAt, now) ? ". It may be out of date." : ""}{list.loading ? " · reading again…" : ""}
                    </span>
                  : null}
              </div>
              {list.error && <div className="pr-problem" role="alert">
                <p>{items.length ? `Could not read the ${noun}s again, so this list is an earlier read. ` : ""}{list.error}</p>
                <button type="button" className="pr-button" onClick={list.refresh}>Try again</button>
              </div>}
              {openError && <p className="pr-problem" role="alert">{openError}</p>}
              {requestNote && <p className="pr-problem" role="status">{requestNote}</p>}
              {createdNote && <p className="pr-note pr-created" role="status">{createdNote}</p>}
              {!list.loading && !list.error && list.data && items.length === 0 && <p className="pr-note">
                No {stateWord === "all" ? "" : `${stateWord} `}{noun}s{filter.involvement === "all" ? "" : ` (${involvement.label.toLowerCase()})`} in {displayEntryName(repository ?? "this repository")}.
              </p>}
              {items.length > 0 && filtered.length === 0 && <p className="pr-note">Nothing loaded matches “{search.trim()}”. The filter looks only at what is loaded.</p>}
              <ul className="pr-list" ref={listFocus} onKeyDown={moveFocus}>
                {filtered.map((item) => <li key={item.number}>
                  <button type="button" className="pr-row" aria-current={selected === item.number ? "true" : undefined} onClick={() => { setCreating(false); setSelected(item.number); }}>
                    <span className="pr-row-title"><span className="pr-number">#{item.number}</span> {item.title || "(no title)"}</span>
                    <span className="pr-row-branches"><span title={item.crossRepository && item.headOwner ? `${item.headOwner}:${item.head}` : item.head}>{item.crossRepository && item.headOwner ? `${item.headOwner}:` : ""}{item.head}</span><span aria-hidden="true"> → </span><span className="sr-only"> into </span><span>{item.base}</span></span>
                    <span className="pr-row-meta">
                      <StateMark summary={item} />
                      <span>{item.author ? item.author.login : "unknown author"}</span>
                      {item.updatedAt && <span title={item.updatedAt}>updated {timeAgo(item.updatedAt, now)}</span>}
                      {item.decision && <span className="pr-decision" data-decision={item.decision}>{decisionLabel(item.decision)}</span>}
                      {!item.crossRepository && item.head === shown.branch && <span className="pr-here" title="The branch checked out in this folder">this branch</span>}
                    </span>
                    {item.labels.length > 0 && <span className="pr-row-labels">{item.labels.slice(0, 4).map((label) => <span key={label.name} className="pr-label"><span aria-hidden="true" style={label.color ? { background: label.color } : undefined} />{label.name}</span>)}{item.labels.length > 4 && <span className="pr-label">+{item.labels.length - 4}</span>}</span>}
                  </button>
                </li>)}
              </ul>
              {list.data?.more && <div className="pr-more">
                {limit < MAX_LIST
                  ? <button type="button" className="pr-button" disabled={list.loading} onClick={() => setLimit((value) => Math.min(MAX_LIST, value + PAGE))}>{list.loading ? "Reading…" : `Load ${PAGE} more`}</button>
                  : <p className="pr-note">Glyph lists {MAX_LIST} at most. Narrow the list with a filter, or open the rest on GitHub.</p>}
              </div>}
            </div>
            <div className="pr-detail-pane">
              {creating && adapter.create
                ? <PullRequestCreator key={`${repositoryKey}\0${shown.branch}`} adapter={adapter} context={context} snapshot={shown.snapshot} branch={shown.branch} draftKey={`${repositoryKey}\0${shown.branch}`}
                    onClose={() => setCreating(false)}
                    onFolderChanged={local.refresh}
                    onCreated={(created) => {
                      list.refresh();
                      if (!created) return;
                      setCreating(false);
                      setCreatedNote(created.note);
                      if (created.number) setSelected(created.number);
                    }} />
                : selected === null
                ? <div className="pr-placeholder"><HugeiconsIcon icon={GitPullRequestIcon} size={22} aria-hidden="true" /><p>Choose a {noun} to read its description, changes, checks and reviews.</p><p>Glyph reads GitHub only when you ask, and publishes only what you confirm.</p></div>
                : <PullRequestView key={`${repositoryKey}\0${selected}`} adapter={adapter} context={context} number={selected} repositoryKey={repositoryKey!} localBranch={shown.branch} listed={list.data?.items.find((item) => item.number === selected) ?? null} now={now} onBack={() => setSelected(null)} onChanged={list.refresh}
                  draftComment={comment?.number === selected ? comment : null} onDraftTaken={() => setComment(null)} />}
            </div>
          </div>}
    </section>
  );
}
