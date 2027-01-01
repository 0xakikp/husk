import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDataTransferVerticalIcon, ArrowDown01Icon, Cancel01Icon, FolderGitTwoIcon, FolderTreeIcon, GitBranchIcon, ListViewIcon,
  MinusSignIcon, PlusSignIcon, Refresh01Icon, Search01Icon, SparklesIcon, Tick02Icon,
} from "@hugeicons/core-free-icons";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Modal } from "../components/Modal";
import { HuskContextMenu, HuskContextMenuTrigger, HuskContextMenuContent, HuskContextMenuItem, HuskContextMenuSeparator } from "../components/HuskContextMenu";
import { commandCenterShortcut, useOpenCommandCenter } from "../shell/menuShortcuts";
import { copyMenuText } from "../components/copyMenuText";
import { PanelHeader } from "../shell/PanelHeader";
import { getWorkspaceRoot, useWorkspaceRoot } from "../workspace/store";
import { toast } from "../toast";
import { getUnsavedPathWithin } from "../editor/dirtyStore";
import { onRepositoryFilesChanged } from "../editor/fileChanges";
import { usePrefs } from "../settings/preferences";
import { detectReviewProvider, type ReviewProvider } from "./review";
import type { PullRequestRequest } from "./pullRequestRequests";
import { canStageDiffHunks, stageDiffHunk } from "./patches";
import { GitDiffView } from "./GitDiffView";
import { ConflictReview } from "./ConflictReview";
import { ConflictOperationBar } from "./ConflictOperation";
import { abortOperation, conflictOperation, takeConflictSide, OPERATION_NAME, type ConflictOperation } from "./conflicts";
import { GitActionsMenu } from "./GitActionsMenu";
import {
  repositorySnapshot, stageFiles, unstageFiles, filePaths, stagePaths, commit, push, pull, fetch as gitFetch,
  diffFile, diffUntrackedFile, worktreeLink, type GitFile, type RepositorySnapshot,
} from "./client";
import "./SourceControlPanel.css";
import { onAiReviewRequest, takeAiReviewRequest, type AiReviewRequest } from "./aiReviewRequests";
import { onCommitIdentityRequest, takeCommitIdentityRequest } from "./identityRequests";
import { checkPublish, describePublishReason, useNamedBranchesVersion, visibleRefName, type PublishReason, type PublishTarget } from "./publishGuard";
import { EXACT_INPUT } from "./exactInput";
import { LINKED_WORKTREE, NO_COMMITS_YET, changesLabel, headLabel, sharedHistoryPath, upstreamDetail, upstreamLabel as describeUpstream } from "./repositoryWording";
import { noteObservedHead } from "./observedHeads";
import { readCommitAuthor } from "./commitIdentity";
import { CommitIdentityLine, type IdentityRequest } from "./CommitIdentityLine";
import { RepositoryAccountLine, useRepositoryIdentities } from "./RepositoryAccountLine";
import { checkPushAccount, pushMismatchText, sameMismatch, PUSH_MISMATCH_HELP, type PushMismatch } from "./repositoryIdentities";
import { useAccountStore } from "../connections/accountAssignments";
import { accountName } from "../connections/connectionModel";
import { closeRepository, useOpenedRepository, type OpenedRepository } from "./openedRepository";
import { WorkspaceRepositoryList } from "./WorkspaceRepositoryList";
import { displayEntryName } from "../explorer/entryNames";
import { ExplorerEntryIcon } from "../explorer/ExplorerEntryIcon";
import { ENTER_KEY, IS_MAC, MOD_KEY, fmtShortcut } from "../lib/platform";
import { groupByFolder, readChangesView, saveChangesView, splitPath, statusWord, type ChangesView } from "./changedFiles";

const HistoryPanel = lazy(() => import("./GitGraphPanel").then((module) => ({ default: module.GitGraphPanel })));
const IssuesPanel = lazy(() => import("./IssuesPanel").then((module) => ({ default: module.IssuesPanel })));
const RepositoryActions = lazy(() => import("./RepositoryActions").then((module) => ({ default: module.RepositoryActions })));
const CheckpointsPanel = lazy(() => import("./CheckpointsPanel").then((module) => ({ default: module.CheckpointsPanel })));
const WorktreesPanel = lazy(() => import("./WorktreesPanel").then((module) => ({ default: module.WorktreesPanel })));
const GitReviewPanel = lazy(() => import("./GitReviewPanel").then((module) => ({ default: module.GitReviewPanel })));
const AiReviewPanel = lazy(() => import("./AiReviewPanel").then((module) => ({ default: module.AiReviewPanel })));
type Props = { onClose?: () => void; inline?: boolean; active?: boolean; onOpenGitGraph?: () => void; onOpenIssues?: () => void; onOpenFile?: (path: string, name: string) => void;
  /** The pull request workspace (PHASE10B §13); absent where there is none. */
  onOpenPullRequests?: (request?: PullRequestRequest) => void };
type Workflow = "branches" | "publish" | "stash" | "checkpoints" | "worktrees" | "incoming" | "outgoing" | "provider" | "ai-review";
type Draft = { busy: boolean; suggestion: string | null; note: string | null; error: string | null };
const NO_DRAFT: Draft = { busy: false, suggestion: null, note: null, error: null };
type Preview = { file: GitFile; staged: boolean; text: string; loading: boolean; error?: string };
const errorText = (error: unknown) => {
  const text = error instanceof Error ? error.message : "Git could not complete the request.";
  return text.length > 2_000 ? `${text.slice(0, 2_000)}\n… Error details shortened.` : text;
};
/** Returned by an action that asked a question instead of finishing. */
const ASKED = Symbol("asked");
/** A push that asks first: to an important branch, as another account, or both. */
type PushAsk = { target: PublishTarget; reason: PublishReason | null; mismatch: PushMismatch | null };
const visiblePath = (path: string) => path.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
const lastName = (path: string) => displayEntryName(path.replace(/\/+$/, "").split("/").pop() || path);
/** ⌘↵ or Ctrl+Enter: committing from the message box, shown on Commit. */
const COMMIT_SHORTCUT = fmtShortcut(MOD_KEY, ENTER_KEY);
/* Icons keep the Glyph sizes: 14 px beside a line of text, 16 px alone. */
const lineIcon = (icon: Parameters<typeof HugeiconsIcon>[0]["icon"]) => <HugeiconsIcon icon={icon} size={14} strokeWidth={1.7} aria-hidden="true" focusable="false" />;
const soloIcon = (icon: Parameters<typeof HugeiconsIcon>[0]["icon"]) => <HugeiconsIcon icon={icon} size={16} strokeWidth={1.7} aria-hidden="true" focusable="false" />;
const within = (path: string, folder: string) => Boolean(folder) && path.startsWith(`${folder.replace(/\/+$/, "")}/`);
/** Why the Context Bar's request for the terminal's repository opened
 *  nothing here. Two repositories with one name are told apart by path. */
function elsewhereText(root: string, shown: string, workspace: string, fromList: boolean): string {
  const [terminal, here] = lastName(root) === lastName(shown) ? [visiblePath(root), visiblePath(shown)] : [lastName(root), lastName(shown)];
  const how = fromList ? `Go back to the repositories in ${lastName(workspace)} and open ${terminal} to choose its account.`
    : `Open ${terminal} as the workspace to choose its account.`;
  return `The terminal is in ${terminal}, but Source Control shows ${here}, so nothing was opened or changed. ${how}`;
}

export function SourceControlPanel(props: Props) {
  const workspace = useWorkspaceRoot();
  // A repository opened from a workspace folder that holds several.
  const opened = useOpenedRepository(workspace);
  const target = opened?.root ?? workspace;
  const drafts = useRef(new Map<string, string>());
  const [localPanel, setLocalPanel] = useState<"history" | "issues" | null>(null);
  const onMessage = (value: string) => {
    if (value) drafts.current.set(target, value);
    else drafts.current.delete(target);
  };
  // Navigation fallbacks never inject commands into a busy or remote terminal.
  if (localPanel) return <Suspense fallback={<div className="git-panel-empty">Loading…</div>}>
    {localPanel === "history" ? <HistoryPanel onClose={() => setLocalPanel(null)} /> : <IssuesPanel onClose={() => setLocalPanel(null)} />}
  </Suspense>;
  return <RepositoryPanel key={`${workspace}\0${target}`} {...props} workspace={workspace} opened={opened}
    initialMessage={drafts.current.get(target) ?? ""} onMessage={onMessage}
    onOpenGitGraph={props.onOpenGitGraph ?? (() => setLocalPanel("history"))}
    onOpenIssues={props.onOpenIssues ?? (() => setLocalPanel("issues"))} />;
}

function RepositoryPanel({ workspace, opened, initialMessage, onMessage, onClose, inline, active = true, onOpenGitGraph, onOpenIssues, onOpenFile, onOpenPullRequests }: Props & {
  workspace: string; opened: OpenedRepository | null; initialMessage: string; onMessage: (value: string) => void;
}) {
  // The folder Git reads: the opened repository, or else the workspace.
  const cwd = opened?.root ?? workspace;
  const [snapshot, setSnapshot] = useState<RepositorySnapshot | null>(null);
  const openCommandCenter = useOpenCommandCenter();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState(initialMessage);
  const [operation, setOperation] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // A list, or grouped by folder: how the rows are shown, nothing else.
  const [view, setView] = useState<ChangesView>(readChangesView);
  const chooseView = (value: ChangesView) => { setView(value); saveChangesView(value); };
  const [preview, setPreview] = useState<Preview | null>(null);
  const [resolveFile, setResolveFile] = useState<GitFile | null>(null);
  const [conflictOp, setConflictOp] = useState<ConflictOperation | null>(null);
  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [provider, setProvider] = useState<ReviewProvider | null>(null);
  const [draft, setDraft] = useState<Draft>(NO_DRAFT);
  const aiEnabled = usePrefs().aiEnabled;
  const drafting = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const locked = useRef(false);
  const pending = useRef<Promise<void> | null>(null);
  const previewVersion = useRef(0);
  const messageRef = useRef(message);
  messageRef.current = message;
  const updateMessage = (value: string) => { setMessage(value); onMessage(value); };

  useEffect(() => { alive.current = true; return () => { alive.current = false; previewVersion.current += 1; drafting.current?.abort(); }; }, []);
  const refresh = useCallback((): Promise<void> => {
    if (pending.current) return pending.current;
    if (!cwd) { setLoading(false); return Promise.resolve(); }
    setRefreshing(true);
    const request = (async () => {
      try {
        const value = await repositorySnapshot(cwd);
        // What was read, for the Tab Navigator (it never runs Git itself).
        noteObservedHead(value?.repoRoot ?? cwd, value ? headLabel(value) : null);
        if (alive.current) { setSnapshot(value); setError(null); }
      } catch (cause) {
        if (alive.current) { setError(errorText(cause)); setSnapshot(null); }
      } finally {
        if (alive.current) { setLoading(false); setRefreshing(false); }
        pending.current = null;
      }
    })();
    pending.current = request;
    return request;
  }, [cwd]);

  useEffect(() => {
    if (!active) return;
    const update = () => { if (!locked.current && document.visibilityState !== "hidden") void refresh(); };
    update();
    const timer = window.setInterval(update, 10_000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); document.removeEventListener("visibilitychange", update); };
  }, [active, refresh]);

  // A host other than github.com is GitHub once Glyph knows an account on it
  // (an Enterprise Server), so the provider is read again when the hosts of
  // the known accounts change: a check in Settings that finds one, or its
  // removal. Not on other account changes.
  const accounts = useAccountStore().accounts;
  const gitHubHosts = [...new Set(accounts.map((account) => account.host))].sort().join(" ");
  useEffect(() => {
    let cancelled = false;
    setProvider(null);
    if (snapshot?.hasRemote) void detectReviewProvider(snapshot).then((value) => { if (!cancelled) setProvider(value); }).catch(() => {});
    return () => { cancelled = true; };
  }, [snapshot?.repoRoot, snapshot?.branch, snapshot?.upstream, snapshot?.hasRemote, gitHubHosts]);

  const files = snapshot?.files ?? [];
  const conflicts = files.filter((file) => file.conflicted);
  const hasConflicts = conflicts.length > 0;
  // Which stopped operation owns the conflicts, read again with each refresh
  // while there are any (a few local reads; nothing when there are none).
  useEffect(() => {
    let cancelled = false;
    if (!snapshot || !hasConflicts) { setConflictOp(null); return; }
    conflictOperation(snapshot.repoRoot).then((value) => { if (!cancelled) setConflictOp(value); }, () => { if (!cancelled) setConflictOp(null); });
    return () => { cancelled = true; };
  }, [snapshot, hasConflicts]);
  const staged = files.filter((file) => file.staged && !file.conflicted);
  const unstaged = files.filter((file) => file.unstaged && !file.conflicted);
  const disabled = !active || loading || Boolean(error) || !snapshot || operation !== null;
  const canCommit = !disabled && staged.length > 0 && conflicts.length === 0 && Boolean(message.trim());
  const canPush = !disabled && !snapshot?.detached && !snapshot?.upstreamGone && Boolean(snapshot?.upstream) && (snapshot?.ahead ?? 0) > 0 && snapshot?.behind === 0;
  const canPull = !disabled && !snapshot?.detached && !snapshot?.upstreamGone && Boolean(snapshot?.upstream) && files.length === 0;

  const runAction = async (label: string, action: (repo: RepositorySnapshot) => Promise<unknown>, after?: () => void): Promise<void> => {
    if (locked.current || disabled || !snapshot) return;
    const reviewed = snapshot;
    locked.current = true;
    setOperation(label);
    try {
      // Bind writes to the displayed repository and recheck branch identity.
      await pending.current;
      const fresh = await repositorySnapshot(cwd);
      if (!alive.current || getWorkspaceRoot() !== workspace) return;
      if (!fresh || fresh.repoRoot !== reviewed.repoRoot || fresh.branch !== reviewed.branch || fresh.detached !== reviewed.detached || fresh.unborn !== reviewed.unborn) {
        throw new Error("The repository or branch changed. Review the refreshed status and try again.");
      }
      if ((["Pulling", "Switching branch", "Creating branch", "Saving stash", "Applying stash"].includes(label) || label.startsWith("Aborting "))
        && (getUnsavedPathWithin(fresh.repoRoot) || getUnsavedPathWithin(cwd) || (opened && getUnsavedPathWithin(opened.folder)))) throw new Error("Save or close unsaved editor files before changing the working tree.");
      // An action that asked a question instead has done nothing yet.
      if (await action(fresh) === ASKED) return;
      toast({ title: label === "Committing" ? "Committed" : `${label} completed`, message: visiblePath(reviewed.repoRoot), variant: "success" });
      if (alive.current) {
        // `after` runs last, so an action may keep the conflict review open.
        previewVersion.current += 1; setPreview(null); setResolveFile(null); after?.();
      }
    } catch (cause) {
      toast({ title: `${label} failed`, message: errorText(cause), variant: "error" });
    } finally {
      // A failed stash apply/pull or a commit hook may still change disk files.
      // Editor subscribers recheck unsaved state before and after each read.
      onRepositoryFilesChanged(reviewed.repoRoot);
      if (cwd !== reviewed.repoRoot) onRepositoryFilesChanged(cwd);
      // Editors may name its files by the path the workspace search found.
      if (opened && opened.folder !== reviewed.repoRoot) onRepositoryFilesChanged(opened.folder);
      if (alive.current) { await refresh(); setOperation(null); }
      locked.current = false;
    }
  };

  /* A subject line from the staged changes, drafted only on request. It goes
     into an empty message box, or is offered beside a message the person has
     already written; committing is always their own step. */
  const draftMessage = async () => {
    if (!snapshot || draft.busy) return;
    drafting.current?.abort();
    const controller = new AbortController();
    drafting.current = controller;
    setDraft({ ...NO_DRAFT, busy: true });
    try {
      const { draftCommitSubject } = await import("./aiReview");
      const subject = await draftCommitSubject(snapshot, controller.signal);
      if (!alive.current || controller.signal.aborted) return;
      if (messageRef.current.trim()) setDraft({ ...NO_DRAFT, suggestion: subject });
      else { updateMessage(subject); setDraft({ ...NO_DRAFT, note: "Drafted by AI from the staged changes. Read and edit it before committing." }); }
    } catch (cause) {
      if (alive.current && !controller.signal.aborted) setDraft({ ...NO_DRAFT, error: errorText(cause) });
    } finally {
      if (drafting.current === controller) drafting.current = null;
    }
  };

  /* The author is read again just before committing. An email Git would take
     from outside its config (the EMAIL variable, or a guess from this
     computer's user and host names) is asked about first: it stays in the
     commit once pushed. `accepted` is the address the person agreed to. */
  const [commitAsk, setCommitAsk] = useState<{ name: string; email: string } | null>(null);
  const [identityVersion, setIdentityVersion] = useState(0);
  const [identityRequest, setIdentityRequest] = useState<IdentityRequest | null>(null);
  const [accountRequest, setAccountRequest] = useState(false);
  /* The Command Center's repository identity, commit identity and GitHub
     account commands, and the Context Bar's GitHub row. A request that names
     the terminal's repository waits until this panel shows a repository and
     opens nothing if it shows another one: it says which, so a choice never
     lands on a repository other than the one asked about. */
  const [elsewhere, setElsewhere] = useState<{ root: string; shown: string } | null>(null);
  const shownRoot = snapshot?.repoRoot ?? null;
  useEffect(() => {
    const take = () => {
      const request = takeCommitIdentityRequest(shownRoot);
      if (!request) return;
      if (request.root && request.root !== shownRoot) { setElsewhere({ root: request.root, shown: shownRoot ?? "" }); return; }
      setElsewhere(null);
      if (request.kind === "account") setAccountRequest(true);
      else setIdentityRequest(request.kind);
    };
    take();
    return onCommitIdentityRequest(take);
  }, [shownRoot]);
  const commitAskId = useId();
  const commitAskRef = useRef<HTMLDivElement>(null);
  const commitButtonRef = useRef<HTMLButtonElement>(null);
  const returnToCommit = useRef(false);
  useEffect(() => {
    if (commitAsk) commitAskRef.current?.focus();
    else if (returnToCommit.current) { returnToCommit.current = false; commitButtonRef.current?.focus(); }
  }, [commitAsk]);
  const cancelCommitAsk = () => { returnToCommit.current = true; setCommitAsk(null); };
  const doCommit = (accepted?: string) => {
    if (!canCommit) return;
    setCommitAsk(null);
    const submitted = message.trim();
    const original = message;
    void runAction("Committing", async (repo) => {
      if (repo.files.some((file) => file.conflicted)) throw new Error("Resolve all conflicts before committing.");
      const before = staged.map((file) => file.path).sort().join("\0");
      const now = repo.files.filter((file) => file.staged).map((file) => file.path).sort().join("\0");
      if (!now || now !== before) throw new Error("The staged file list changed. Review it before committing.");
      const { author } = await readCommitAuthor(repo.repoRoot);
      if (author.status === "missing") throw new Error("No commit author is set for this repository. Set one under “No commit author set” above, or with git config.");
      if (author.status === "fallback" && author.email !== accepted) {
        if (alive.current) setCommitAsk({ name: author.name, email: author.email });
        return ASKED;
      }
      await commit(submitted, repo.repoRoot);
    }, () => { if (messageRef.current === original) updateMessage(""); }).finally(() => { if (alive.current) setIdentityVersion((value) => value + 1); });
  };

  const stageReviewed = (rows: GitFile[], repo: RepositorySnapshot) => {
    const selected = new Set(rows.map((file) => file.path));
    if (repo.files.some((file) => selected.has(file.path) && file.conflicted)) throw new Error("A selected file now has conflicts. Review its resolution before staging.");
    return stageFiles(rows.flatMap(stagePaths), repo.repoRoot);
  };

  const showDiff = async (file: GitFile, stagedSide: boolean) => {
    if (!snapshot) return;
    setResolveFile(null);
    const version = ++previewVersion.current;
    const cwd = snapshot.repoRoot;
    setPreview({ file, staged: stagedSide, text: "", loading: true });
    try {
      const text = file.index === "?" ? await diffUntrackedFile(file.path, cwd) : await diffFile(file.path, stagedSide, cwd, file.originalPath);
      if (alive.current && version === previewVersion.current) setPreview({ file, staged: stagedSide, text, loading: false });
    } catch (cause) {
      if (alive.current && version === previewVersion.current) setPreview({ file, staged: stagedSide, text: "", loading: false, error: errorText(cause) });
    }
  };

  const openWorkingFile = (file: GitFile) => {
    if (!snapshot || !onOpenFile) return;
    onOpenFile(`${snapshot.repoRoot.replace(/\/$/, "")}/${file.path}`, file.path.split("/").pop() || file.path);
  };
  /* An AI review opened from the editor or a pull request carries what to
     review; the menu's opens without one. The id remounts the panel. */
  const [aiRequest, setAiRequest] = useState<{ id: number; request: AiReviewRequest | null }>({ id: 0, request: null });
  const openAiReview = (request: AiReviewRequest | null) => { setAiRequest((current) => ({ id: current.id + 1, request })); setWorkflow("ai-review"); };
  const openWorkflow = (value: Workflow) => value === "ai-review" ? openAiReview(null) : setWorkflow(value);
  useEffect(() => {
    // One asked for while AI is off is dropped, so it never opens later.
    const take = () => { const request = takeAiReviewRequest(); if (request && aiEnabled) openAiReview(request); };
    take();
    return onAiReviewRequest(take);
  }, [aiEnabled]);
  const openConflict = (file: GitFile) => { previewVersion.current++; setPreview(null); setResolveFile(file); };
  const doPull = () => void runAction("Pulling", (repo) => {
    if (repo.files.length || !repo.upstream || repo.upstream !== snapshot?.upstream || repo.upstreamGone) throw new Error("Working tree or upstream changed. Review it before pulling.");
    return pull(repo.repoRoot);
  });

  /* A linked worktree is marked beside the branch. Whether it is one changes
     only with the repository, so it is read then and not on each refresh. */
  const [worktree, setWorktree] = useState<{ root: string; linked: boolean; commonDir: string } | null>(null);
  const repoRoot = snapshot?.repoRoot;
  useEffect(() => {
    if (!repoRoot) return;
    let cancelled = false;
    worktreeLink(repoRoot).then((link) => { if (!cancelled) setWorktree({ root: repoRoot, ...link }); }, () => { if (!cancelled) setWorktree(null); });
    return () => { cancelled = true; };
  }, [repoRoot]);
  const linkedWorktree = worktree?.linked && worktree.root === repoRoot ? worktree : null;

  /* The identities this repository acts with (PHASE10B §12): read with the
     repository and its push remote, after each commit attempt, and when the
     account line opens; never on the 10 s refresh. */
  const identities = useRepositoryIdentities(snapshot?.repoRoot ?? null, snapshot?.upstreamRemote ?? null, identityVersion);

  /* Pushing asks first when it goes to an important branch (the remote's
     recorded default, or one named for this repository), or when it will
     sign in as someone other than the GitHub account assigned here. The
     branch reason is read when the upstream changes, for the marker and the
     button's ellipsis; both are read again when Push is pressed, and the
     account again when a question is confirmed. The 10 s refresh reads
     neither. */
  const pushTarget: PublishTarget | null = snapshot?.upstreamRemote && snapshot.upstreamRef?.startsWith("refs/heads/") && !snapshot.upstreamGone
    ? { remote: snapshot.upstreamRemote, branch: snapshot.upstreamRef.slice("refs/heads/".length) } : null;
  const pushTargetKey = pushTarget && snapshot ? `${snapshot.repoRoot}\0${pushTarget.remote}\0${pushTarget.branch}` : "";
  const namedVersion = useNamedBranchesVersion();
  const [pushGuard, setPushGuard] = useState<PublishReason | null>(null);
  const [pushAsk, setPushAsk] = useState<PushAsk | null>(null);
  const pushAskId = useId();
  const pushAskRef = useRef<HTMLDivElement>(null);
  const pushButtonRef = useRef<HTMLButtonElement>(null);
  const returnToPush = useRef(false);
  useEffect(() => {
    setPushAsk(null);
    if (!pushTarget || !snapshot) { setPushGuard(null); return; }
    let cancelled = false;
    checkPublish(pushTarget, snapshot.repoRoot).then((reason) => { if (!cancelled) setPushGuard(reason); }, () => { if (!cancelled) setPushGuard(null); });
    return () => { cancelled = true; };
    // pushTargetKey stands for the target and repository.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushTargetKey, namedVersion]);
  useEffect(() => {
    if (pushAsk) pushAskRef.current?.focus();
    else if (returnToPush.current) { returnToPush.current = false; pushButtonRef.current?.focus(); }
  }, [pushAsk]);
  const cancelPushAsk = () => { returnToPush.current = true; setPushAsk(null); };
  /* `checked` is the target whose reason was read; the push goes there or
     nowhere. Without one, push() refuses and explains (no remote branch).
     `asked` is a question the person confirmed: if the account the push
     signs in as is no longer what it said, it is asked again instead. */
  const runPush = (checked: PublishTarget | null, asked?: PushAsk) => void runAction("Pushing", async (repo) => {
    if (!repo.upstream || repo.upstream !== snapshot?.upstream || repo.upstreamGone || repo.behind > 0) throw new Error("Upstream changed or has incoming commits. Fetch and review before pushing.");
    if (checked && (repo.upstreamRemote !== checked.remote || repo.upstreamRef !== `refs/heads/${checked.branch}`)) throw new Error("Upstream changed. Review the refreshed status and try again.");
    if (asked && checked) {
      const now = await checkPushAccount(repo.repoRoot, checked.remote);
      if (!sameMismatch(now, asked.mismatch) && (now || asked.reason)) {
        if (alive.current) setPushAsk({ ...asked, mismatch: now });
        return ASKED;
      }
    }
    return push(repo.repoRoot);
  });
  const requestPush = async () => {
    if (!snapshot || !canPush) return;
    if (!pushTarget) { runPush(null); return; }
    let reason: PublishReason | null;
    let mismatch: PushMismatch | null;
    try { [reason, mismatch] = await Promise.all([checkPublish(pushTarget, snapshot.repoRoot), checkPushAccount(snapshot.repoRoot, pushTarget.remote)]); }
    catch (cause) {
      // Fail closed: an unreadable record never becomes "not important",
      // and an unreadable account never becomes "the assigned one".
      toast({ title: "Pushing failed", message: `Glyph could not check ${visibleRefName(pushTarget.remote)}/${visibleRefName(pushTarget.branch)} before pushing: ${errorText(cause)}`, variant: "error" });
      return;
    }
    if (!alive.current) return;
    setPushGuard(reason);
    if (reason || mismatch) setPushAsk({ target: pushTarget, reason, mismatch });
    else runPush(pushTarget);
  };
  const pushAskTitle = (ask: PushAsk) => `Push ${snapshot?.ahead ?? 0} commit${snapshot?.ahead === 1 ? "" : "s"} to ${visibleRefName(ask.target.remote)}/${visibleRefName(ask.target.branch)}${ask.mismatch?.uses ? ` as ${accountName({ host: ask.mismatch.assigned.host, login: ask.mismatch.uses }, accounts)}` : ""}?`;
  const pushAskConfirm = (ask: PushAsk) => `Push${ask.reason ? ` to ${visibleRefName(ask.target.remote)}/${visibleRefName(ask.target.branch)}` : ""}${ask.mismatch ? ask.mismatch.uses ? ` as ${accountName({ host: ask.mismatch.assigned.host, login: ask.mismatch.uses }, accounts)}` : " anyway" : ""}`;

  // The picker names the branch; a branch without commits says so beside it.
  const branchLabel = snapshot ? headLabel({ ...snapshot, unborn: false }) : "—";
  const upstreamLabel = snapshot ? describeUpstream(snapshot) : "";
  const pushHint = !snapshot?.upstream ? "Configure an upstream before pushing" : snapshot.upstreamGone ? "The upstream ref is unavailable; fetch or repair tracking first"
    : snapshot.detached ? "Check out a branch before pushing" : snapshot.behind > 0 ? "Remote-tracking branch is ahead; reconcile before pushing" : snapshot.ahead === 0 ? "No outgoing commits at the last fetch" : `Push ${snapshot.ahead} commit(s) to ${snapshot.upstream}`;
  /* The repositories in a workspace folder that is not one: searched when
     the list first shows and when the person refreshes, never on the 10 s
     status refresh. */
  const [searches, setSearches] = useState(0);
  const searchAgain = () => setSearches((value) => value + 1);
  const listing = Boolean(workspace) && !opened && !loading && !error && !snapshot;
  const parentName = displayEntryName(workspace.replace(/\/+$/, "").split("/").pop() || workspace);
  const back = opened && <div className="git-parent">
    <button type="button" className="git-text-button" disabled={operation !== null} aria-label={`Back to the repositories in ${parentName}`} title={`Back to the repositories in ${parentName}`} onClick={() => closeRepository(workspace)}><span aria-hidden="true">‹ </span>{parentName}</button>
    <span aria-hidden="true">/</span>
    <span className="git-parent-name" title={visiblePath(opened.root)}>{displayEntryName(opened.relative)}</span>
  </div>;
  const actions = <div className="git-panel-tools">
    <button type="button" className="git-text-button" aria-label="Commit history" title="Browse commits and their changes" onClick={onOpenGitGraph}>History</button>
    <button type="button" className="git-text-button" aria-label="Fetch" title="Fetch remote updates without changing files" disabled={disabled || !snapshot?.hasRemote} onClick={() => void runAction("Fetching", (repo) => gitFetch(repo.repoRoot))}>Fetch</button>
    <GitActionsMenu>
        <button type="button" disabled={refreshing || operation !== null} onClick={() => { if (listing) searchAgain(); void refresh(); }} aria-label="Refresh Git">Refresh local status</button>
        <button type="button" disabled={disabled} onClick={() => openWorkflow("branches")}>Branches…</button>
        <button type="button" disabled={disabled || snapshot?.detached || snapshot?.unborn} onClick={() => openWorkflow("publish")}>Publish / tracking…</button>
        <button type="button" disabled={disabled} onClick={() => openWorkflow("stash")}>Stashes…</button>
        <button type="button" disabled={disabled} title="Save this working tree without changing it, and put files back later" onClick={() => openWorkflow("checkpoints")}>Checkpoints…</button>
        <button type="button" disabled={disabled} title="Work on several branches at once, each in its own folder" onClick={() => openWorkflow("worktrees")}>Worktrees…</button>
        {aiEnabled && <button type="button" disabled={disabled} title="Ask your AI provider to review a change for defects. Glyph shows what would be sent first." onClick={() => openWorkflow("ai-review")}>Review changes with AI…</button>}
        <button type="button" disabled={!canPull} title={files.length ? "Commit or stash changes before pulling" : "Fast-forward only"} aria-label="Pull" onClick={doPull}>Pull · fast-forward only</button>
        {provider?.kind === "github" && onOpenPullRequests && <button type="button" title="Browse this repository’s pull requests: changes, checks and reviews, read from GitHub" onClick={() => onOpenPullRequests()}>Pull requests…</button>}
        <button type="button" disabled={disabled || !snapshot?.hasRemote} onClick={() => openWorkflow("provider")}>{provider?.kind === "github" && onOpenPullRequests ? "This branch’s pull request…" : "Pull / merge request…"}</button>
        {provider?.supportsIssues && <button type="button" aria-label="GitHub issues" onClick={onOpenIssues}>GitHub issues…</button>}
    </GitActionsMenu>
  </div>;

  /* One changed file: the Working set's anatomy (icon, name, folder, status
     code at the end), the whole name opening its diff, and one action. In
     the folder view the folder is its group's heading instead. */
  function fileRow(file: GitFile, side: "staged" | "working" | "conflict", nested: boolean) {
    const code = side === "conflict" ? "!" : side === "staged" ? file.index : file.work === "?" ? "U" : file.work;
    const labelPath = visiblePath(file.path);
    const { folder, name } = splitPath(labelPath);
    const status = side === "conflict" ? "Unresolved conflict" : `${side === "staged" ? "Staged" : "Unstaged"} · ${statusWord(code)}`;
    const selected = preview?.file.path === file.path && preview.staged === (side === "staged");
    const changeStage = () => {
      if (side === "conflict") openConflict(file);
      else void runAction(side === "staged" ? "Unstaging" : "Staging", (repo) => side === "staged" ? unstageFiles(filePaths(file), repo.repoRoot) : stageReviewed([file], repo));
    };
    const stageLabel = side === "conflict" ? "Review marking resolved" : side === "staged" ? "Unstage file" : "Stage file";
    return <HuskContextMenu key={file.path}>
      <HuskContextMenuTrigger asChild><div className="git-file-row" data-selected={selected ? "true" : undefined} data-nested={nested || undefined}>
        <button type="button" className="git-file-name" title={`${file.originalPath ? `${visiblePath(file.originalPath)} → ` : ""}${labelPath} · ${status}`}
          aria-label={`View ${side} diff for ${labelPath}`} aria-description={status} aria-current={selected || undefined} onClick={() => void showDiff(file, side === "staged")}>
          <ExplorerEntryIcon name={file.path} />
          <span className="git-file-label">{name}</span>
          {!nested && folder && <span className="git-file-folder">{folder}</span>}
          <span className={`git-file-status git-file-status-${side}`} data-code={code} aria-hidden="true">{code}</span>
        </button>
        <button type="button" className="git-file-action" disabled={disabled} title={stageLabel} aria-label={`${side === "conflict" ? "Resolve" : side === "staged" ? "Unstage" : "Stage"} ${labelPath}`} onClick={changeStage}>
          {soloIcon(side === "staged" ? MinusSignIcon : side === "conflict" ? Tick02Icon : PlusSignIcon)}
        </button>
      </div></HuskContextMenuTrigger>
      <HuskContextMenuContent title={labelPath} className="max-w-72">
        <HuskContextMenuItem onSelect={() => void showDiff(file, side === "staged")}>View diff</HuskContextMenuItem>
        <HuskContextMenuItem disabled={disabled} onSelect={changeStage}>{stageLabel}</HuskContextMenuItem>
        <HuskContextMenuItem onSelect={() => void copyMenuText(file.path, "Repository path")}>Copy relative path</HuskContextMenuItem>
        {file.originalPath && <HuskContextMenuItem onSelect={() => void copyMenuText(file.originalPath!, "Original path")}>Copy original path</HuskContextMenuItem>}
        {openCommandCenter && <>
          <HuskContextMenuSeparator />
          <HuskContextMenuItem shortcut={commandCenterShortcut()} onSelect={() => openCommandCenter()}>Command Center…</HuskContextMenuItem>
        </>}
      </HuskContextMenuContent>
    </HuskContextMenu>;
  }

  function fileGroup(label: string, rows: GitFile[], side: "staged" | "working" | "conflict") {
    if (!rows.length) return null;
    const filtered = rows.filter((file) => `${file.path}\n${file.originalPath ?? ""}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
    return <section className="git-file-group" aria-label={label}>
      <header><span>{label} <span className="git-count">{rows.length}</span></span>{side !== "conflict" && <button type="button" className="git-text-button" disabled={disabled} title="Applies to every file in this group, including filtered-out files" onClick={() => void runAction(side === "staged" ? "Unstaging" : "Staging", (repo) => side === "staged" ? unstageFiles(rows.flatMap(filePaths), repo.repoRoot) : stageReviewed(rows, repo))}>{side === "staged" ? "Unstage all" : "Stage all"}</button>}</header>
      {filtered.length === 0 ? <p className="git-filter-empty">No matching files</p>
        : view === "list" ? filtered.map((file) => fileRow(file, side, false))
        : groupByFolder(filtered).map(({ folder, files: grouped }) => {
          if (!folder) return grouped.map((file) => fileRow(file, side, false));
          const shown = visiblePath(folder);
          const cut = shown.lastIndexOf("/");
          // The group is named for assistive technology; its heading is the same words.
          return <div key={`folder:${folder}`} className="git-folder" role="group" aria-label={shown}>
            <div className="git-folder-head" aria-hidden="true" title={shown}>
              <ExplorerEntryIcon name={folder} directory expanded />
              {cut >= 0 && <span className="git-folder-parent">{shown.slice(0, cut + 1)}</span>}<span className="git-folder-name">{shown.slice(cut + 1)}</span>
            </div>
            {grouped.map((file) => fileRow(file, side, true))}
          </div>;
        })}
    </section>;
  }

  if (workflow && snapshot) {
    const content = <Suspense fallback={<div className="git-panel-empty" role="status">Loading Git tools…</div>}>
      {workflow === "branches" || workflow === "publish" || workflow === "stash"
        ? <RepositoryActions key={`${workflow}:${snapshot.repoRoot}:${snapshot.branch}`} snapshot={snapshot} kind={workflow} onClose={() => setWorkflow(null)} onChanged={refresh} runAction={runAction} />
        : workflow === "checkpoints"
        ? <CheckpointsPanel key={snapshot.repoRoot} snapshot={snapshot} onClose={() => setWorkflow(null)} onChanged={refresh} runAction={runAction} />
        : workflow === "worktrees"
        ? <WorktreesPanel key={snapshot.repoRoot} snapshot={snapshot} onClose={() => setWorkflow(null)} onChanged={refresh} runAction={runAction} />
        : workflow === "ai-review"
        ? <AiReviewPanel key={`${snapshot.repoRoot}:${aiRequest.id}`} snapshot={snapshot} request={aiRequest.request} onClose={() => setWorkflow(null)} onOpenFile={onOpenFile}
            onDraftComment={onOpenPullRequests ? (number, comment) => onOpenPullRequests({ number, root: snapshot.repoRoot, comment }) : undefined} />
        : <GitReviewPanel snapshot={snapshot} mode={workflow} onClose={() => setWorkflow(null)} onAiReview={aiEnabled ? openAiReview : undefined}
            onOpenPullRequest={onOpenPullRequests ? (number) => onOpenPullRequests({ number, root: snapshot.repoRoot }) : undefined}
            onCreatePullRequest={onOpenPullRequests ? () => onOpenPullRequests({ create: true, root: snapshot.repoRoot }) : undefined} />}
    </Suspense>;
    return inline ? content : <Modal title="Git tools" onClose={() => setWorkflow(null)} className="git-panel-dialog">{content}</Modal>;
  }

  // A repository is on screen: its breadcrumb is the summary's first line.
  const ready = Boolean(workspace) && !loading && !error && Boolean(snapshot);
  const conflictCount = conflicts.length ? ` · ${conflicts.length} conflict${conflicts.length === 1 ? "" : "s"}` : "";
  const body = <div className="git-panel">
    {inline ? <PanelHeader icon={FolderGitTwoIcon} hue="scm" title="Git" actions={actions} /> : <div className="git-dialog-tools">{actions}</div>}
    {!ready && back}
    {!workspace ? <div className="git-panel-empty">Open a local folder to use source control.</div> : loading ? <div className="git-panel-empty" role="status">Loading repository…</div>
      : error ? <div className="git-panel-empty" role="alert"><strong>Could not read repository</strong><p>{error}</p><button type="button" className="git-button" onClick={() => void refresh()}>Retry</button></div>
      : !snapshot && opened ? <div className="git-panel-empty"><strong>Not a Git working tree</strong><p>{displayEntryName(opened.relative)} is no longer a Git repository.</p><button type="button" className="git-button" onClick={() => closeRepository(workspace)}>Back to the repositories in {parentName}</button></div>
      : !snapshot ? <WorkspaceRepositoryList workspace={workspace} again={searches} onSearchAgain={searchAgain} />
      : <>
        {/* One scroll for the repository, the commit and the changes, so a
            short sidebar never cuts the summary off; the diff stays below. */}
        <div className="git-view">
          {/* 1 · The repository: name, working tree, branch, upstream and the
              GitHub account. Its folder and remote details open below. */}
          <section className="git-repo" aria-label="Repository">
            <div className="git-repo-head">
              {back || <span className="git-repo-name" title={visiblePath(snapshot.repoRoot)}>{soloIcon(FolderGitTwoIcon)}<span className="git-repo-label">{lastName(snapshot.repoRoot)}</span></span>}
              <span className="git-worktree-state" data-state={conflicts.length ? "conflict" : files.length ? "changed" : "clean"} title="Files with staged or unstaged changes in this working tree">{changesLabel(files.length)}{conflictCount}</span>
            </div>
            <div className="git-branch">{lineIcon(GitBranchIcon)}<button type="button" className="git-branch-picker" disabled={disabled} title="Create or switch branches" aria-label={`Branches: ${branchLabel}`} onClick={() => openWorkflow("branches")}><span className="git-branch-name">{branchLabel}</span><HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={2} aria-hidden="true" focusable="false" /></button>{(snapshot.unborn || linkedWorktree) && <span className="git-branch-marks">{snapshot.unborn && <span>{NO_COMMITS_YET}</span>}{snapshot.unborn && linkedWorktree && <span aria-hidden="true">·</span>}{linkedWorktree && <span title={`Shares its history with ${sharedHistoryPath(linkedWorktree.commonDir)}`}>{LINKED_WORKTREE}</span>}</span>}</div>
            <div className="git-sync">
              <div className={snapshot.upstream ? "git-upstream" : "git-upstream git-upstream--none"} title="Ahead/behind counts use the last fetched remote-tracking ref; Glyph does not automatically contact remotes.">{lineIcon(ArrowDataTransferVerticalIcon)}<span>{upstreamLabel}{pushGuard && <span className="git-upstream-guard" title={`${describePublishReason(pushGuard)} Glyph asks before pushing to it.`}> · asks before push</span>}</span></div>
              {snapshot.upstream && !snapshot.upstreamGone && (snapshot.ahead > 0 || snapshot.behind > 0) && <div className="git-review-links">
                {snapshot.ahead > 0 && <button type="button" className="git-text-button" onClick={() => openWorkflow("outgoing")}>Review {snapshot.ahead} outgoing</button>}
                {snapshot.behind > 0 && <button type="button" className="git-text-button" onClick={() => openWorkflow("incoming")}>Review {snapshot.behind} incoming</button>}
              </div>}
            </div>
            {elsewhere && elsewhere.shown === snapshot.repoRoot && <div className="git-account-elsewhere">
              <p className="git-operation-note" role="status">{elsewhereText(elsewhere.root, snapshot.repoRoot, workspace, Boolean(opened) && within(elsewhere.root, workspace))}</p>
              <button type="button" className="git-text-button" aria-label="Dismiss the note about the terminal’s repository" onClick={() => setElsewhere(null)}>Dismiss</button>
            </div>}
            <RepositoryAccountLine repoRoot={snapshot.repoRoot} read={identities.read} workspace={workspace} request={accountRequest} onRequestHandled={() => setAccountRequest(false)} onReload={identities.reload} />
            <details className="git-repo-details">
              <summary>Repository details</summary>
              <dl>
                <dt>Folder</dt>
                <dd className="git-repo-path" title={snapshot.repoRoot}>Local · {visiblePath(snapshot.repoRoot)}</dd>
                {linkedWorktree && <><dt>Worktree</dt><dd>{LINKED_WORKTREE}<span className="git-repo-source">Shares its history with {visiblePath(sharedHistoryPath(linkedWorktree.commonDir))}</span></dd></>}
                <dt>Upstream</dt>
                <dd>{upstreamDetail(snapshot)}{snapshot.upstreamRemote && snapshot.upstreamRef && <span className="git-repo-source">Remote {visibleRefName(snapshot.upstreamRemote)} · {visibleRefName(snapshot.upstreamRef)}</span>}</dd>
                {pushGuard && <><dt>Pushing</dt><dd>Asks first<span className="git-repo-source">{describePublishReason(pushGuard)}</span></dd></>}
              </dl>
            </details>
          </section>
          {/* 2 · The commit: who it is recorded as, the message with Draft
              with AI and the counts in its footer, then Commit and Push. */}
          <section className="git-composer" aria-label="Commit">
            <CommitIdentityLine repoRoot={snapshot.repoRoot} version={identityVersion} disabled={disabled} request={identityRequest} onRequestHandled={() => setIdentityRequest(null)} identities={identities.read} onReloadIdentities={identities.reload} />
            <div className="git-message" data-field="">
              <textarea aria-label="Commit message" aria-keyshortcuts={IS_MAC ? "Meta+Enter" : "Control+Enter"} value={message} onChange={(event) => updateMessage(event.target.value)} placeholder="Describe the staged changes…" rows={2} maxLength={10_000}
                onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing && !event.repeat) { event.preventDefault(); doCommit(); } }} />
              {/* Draft with AI and the counts share the footer; the shortcut
                  is on Commit's own key, so it never reads as the draft's. */}
              <div className="git-message-bar">
                {aiEnabled && <button type="button" className="git-draft-button" disabled={disabled || draft.busy || staged.length === 0} title={staged.length ? "Draft a subject line from the staged changes with AI. Nothing is committed." : "Stage changes to draft a message"} onClick={() => void draftMessage()}>{lineIcon(SparklesIcon)}{draft.busy ? "Drafting…" : "Draft with AI"}</button>}
                <span className="git-commit-meta" title="Staged changes are selected for the next commit. Unstaging keeps your edits.">{staged.length} staged · {unstaged.length} unstaged{conflictCount}</span>
              </div>
            </div>
            {draft.suggestion && <div className="git-draft-suggestion" role="group" aria-label="AI draft"><p><span>AI draft:</span> {draft.suggestion}</p><div><button type="button" className="git-text-button" onClick={() => { updateMessage(draft.suggestion!); setDraft({ ...NO_DRAFT, note: "Drafted by AI from the staged changes. Read and edit it before committing." }); }}>Replace message</button><button type="button" className="git-text-button" onClick={() => setDraft(NO_DRAFT)}>Dismiss</button></div></div>}
            {draft.note && message.trim() && <p className="git-draft-note" role="status">{draft.note}</p>}
            {draft.error && <p className="git-warning" role="alert">{draft.error}</p>}
            {conflicts.length > 0 && <p className="git-warning">Resolve conflicts before committing. Stage all excludes conflicted files. <button type="button" className="git-text-button" onClick={() => openConflict(conflicts[0])}>Review {conflicts.length} conflict{conflicts.length === 1 ? "" : "s"}</button></p>}
            {hasConflicts && conflictOp && <ConflictOperationBar key={conflictOp} operation={conflictOp} disabled={disabled} onAbort={() => runAction(`Aborting the ${OPERATION_NAME[conflictOp]}`, (repo) => abortOperation(repo.repoRoot, conflictOp))} />}
            <div className="git-commit-actions"><button type="button" ref={commitButtonRef} className="git-button git-button-primary git-commit-button" aria-label="Commit staged" title={`Commit the staged changes · ${COMMIT_SHORTCUT} in the message`} disabled={!canCommit || commitAsk !== null} onClick={() => doCommit()}>Commit staged<kbd aria-hidden="true">{COMMIT_SHORTCUT}</kbd></button>{!snapshot.upstream || snapshot.upstreamGone
              ? <button type="button" className="git-button" disabled={disabled || snapshot.detached || snapshot.unborn} title={snapshot.unborn ? "Create the first commit before publishing" : "Review a remote and destination branch before pushing"} onClick={() => openWorkflow("publish")}>{snapshot.upstreamGone ? "Repair tracking" : "Publish branch"}</button>
              : <button type="button" ref={pushButtonRef} className="git-button" disabled={!canPush || pushAsk !== null} title={pushGuard ? `${pushHint}. ${describePublishReason(pushGuard)} Glyph asks first.` : pushHint} onClick={() => void requestPush()}>Push{snapshot.ahead > 0 ? ` ↑${snapshot.ahead}` : ""}{pushGuard ? "…" : ""}</button>}
              {snapshot.behind > 0 && <button type="button" className="git-button" disabled={!canPull} title={files.length ? "Commit or stash your changes before pulling" : "Fast-forward only; no automatic merge or rebase"} onClick={doPull}>Pull ↓{snapshot.behind}</button>}</div>
            {commitAsk && <div className="git-operation-note git-push-ask" role="group" aria-labelledby={commitAskId} tabIndex={-1} ref={commitAskRef}
              onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelCommitAsk(); } }}>
              <p id={commitAskId}><strong>Commit as {visiblePath(commitAsk.name)} &lt;{visiblePath(commitAsk.email)}&gt;?</strong> No email is set in Git config for this repository, so Git would record this one, taken from the EMAIL variable or guessed from this computer’s user and host names. Pushed commits keep it.</p>
              <div className="git-operation-confirm">
                <button type="button" className="git-button" disabled={!canCommit} onClick={() => doCommit(commitAsk.email)}>Commit anyway</button>
                <button type="button" className="git-button" onClick={() => { setCommitAsk(null); setIdentityRequest("form"); }}>Set an author…</button>
                <button type="button" className="git-button" onClick={cancelCommitAsk}>Cancel</button>
              </div>
            </div>}
            {pushAsk && <div className="git-operation-note git-push-ask" role="group" aria-labelledby={pushAskId} tabIndex={-1} ref={pushAskRef}
              onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelPushAsk(); } }}>
              <p id={pushAskId}><strong>{pushAskTitle(pushAsk)}</strong>{pushAsk.reason && <> {describePublishReason(pushAsk.reason)}</>}{pushAsk.mismatch && <> {pushMismatchText(pushAsk.mismatch, accounts)}</>}</p>
              {pushAsk.mismatch && <p>{PUSH_MISMATCH_HELP}</p>}
              <div className="git-operation-confirm">
                <button type="button" className="git-button" disabled={!canPush} onClick={() => { setPushAsk(null); runPush(pushAsk.target, pushAsk); }}>{pushAskConfirm(pushAsk)}</button>
                {pushAsk.mismatch && <button type="button" className="git-button" onClick={() => { setPushAsk(null); setAccountRequest(true); }}>Choose the account…</button>}
                <button type="button" className="git-button" onClick={cancelPushAsk}>Cancel</button>
              </div>
            </div>}
            {operation && <div role="status" className="git-operation">{operation}…</div>}
          </section>
          {/* 3 · The changes: the filter and the view, then each group. */}
          <div className="git-changes">
            {files.length > 0 && <div className="git-changes-bar">
              <label className="git-file-search" data-field="">{lineIcon(Search01Icon)}<input {...EXACT_INPUT} type="search" aria-label="Filter changed files" placeholder={`Filter ${files.length} changed files…`} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
              <div className="git-view-switch" role="group" aria-label="Show changed files">
                <button type="button" aria-pressed={view === "list"} aria-label="As a list" title="Show changed files as a list" onClick={() => chooseView("list")}>{soloIcon(ListViewIcon)}</button>
                <button type="button" aria-pressed={view === "folders"} aria-label="By folder" title="Group changed files by folder" onClick={() => chooseView("folders")}>{soloIcon(FolderTreeIcon)}</button>
              </div>
            </div>}
            <div className="git-files" aria-busy={refreshing}>
              {files.length === 0 ? <div className="git-panel-empty"><strong>Working tree clean</strong><p>{snapshot.unborn ? "No files to commit yet." : "No staged or unstaged changes."}</p></div> : <>{fileGroup("Conflicts", conflicts, "conflict")}{fileGroup("Staged", staged, "staged")}{fileGroup("Changes", unstaged, "working")}</>}
            </div>
          </div>
        </div>
        {resolveFile && <Suspense fallback={<div role="status">Loading conflict review…</div>}><ConflictReview key={resolveFile.path} file={resolveFile} cwd={snapshot.repoRoot} disabled={disabled} operation={conflictOp} onClose={() => setResolveFile(null)}
          onTakeSide={(side, oid, done) => runAction(side === "ours" ? "Using ours" : "Using theirs", (repo) => takeConflictSide(resolveFile.path, side, oid, repo.repoRoot), () => { setResolveFile(resolveFile); done(); })} onOpenFile={onOpenFile ? () => openWorkingFile(resolveFile) : undefined} onResolved={() => runAction("Staging resolution", (repo) => stageFiles(filePaths(resolveFile), repo.repoRoot))} /></Suspense>}
        {preview && <section className="git-diff" aria-label="Diff preview">
          <header><div><strong>{preview.file.index === "?" ? "Untracked file" : preview.staged ? "Staged changes" : "Working-tree changes"}</strong><span title={preview.file.path}>{visiblePath(preview.file.path)}</span></div><button type="button" className="git-icon-button" aria-label="Refresh diff" title="Read the diff again" onClick={() => void showDiff(preview.file, preview.staged)}>{soloIcon(Refresh01Icon)}</button><button type="button" className="git-icon-button" aria-label="Close diff" title="Close the diff" onClick={() => { previewVersion.current += 1; setPreview(null); }}>{soloIcon(Cancel01Icon)}</button></header>
          {preview.file.originalPath && <div className="git-diff-rename">{visiblePath(preview.file.originalPath)} → {visiblePath(preview.file.path)}</div>}
          {preview.loading ? <div className="git-diff-note" role="status">Loading diff…</div> : preview.error ? <div className="git-diff-note" role="alert">{preview.error}</div> : <GitDiffView text={preview.text} stagingDisabled={disabled}
            onOpenFile={onOpenFile && preview.file.work !== "D" && preview.file.index !== "D" ? () => openWorkingFile(preview.file) : undefined}
            onStageHunk={!preview.staged && canStageDiffHunks(preview.file, preview.text) ? (index) => runAction("Staging selected change", (repo) => stageDiffHunk(preview.file, preview.text, index, repo.repoRoot)) : undefined} />}
          <footer><span>{preview.staged ? "Selected for the next commit" : "Only saved files are shown"}</span><button type="button" className="git-text-button" onClick={async () => { try { await writeText(preview.file.path); toast({ title: "Relative file path copied", variant: "success" }); } catch { toast({ title: "Could not copy path", variant: "error" }); } }}>Copy path</button></footer>
        </section>}
      </>}
  </div>;
  return inline ? body : <Modal title="Source control" icon={FolderGitTwoIcon} onClose={onClose} className="git-panel-dialog">{body}</Modal>;
}
