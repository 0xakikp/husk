import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Folder01Icon, Globe02Icon, CommandIcon, Copy01Icon, GitBranchIcon, GithubIcon, CloudIcon, ContainerIcon, ComputerTerminal02Icon } from "@hugeicons/core-free-icons";
import { SiKubernetes, SiDocker, SiGooglecloud, SiTerraform, SiPython, SiAnaconda, SiPodman } from "@icons-pack/react-simple-icons";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuLabel,
  DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from "../components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { isRepo, status as gitStatus, branchState, worktreeLink, type BranchState } from "../git/client";
import { LINKED_WORKTREE, changesLabel, headLabel, sharedHistoryPath, syncLabel, upstreamDetail } from "../git/repositoryWording";
import { safeTimelineCommand } from "../timeline/commandMetadata";
import { toast } from "../toast";
import { shq } from "../lib/shellQuote";
import { getSessionStatus, subscribeSessionStatus, openTerminalLogs } from "./registry";
import { getTerminalStatus, subscribeTerminalStatus, type TerminalStatusSnapshot } from "./statusBarState";
import { STATUS_TOOLS, STATUS_TOOL_LABELS, STATUS_TOOL_CATALOG, canonicalStatusToolId, statusToolOverrides, detectStatusToolSignals, detectCommandToolActivities, commandToolLabel, isCommandToolId } from "./statusBarTools";
import { useStatusBarPreferences, updateStatusBarPreferences, effectivePins, withMovedPin, withPins, withWorkspacePins, type PinnedStatusTool, type StatusBarMode } from "./statusBarPreferences";
import { useWorkspaceRoot } from "../workspace/store";
import { useSystemVitals } from "./vitals/useSystemVitals";
import { STARTING_TERMINAL, type TerminalSessionStatus } from "./sessionLifecycle";
import { useTerminalContexts } from "./useTerminalContexts";
import { fitStatusTools } from "./fitStatusTools";
import { useFailure } from "./failureStore";
import { openSettingsTo } from "../settings/settingsNavigation";
import { PROVENANCE_DESCRIPTION, PROVENANCE_LABEL, type ContextProvenance } from "./contextProvenance";
import { displayEntryName } from "../explorer/entryNames";
import { accountName } from "../connections/connectionModel";
import { effectiveAccount, useAccountStore } from "../connections/accountAssignments";
import { activeLogin, identitiesMismatch, readRepositoryIdentities, readRepositoryKey, type RepositoryIdentities } from "../git/repositoryIdentities";
import { effectiveName, shortSource } from "../git/RepositoryAccountLine";
import { requestCommitIdentity } from "../git/identityRequests";
import "./TerminalBottomBar.css";

/** Subsecond results show milliseconds; under 10 s keeps one decimal, except
 *  while a command runs (whole seconds, so the clock does not jitter). */
export function formatDuration(ms: number, live = false): string {
  if (!live && ms >= 0 && ms < 1000) return `${Math.round(ms)}ms`;
  if (!live && ms < 10_000) return `${(ms / 1000).toFixed(1).replace(/\.0$/, "")}s`;
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function ProvenanceChip({ provenance }: { provenance: ContextProvenance }) {
  return <span className="terminal-status-provenance" data-provenance={provenance} title={PROVENANCE_DESCRIPTION[provenance]}>{PROVENANCE_LABEL[provenance]}</span>;
}

type GitSummary = { key: string; state: BranchState; changed: number; worktree: { linked: boolean; commonDir: string } | null };
/** One line for the status bar's tooltip and menu: branch, changes, upstream, worktree. */
const gitSummaryText = (git: GitSummary) => [headLabel(git.state), changesLabel(git.changed), upstreamDetail(git.state), git.worktree?.linked ? LINKED_WORKTREE : ""].filter(Boolean).join(" · ");
type BarTool = {
  tool: PinnedStatusTool; label: string; value: string; detail: string;
  /** "pinned" entries appear only in the always-show-pinned mode, with no target. */
  kind: "current" | "configured" | "pinned";
  provenance: ContextProvenance; pinned: boolean;
};
type EntryActions = {
  mode: StatusBarMode; onOpenDetails: () => void; onTogglePin: (tool: PinnedStatusTool, pinned: boolean) => void;
  /** Position among pins, for Move left / Move right (absent when not pinned). */
  pinIndex?: (tool: PinnedStatusTool) => { index: number; count: number } | null;
  onMovePin?: (tool: PinnedStatusTool, delta: -1 | 1) => void;
};

/** A lightweight popover per visible entry. Reads only what the bar already
 *  holds; opening it runs nothing and contacts nothing. */
function ToolEntry({ entry, actions }: { entry: BarTool; actions: EntryActions }) {
  const [open, setOpen] = useState(false);
  const position = actions.pinIndex?.(entry.tool) ?? null;
  const copy = () => {
    void writeText(entry.value).then(() => toast({ title: `${entry.label} value copied`, variant: "info" }))
      .catch(() => toast({ title: "Could not copy", variant: "error" }));
    setOpen(false);
  };
  return <Popover open={open} onOpenChange={setOpen}>
    <Tooltip>
      <TooltipTrigger asChild><PopoverTrigger asChild><span className="terminal-status__tool" data-tool={entry.tool} data-evidence={entry.kind}
        data-mode={actions.mode} tabIndex={0} role="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${entry.label} · ${entry.detail}`}
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen((value) => !value); } }}>
        <ToolIcon tool={entry.tool} />{actions.mode !== "minimal" && <span className="terminal-status__override">{entry.value}</span>}
      </span></PopoverTrigger></TooltipTrigger>
      {!open && <TooltipContent side="top" sideOffset={8} className="terminal-status-tooltip">
        <span className="terminal-status-tooltip__name">{entry.label}</span><span>{entry.detail}</span>
      </TooltipContent>}
    </Tooltip>
    <PopoverContent side="top" align="start" sideOffset={8} className="terminal-status-entry" aria-label={`${entry.label} context`}>
      <div className="terminal-status-entry__head"><span className="terminal-status-menu__tool-icon" aria-hidden="true"><ToolIcon tool={entry.tool} /></span>
        <strong>{entry.label}</strong><ProvenanceChip provenance={entry.provenance} /></div>
      {entry.kind !== "pinned" && <code className="terminal-status-entry__value">{entry.value}</code>}
      <p className="terminal-status-entry__detail">{PROVENANCE_DESCRIPTION[entry.provenance]}</p>
      <div className="terminal-status-entry__actions">
        {entry.kind !== "pinned" && <button type="button" onClick={copy}><HugeiconsIcon icon={Copy01Icon} size={12} />Copy</button>}
        <button type="button" onClick={() => { actions.onTogglePin(entry.tool, !entry.pinned); setOpen(false); }}>{entry.pinned ? "Unpin" : "Pin"}</button>
        {entry.pinned && position && position.count > 1 && actions.onMovePin ? <>
          <button type="button" disabled={position.index === 0} aria-label={`Move ${entry.label} left`} onClick={() => actions.onMovePin!(entry.tool, -1)}>Move left</button>
          <button type="button" disabled={position.index === position.count - 1} aria-label={`Move ${entry.label} right`} onClick={() => actions.onMovePin!(entry.tool, 1)}>Move right</button>
        </> : null}
        <button type="button" onClick={() => { setOpen(false); actions.onOpenDetails(); }}>Details</button>
      </div>
    </PopoverContent>
  </Popover>;
}

function ToolIcon({ tool }: { tool: PinnedStatusTool }) {
  const Brand = ({ kubernetes: SiKubernetes, docker: SiDocker, gcloud: SiGooglecloud, terraform: SiTerraform,
    python: SiPython, conda: SiAnaconda, podman: SiPodman } as Record<string, typeof SiDocker | undefined>)[tool];
  if (Brand) return <Brand size={12} title="" aria-hidden="true" />;
  return <HugeiconsIcon icon={isCommandToolId(tool) ? CommandIcon : tool === "ssh" ? ComputerTerminal02Icon
    : tool === "orbstack" || tool === "colima" ? ContainerIcon : CloudIcon} size={12} strokeWidth={1.75} aria-hidden="true" />;
}

function ToolInformation({ entries, actions }: { entries: BarTool[]; actions: EntryActions }) {
  const onOpenDetails = actions.onOpenDetails;
  const container = useRef<HTMLDivElement>(null);
  const measurer = useRef<HTMLDivElement>(null);
  const [capacity, setCapacity] = useState(entries.length);
  // A clock tick or menu toggle must not restart the observer. Labels can change
  // with an environment update; font loading and container resizing also refit.
  const signature = JSON.stringify([actions.mode, entries.map(({ tool, value }) => [tool, value])]);
  useLayoutEffect(() => {
    const region = container.current, measure = measurer.current;
    if (!region || !measure) return;
    let disposed = false;
    const fit = () => {
      if (disposed) return;
      const available = region.getBoundingClientRect().width;
      const widths = Array.from(measure.querySelectorAll<HTMLElement>("[data-tool-measure]")).map((item) => item.getBoundingClientRect().width);
      // Hidden/unmounted panes have no layout yet. ResizeObserver will refit on
      // reveal; keep all entries available in non-layout test/SSR environments.
      if (!available || widths.some((width) => !width)) return;
      const overflowWidths = Array.from(measure.querySelectorAll<HTMLElement>("[data-overflow-measure]")).map((item) => item.getBoundingClientRect().width);
      const gap = parseFloat(getComputedStyle(region).columnGap) || 0;
      const next = fitStatusTools(widths, available, gap, overflowWidths);
      setCapacity((previous) => previous === next ? previous : next);
    };
    fit();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(region); observer?.observe(measure);
    document.fonts?.addEventListener("loadingdone", fit);
    void document.fonts?.ready.then(fit);
    return () => { disposed = true; observer?.disconnect(); document.fonts?.removeEventListener("loadingdone", fit); };
  }, [signature]);
  const visible = entries.slice(0, capacity), overflow = entries.slice(capacity);
  const contents = (entry: BarTool) => <><ToolIcon tool={entry.tool} />{actions.mode !== "minimal" && <span className="terminal-status__override">{entry.value}</span>}</>;
  return <div ref={container} className="terminal-status__tools" role="group" aria-label="Terminal environments">
    <TooltipProvider delayDuration={350}>
      {visible.map((entry) => <ToolEntry key={entry.tool} entry={entry} actions={actions} />)}
      {overflow.length > 0 && <Tooltip>
        <TooltipTrigger asChild><span className="terminal-status__tool-overflow" tabIndex={0} role="button" onClick={onOpenDetails}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpenDetails(); } }}
          aria-label={`${overflow.length} more environments: ${overflow.map(({ label, value }) => `${label}: ${value}`).join("; ")}. Open terminal status details.`}>
          +{overflow.length}
        </span></TooltipTrigger>
        <TooltipContent side="top" sideOffset={8} className="terminal-status-tooltip">
          {overflow.map(({ tool, label, value }) => <span key={tool}>{label}: {value}</span>)}
          <span className="terminal-status-tooltip__hint">All environments are in terminal status details.</span>
        </TooltipContent>
      </Tooltip>}
    </TooltipProvider>
    <div ref={measurer} className="terminal-status__tool-measurer" aria-hidden="true">
      {entries.map((entry) => <span key={entry.tool} className="terminal-status__tool-measure" data-tool-measure>{contents(entry)}</span>)}
      {entries.map((entry, index) => <span key={entry.tool} className="terminal-status__tool-overflow-measure" data-overflow-measure>+{index + 1}</span>)}
    </div>
  </div>;
}

/** Local reads are bound to the pane, provenance and cwd that requested them. */
function useLocalGit(snapshot: TerminalStatusSnapshot | null, connected: boolean) {
  const [result, setResult] = useState<GitSummary | null>(null);
  // Whether the folder is a linked worktree changes only with the folder, so
  // it is read when the folder changes, not on every refresh.
  const worktree = useRef<{ cwd: string; value: GitSummary["worktree"] } | null>(null);
  const cwd = snapshot?.scope === "local" && connected ? snapshot.cwd : null;
  const key = cwd && snapshot ? `${snapshot.leafId}:${snapshot.scopeKey}:${cwd}` : null;
  const busy = Boolean(snapshot?.command) || snapshot?.startedAt != null;
  const completedAt = snapshot?.lastRun?.at;
  useEffect(() => {
    if (!cwd || !key || busy) return;
    let cancelled = false;
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        if (!await isRepo(cwd)) { if (!cancelled) setResult(null); return; }
        if (cancelled) return;
        const known = worktree.current?.cwd === cwd ? worktree.current.value : undefined;
        const [files, state, link] = await Promise.all([gitStatus(cwd), branchState(cwd), known !== undefined ? known : worktreeLink(cwd).catch(() => null)]);
        worktree.current = { cwd, value: link };
        if (!cancelled) setResult({ key, state, changed: files.length, worktree: link });
      } catch { if (!cancelled) setResult(null); }
      finally { pending = false; }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 10_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [key, cwd, busy, completedAt]);
  return key && result?.key === key ? result : null;
}

/** The terminal's repository with its GitHub remote, how a push from it
 *  signs in and gh's active account (PHASE10B §12). Read each time the menu
 *  opens, never on the bar's refresh, from Git's configuration and gh's own
 *  settings on this computer. Nothing contacts GitHub. */
function useTerminalIdentities(cwd: string | null): RepositoryIdentities | null {
  const [read, setRead] = useState<{ cwd: string; value: RepositoryIdentities | null } | null>(null);
  useEffect(() => {
    if (!cwd) return;
    let cancelled = false;
    readRepositoryKey(cwd)
      .then((key) => key ? readRepositoryIdentities(key.root) : null)
      .then((value) => { if (!cancelled) setRead({ cwd, value }); }, () => { if (!cancelled) setRead({ cwd, value: null }); });
    return () => { cancelled = true; };
  }, [cwd]);
  return cwd && read?.cwd === cwd ? read.value : null;
}

export function TerminalBottomBar({ leafId, onSendToTerminal, onOpenSourceControl }: {
  leafId: number | null;
  onSendToTerminal: (text: string) => void;
  onOpenSourceControl: () => void;
}) {
  const snapshot = useSyncExternalStore(
    (listener) => subscribeTerminalStatus(leafId, listener), () => getTerminalStatus(leafId),
  );
  const connection = useSyncExternalStore(
    (listener) => leafId == null ? () => {} : subscribeSessionStatus(leafId, listener),
    () => leafId == null ? STARTING_TERMINAL : getSessionStatus(leafId),
  );
  // A new pane/shell scope cannot inherit another pane's open menu or results.
  return <StatusBarContents key={`${leafId}:${snapshot?.scopeKey ?? "pending"}`} leafId={leafId}
    snapshot={snapshot} connection={connection} onSendToTerminal={onSendToTerminal} onOpenSourceControl={onOpenSourceControl} />;
}

function StatusBarContents({ leafId, snapshot, connection, onSendToTerminal, onOpenSourceControl }: {
  leafId: number | null; snapshot: TerminalStatusSnapshot | null; connection: TerminalSessionStatus;
  onSendToTerminal: (text: string) => void; onOpenSourceControl: () => void;
}) {
  const display = useStatusBarPreferences();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState("");
  const catalogInput = useRef<HTMLInputElement>(null);
  const menuContent = useRef<HTMLDivElement>(null);
  const addIntegration = useRef<HTMLDivElement>(null);
  const summaryId = useId();
  const [clock, setClock] = useState(Date.now);
  const connected = connection.state === "ready";
  const running = connected && (Boolean(snapshot?.command) || snapshot?.startedAt != null);
  const lastRun = snapshot?.lastRun;
  /* While the pane's failure notification is on screen it owns the failure;
     the status bar stays neutral instead of repeating the command and code. */
  const failureShown = useFailure(leafId) != null;
  const failed = connected && !running && !failureShown && lastRun?.exitCode != null && lastRun.exitCode !== 0;
  const command = running ? snapshot?.command ?? "" : lastRun?.command ?? "";
  const safe = command ? safeTimelineCommand(command) : null;
  const safeCommand = safe?.display ?? "";
  const duration = running && snapshot?.startedAt != null ? clock - snapshot.startedAt : failureShown ? undefined : lastRun?.durationMs;
  const scope = snapshot?.scope ?? "unknown";
  const target = scope === "local" ? "Local" : scope === "remote" ? `Remote${snapshot?.host ? `: ${snapshot.host}` : ": target unknown"}` : "Scope unverified";
  const directory = snapshot?.cwd;
  const git = useLocalGit(snapshot, connected);
  /* The GitHub account Glyph's own requests use for the terminal's
     repository, and where that comes from. Choosing opens Source Control's
     selector for that repository only. */
  const identities = useTerminalIdentities(detailsOpen && git && directory ? directory : null);
  const accountStore = useAccountStore();
  const githubKey = identities?.key ?? null;
  const githubAs = identities && githubKey ? effectiveAccount(githubKey, githubKey.remote.host, activeLogin(identities.active, githubKey.remote.host), accountStore) : null;
  const githubPush = identities ? identitiesMismatch(identities, accountStore) : null;
  const githubName = githubAs ? effectiveName(githubAs, accountStore.accounts) : "";
  const githubSource = githubAs ? shortSource(githubAs) : "";
  const githubPushName = githubPush?.uses ? accountName({ host: githubPush.assigned.host, login: githubPush.uses }, accountStore.accounts) : "another sign-in";
  const githubRepository = githubKey ? `${displayEntryName(githubKey.remote.owner)}/${displayEntryName(githubKey.remote.name)}` : "";
  const chooseGitHubAccount = () => {
    if (!githubKey) return;
    onOpenSourceControl();
    requestCommitIdentity("account", githubKey.root);
  };
  // Only derive display metadata from commands covered in full by the existing
  // redaction check. Never expose an override from beyond its 480-char limit.
  const toolCommand = safe?.sensitive || command.length > 480 ? "" : command;
  const signals = detectStatusToolSignals(toolCommand);
  const activities = detectCommandToolActivities(toolCommand);
  const workspaceRoot = useWorkspaceRoot() || null;
  const workspaceOwnPins = Boolean(workspaceRoot && display.workspaces?.[workspaceRoot]);
  const mode: StatusBarMode = display.mode ?? "contextual";
  const pinned = [...new Set(effectivePins(display, workspaceRoot).map(canonicalStatusToolId))];
  const currentTools = [...new Set<PinnedStatusTool>([
    ...signals.map((signal) => signal.tool), ...activities.map((activity) => canonicalStatusToolId(activity.id)),
  ])];
  const observedToolIds = [...new Set<PinnedStatusTool>([
    ...currentTools, ...(snapshot?.recentTools ?? []).map((tool) => canonicalStatusToolId(tool.id)),
  ])];
  const relevantTools = [...pinned, ...observedToolIds];
  const contexts = useTerminalContexts(snapshot, connected, {
    kubernetes: relevantTools.includes("kubernetes"),
    docker: relevantTools.includes("docker") || relevantTools.includes("orbstack"),
  });
  const configured = connected && !running && snapshot?.atPrompt && scope === "local" ? contexts : null;
  const observedTools = [...new Set<PinnedStatusTool>([
    ...observedToolIds, ...(configured?.kubernetes ? ["kubernetes" as const] : []), ...(configured?.docker ? ["docker" as const] : []),
  ])].filter((tool) => !pinned.includes(tool));
  const toolEvidence = STATUS_TOOLS.map((tool) => {
    const invocations = signals.filter((signal) => signal.tool === tool);
    const candidate = invocations[0] ? statusToolOverrides(invocations[0]) : [];
    // A compound command does not identify which part is executing. Only show
    // targets when every invocation names the same complete set of overrides.
    const fingerprint = (values: typeof candidate) => JSON.stringify(values.map(({ kind, value }) => [kind, value]).sort());
    const overrides = candidate.length && invocations.every((signal) => fingerprint(statusToolOverrides(signal)) === fingerprint(candidate))
      ? candidate : [];
    return { tool, overrides, hasActivity: invocations.length > 0, ambiguous: invocations.length > 1 && overrides.length === 0 };
  });
  const vitals = useSystemVitals(detailsOpen || display.machineMetrics);

  useEffect(() => {
    if (detailsOpen && catalogOpen) catalogInput.current?.focus();
  }, [detailsOpen, catalogOpen]);

  useEffect(() => {
    if (!running && !detailsOpen) return;
    setClock(Date.now());
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running, detailsOpen, snapshot?.startedAt]);

  /* Readiness is the shell now; the result is the previous command. They are
     shown as two segments so "Ready" never hides, or is hidden by, a failure. */
  const stateLabel = leafId == null ? "No terminal" : !connected
    ? ({ starting: "Starting", "slow-start": "Starting", error: "Connection error", disconnected: "Disconnected", unresponsive: "Not responding", exited: "Exited" } as Record<string, string>)[connection.state]
    : running ? "Running" : snapshot?.atPrompt ? "Ready" : "Shell open";
  const resultLabel = !connected || running || failureShown || !lastRun ? null
    : failed ? `Failed (${lastRun.exitCode})` : lastRun.exitCode === null ? "Result unavailable" : null;
  const stateTitle = !connected ? connection.message || stateLabel
    : safeCommand ? `${running ? "Current" : "Last"} command: ${safeCommand}${lastRun && !running ? ` · ${lastRun.exitCode === null ? "result unavailable" : `exit ${lastRun.exitCode}`}` : ""} · Open terminal logs`
      : `${snapshot?.atPrompt ? "Shell prompt observed" : "Shell prompt has not been verified"} · Open terminal logs`;
  const openLogs = () => {
    if (leafId == null || !openTerminalLogs(leafId)) toast({ title: "No terminal logs available", variant: "info" });
  };
  const copyDirectory = () => {
    if (!directory) return;
    void writeText(directory).then(() => toast({ title: "Folder copied", message: directory, variant: "info" }))
      .catch(() => toast({ title: "Could not copy folder", variant: "error" }));
  };
  const toolLabel = (tool: PinnedStatusTool) => isCommandToolId(tool) ? commandToolLabel(tool) : STATUS_TOOL_LABELS[tool];
  const configuredValue = (tool: PinnedStatusTool) => tool === "kubernetes" && configured?.kubernetes
    ? `${configured.kubernetes.context}${configured.kubernetes.namespace ? ` / ${configured.kubernetes.namespace}` : ""}`
    : tool === "docker" && configured?.docker ? configured.docker.context : null;
  const configuredDetail = (tool: PinnedStatusTool) => tool === "kubernetes" && configured?.kubernetes
    ? `Configured context: ${configured.kubernetes.context}${configured.kubernetes.namespace ? ` · namespace: ${configured.kubernetes.namespace}` : ""}. Read from this terminal's local configuration at the prompt. Configured does not mean connected; command flags can override it.`
    : tool === "docker" && configured?.docker
      ? `Selected context: ${configured.docker.context}. Read from this terminal's ${configured.docker.source === "shell" ? "shell selection" : "local configuration"} at the prompt. Configured does not mean connected; command flags can override it.` : null;
  const unavailableReason = (tool: PinnedStatusTool) => tool === "kubernetes" ? contexts.kubernetesReason : tool === "docker" ? contexts.dockerReason : null;
  const toolDetail = (tool: PinnedStatusTool) => {
    const configuration = configuredDetail(tool);
    if (configuration) return configuration;
    const evidence = toolEvidence.find((item) => item.tool === tool);
    if (evidence?.overrides.length) return `${running ? "Current" : "Last"} command-selected ${evidence.overrides.map(({ kind, value }) => `${kind}: ${value}`).join(" · ")}. These overrides apply to that command, not necessarily the next one. This is not a verified connection target.`;
    if (evidence?.ambiguous) return `${toolLabel(tool)} has multiple invocations with different or unknown overrides in this command. No single current target can be inferred.`;
    return `${toolLabel(tool)} · ${currentTools.includes(tool) ? `${running ? "Current" : "Last"} command activity` : (snapshot?.recentTools ?? []).some((recent) => canonicalStatusToolId(recent.id) === tool) ? "Earlier activity in this terminal scope" : "Not observed here"}. ${unavailableReason(tool) || "No reliable current target; kept in the menu until one is known."} No account, installation or connection checks. Remote terminals never inherit local defaults.`;
  };
  const toolProvenance = (tool: PinnedStatusTool): ContextProvenance => {
    if (configuredValue(tool)) return "local-config";
    const evidence = toolEvidence.find((item) => item.tool === tool);
    if (evidence?.overrides.length) return "command-selected";
    if (evidence?.ambiguous) return "unknown";
    if (currentTools.includes(tool) || (snapshot?.recentTools ?? []).some((recent) => canonicalStatusToolId(recent.id) === tool)) return "activity";
    return "unknown";
  };
  const toolSummary = (tool: PinnedStatusTool) => {
    const value = configuredValue(tool);
    if (value) return `Configured · ${value}`;
    const evidence = toolEvidence.find((item) => item.tool === tool);
    if (evidence?.overrides.length) return `${running ? "Current" : "Last"} ${evidence.overrides.map(({ kind, value }) => `${kind}: ${value}`).join(" · ")}`;
    if (evidence?.ambiguous) return "Mixed / unknown targets";
    if (currentTools.includes(tool)) return `${running ? "Current" : "Last"} command · activity only`;
    return (snapshot?.recentTools ?? []).some((recent) => canonicalStatusToolId(recent.id) === tool) ? "Earlier activity" : unavailableReason(tool) || "Not observed here · no target to show";
  };
  // The bar is an environment summary, not an installed-tool inventory. Only
  // current command selectors or relevant, resolved idle configurations qualify.
  // Last-command values stay in details, even when their tool is pinned.
  const barEntries: BarTool[] = running ? toolEvidence.filter(({ overrides }) => overrides.length > 0).map(({ tool, overrides }) => ({
    tool, label: toolLabel(tool), value: overrides.map(({ value }) => value).join(" / "), detail: toolDetail(tool), kind: "current" as const,
    provenance: "command-selected" as const, pinned: pinned.includes(tool),
  })) : (["kubernetes", "docker"] as const).flatMap((tool) => {
    const value = configuredValue(tool);
    return value ? [{ tool, label: toolLabel(tool), value, detail: configuredDetail(tool)!, kind: "configured" as const, provenance: "local-config" as const, pinned: pinned.includes(tool) }] : [];
  });
  /* Always-show-pinned: a pinned tool without a target appears by name only.
     It never borrows the last command's selector as if it were current. */
  if (mode === "pinned") for (const tool of pinned) {
    if (barEntries.some((entry) => entry.tool === tool) || (tool === "orbstack" && barEntries.some((entry) => entry.tool === "docker"))) continue;
    const provenance = toolProvenance(tool) === "activity" ? "activity" : "unknown";
    barEntries.push({ tool, label: toolLabel(tool), value: toolLabel(tool), detail: `${toolLabel(tool)} · pinned · no current target`, kind: "pinned", provenance, pinned: true });
  }
  // Pinned entries first, in the person's pin order; then everything else as found.
  const pinRank = (tool: PinnedStatusTool) => {
    const index = pinned.indexOf(tool);
    if (index >= 0) return index;
    return tool === "docker" && pinned.includes("orbstack") ? pinned.indexOf("orbstack") : Number.POSITIVE_INFINITY;
  };
  barEntries.sort((left, right) => pinRank(left.tool) - pinRank(right.tool));
  const movePin = (tool: PinnedStatusTool, delta: -1 | 1) => updateStatusBarPreferences(withMovedPin(display, workspaceRoot, tool, delta));
  const setPinned = (tool: PinnedStatusTool, checked: boolean) => {
    const restoreFocus = document.activeElement?.getAttribute("data-status-tool") === tool;
    updateStatusBarPreferences(withPins(display, workspaceRoot,
      checked ? [...new Set([...pinned, tool])] : pinned.filter((value) => value !== tool)));
    if (restoreFocus) requestAnimationFrame(() => {
      const row = Array.from(menuContent.current?.querySelectorAll<HTMLElement>("[data-status-tool]") ?? [])
        .find((element) => element.getAttribute("data-status-tool") === tool);
      (row ?? addIntegration.current)?.focus();
    });
  };
  const toolRow = (tool: PinnedStatusTool) => <DropdownMenuCheckboxItem key={tool} checked={pinned.includes(tool)}
    className="husk-context-menu-item terminal-status-menu__tool terminal-status-menu__observed-tool" data-status-tool={tool}
    aria-label={`Pin ${toolLabel(tool)}`} aria-describedby={`${summaryId}-${tool}`} title={toolDetail(tool)}
    onCheckedChange={(checked) => setPinned(tool, checked === true)} onSelect={(event) => event.preventDefault()}
    onKeyDown={(event) => {
      // Alt+↑/↓ reorders a pinned row, keeping focus on it.
      if (!event.altKey || !pinned.includes(tool) || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      event.preventDefault(); event.stopPropagation();
      movePin(tool, event.key === "ArrowUp" ? -1 : 1);
      requestAnimationFrame(() => menuContent.current?.querySelector<HTMLElement>(`[data-status-tool="${tool}"]`)?.focus());
    }}
    aria-keyshortcuts={pinned.includes(tool) ? "Alt+ArrowUp Alt+ArrowDown" : undefined}>
    <span className="terminal-status-menu__tool-row"><span className="terminal-status-menu__tool-name"><span className="terminal-status-menu__tool-icon" data-tool={tool} aria-hidden="true"><ToolIcon tool={tool} /></span>{toolLabel(tool)}<ProvenanceChip provenance={toolProvenance(tool)} /></span><span id={`${summaryId}-${tool}`} className="terminal-status-menu__hint">{toolSummary(tool)}</span></span>
  </DropdownMenuCheckboxItem>;
  const catalog = [
    ...STATUS_TOOL_CATALOG,
    ...[...new Set([...pinned, ...observedTools])].filter((id) => !STATUS_TOOL_CATALOG.some((entry) => entry.id === id))
      .map((id) => ({ id, label: toolLabel(id), category: "tools", executables: [id.replace(/^cli:/, "")] })),
  ];
  const query = catalogQuery.trim().toLocaleLowerCase();
  const matches = catalog.filter((entry) => [entry.label, entry.category, ...entry.executables].some((value) => value.toLocaleLowerCase().includes(query)));
  const categories: Record<string, string> = { cloud: "Cloud", containers: "Containers & VMs", infrastructure: "Infrastructure", development: "Development", connections: "Connections", databases: "Databases", tools: "Other tools" };
  const backToDetails = () => {
    setCatalogOpen(false);
    setCatalogQuery("");
    requestAnimationFrame(() => addIntegration.current?.focus());
  };
  const machineText = vitals ? `CPU ${Math.round(vitals.cpu_percent)}% · RAM ${(vitals.mem_used_mb / 1024).toFixed(1)} / ${(vitals.mem_total_mb / 1024).toFixed(1)} GiB` : "Metrics unavailable";

  return <div data-command-bar className="terminal-status" role="group" aria-label="Focused terminal status"
    onDrop={(event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!connected || running || leafId == null) return;
      const paths = Array.from(event.dataTransfer.files, file => (file as File & { path?: string }).path || file.name);
      // PTY control characters can submit input even inside shell quotes.
      if (paths.some(path => /[\x00-\x1f\x7f-\x9f]/.test(path))) {
        toast({ title: "Cannot insert paths containing control characters", variant: "error" });
        return;
      }
      if (paths.length) onSendToTerminal(paths.map(shq).join(" "));
    }} onDragOver={(event) => event.preventDefault()}>
    <div className="terminal-status__main">
      <button type="button" className="terminal-status__state" data-state={running ? "running" : connected ? "idle" : "unavailable"} data-result={failed ? "failed" : undefined}
        onClick={openLogs} title={stateTitle} aria-label={`${stateLabel}${resultLabel ? ` · last command ${resultLabel.toLowerCase()}` : ""} · Open terminal logs`}>
        <span className="terminal-status__dot" aria-hidden="true" />
        <span className="terminal-status__state-label">{stateLabel}</span>
        {resultLabel && <span className="terminal-status__result" data-result={failed ? "failed" : "unknown"}>{resultLabel}</span>}
        {(running || failed) && safeCommand && <span className="terminal-status__command">{safeCommand}</span>}
        {connected && duration != null && <span className="terminal-status__duration">· {formatDuration(duration, running)}</span>}
      </button>
      <span className="terminal-status__target" data-scope={scope} title={scope === "remote"
        ? `${target} · Observed terminal target, not the file browser selection. No remote status probes.`
        : scope === "local" ? "Observed local terminal" : "The terminal has not provided enough metadata to establish its scope."}>
        <HugeiconsIcon icon={Globe02Icon} size={11} strokeWidth={1.75} /><span>{target}</span>
      </span>
      {directory && <button type="button" className="terminal-status__directory" onClick={copyDirectory} title={`${scope === "remote" ? "Observed remote" : "Terminal"} folder: ${directory} · Click to copy`}>
        <HugeiconsIcon icon={Folder01Icon} size={11} strokeWidth={1.75} />
        <span>{directory.split(/[\\/]/).filter(Boolean).pop() || directory}</span>
      </button>}
      {git && <button type="button" className="terminal-status__git" onClick={onOpenSourceControl}
        title={`${gitSummaryText(git)} · Open Source Control`}>
        <span className="terminal-status__branch">⑂ {headLabel(git.state)}</span>
        {git.changed > 0 && <span className="terminal-status__warning">{changesLabel(git.changed)}</span>}
        {git.state.ahead > 0 && <span>↑{git.state.ahead}</span>}{git.state.behind > 0 && <span>↓{git.state.behind}</span>}
      </button>}
      {barEntries.length > 0 && <ToolInformation entries={barEntries} actions={{ mode, onOpenDetails: () => setDetailsOpen(true), onTogglePin: setPinned, onMovePin: movePin,
        pinIndex: (tool) => pinned.includes(tool) ? { index: pinned.indexOf(tool), count: pinned.length } : null }} />}
    </div>
    {display.machineMetrics && <span className="terminal-status__machine" title={`This computer (not the remote host) · ${machineText}`}>
      This computer{vitals ? ` · ${Math.round(vitals.cpu_percent)}% CPU` : " · —"}
    </span>}
    <DropdownMenu open={detailsOpen} onOpenChange={(open) => { setDetailsOpen(open); if (!open) { setCatalogOpen(false); setCatalogQuery(""); } }}>
      <DropdownMenuTrigger asChild><button type="button" className="terminal-status__more" aria-label="Terminal status details and preferences" title="Terminal status details and preferences">···</button></DropdownMenuTrigger>
      <DropdownMenuContent ref={menuContent} side="top" align="end" collisionPadding={8} className="husk-context-menu terminal-status-menu"
        aria-label={catalogOpen ? "Add terminal integration" : "Terminal environment"}
        onPointerMoveCapture={(event) => {
          // Hover must not let menu roving-focus interrupt an in-progress search.
          // Clicking a result and keyboard navigation still move focus normally.
          if (catalogOpen && document.activeElement === catalogInput.current) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => { if (catalogOpen) { event.preventDefault(); backToDetails(); } }}>
        {catalogOpen ? <>
          <DropdownMenuItem className="husk-context-menu-item terminal-status-menu__back" onSelect={(event) => { event.preventDefault(); backToDetails(); }}>← Terminal environment</DropdownMenuItem>
          <DropdownMenuLabel>Add integration<span className="terminal-status-menu__label-hint">Pin tools</span></DropdownMenuLabel>
          <div className="terminal-status-menu__search-wrap"><input ref={catalogInput} className="terminal-status-menu__search" type="search"
            aria-label="Search integrations" placeholder="Search tools, CLIs, categories…" value={catalogQuery}
            onChange={(event) => setCatalogQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" || event.key === "Tab") return;
              // Radix's menu typeahead must not consume letters/spaces in the search.
              event.stopPropagation();
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const rows = menuContent.current?.querySelectorAll<HTMLElement>("[data-catalog-tool]");
                (event.key === "ArrowDown" ? rows?.[0] : rows?.[rows.length - 1])?.focus();
              }
            }} /></div>
          <div className="terminal-status-menu__catalog" aria-label="Available integrations">
            {matches.length === 0 && <p className="terminal-status-menu__empty" role="status">No matching integrations. Other CLIs appear after they are used here.</p>}
            {Object.entries(categories).map(([category, label]) => {
              const entries = matches.filter((entry) => entry.category === category);
              return entries.length > 0 ? <div key={category}>
                <DropdownMenuLabel>{label}</DropdownMenuLabel>
                {entries.map((entry) => <DropdownMenuCheckboxItem key={entry.id} data-catalog-tool={entry.id} checked={pinned.includes(entry.id)}
                  className="husk-context-menu-item terminal-status-menu__tool" aria-label={`Pin ${entry.label}`}
                  title={`Keep ${entry.label} in this menu and prioritize its known context in the bar. Kubernetes and Docker can read this terminal's local configuration. This does not install, connect to or run the tool.`}
                  onPointerLeave={(event) => { if (document.activeElement === catalogInput.current) event.preventDefault(); }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowUp" && event.currentTarget === menuContent.current?.querySelector("[data-catalog-tool]")) {
                      event.preventDefault(); event.stopPropagation(); catalogInput.current?.focus();
                    }
                  }}
                  onCheckedChange={(checked) => setPinned(entry.id, checked === true)} onSelect={(event) => event.preventDefault()}>
                  <span className="terminal-status-menu__tool-row"><span className="terminal-status-menu__tool-name"><span className="terminal-status-menu__tool-icon" data-tool={entry.id} aria-hidden="true"><ToolIcon tool={entry.id} /></span>{entry.label}</span><span className="terminal-status-menu__hint">{entry.executables.join(" / ")}</span></span>
                </DropdownMenuCheckboxItem>)}
              </div> : null;
            })}
          </div>
        <div className="terminal-status-menu__display" role="group" aria-label="Status bar display">
            <DropdownMenuLabel>Status bar</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={mode} onValueChange={(value) => updateStatusBarPreferences({ ...display, mode: value as StatusBarMode })}>
              {([["contextual", "When known"], ["pinned", "Always show pinned"], ["minimal", "Icons only"]] as const).map(([value, label]) =>
                <DropdownMenuRadioItem key={value} value={value} className="husk-context-menu-item terminal-status-menu__mode" onSelect={(event) => event.preventDefault()}>{label}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
            {workspaceRoot && <DropdownMenuCheckboxItem className="husk-context-menu-item terminal-status-menu__workspace-pins" checked={workspaceOwnPins}
              title="Use separate pins in this workspace. Other workspaces keep the global pins."
              onSelect={(event) => event.preventDefault()}
              onCheckedChange={(checked) => updateStatusBarPreferences(withWorkspacePins(display, workspaceRoot, checked === true))}>Pins for this workspace only</DropdownMenuCheckboxItem>}
          </div>
          <p className="terminal-status-menu__note">Select a tool to pin it. This only changes the status bar. Glyph won’t install anything, run commands or connect to an account.</p>
        </> : <>
        <div className="terminal-status-menu__identity">
          <div className="terminal-status-menu__heading">
            <span className="terminal-status-menu__emblem" aria-hidden="true"><HugeiconsIcon icon={Globe02Icon} size={14} /></span>
            <span className="terminal-status-menu__title">Active terminal</span>
            <span className="terminal-status-menu__scope" data-scope={scope} title={target}>{scope === "local" ? "Local" : scope === "remote" ? "Remote" : "Unknown"}</span>
          </div>
          {scope === "remote" && snapshot?.host && <p className="terminal-status-menu__host" title={snapshot.host}>{snapshot.host}</p>}
          <p className="terminal-status-menu__detail" title={directory ?? undefined}>{directory || (scope === "remote" ? "Remote folder not reported by this shell." : "Folder not reported by this shell.")}</p>
          <div className="terminal-status-menu__actions">
            <DropdownMenuItem className="husk-context-menu-item terminal-status-menu__quick-action" aria-label="View terminal logs" onSelect={openLogs}><HugeiconsIcon icon={CommandIcon} size={12} />Logs</DropdownMenuItem>
            {directory && <DropdownMenuItem className="husk-context-menu-item terminal-status-menu__quick-action" aria-label="Copy folder path" title={directory} onSelect={copyDirectory}><HugeiconsIcon icon={Copy01Icon} size={12} />Copy path</DropdownMenuItem>}
          </div>
          {git?.worktree?.linked && <p className="terminal-status-menu__detail" title={git.worktree.commonDir}>{LINKED_WORKTREE} of {sharedHistoryPath(git.worktree.commonDir)}</p>}
          {git && <DropdownMenuItem className="husk-context-menu-item terminal-status-menu__git" aria-label="Open Source Control"
            title={gitSummaryText(git)} onSelect={onOpenSourceControl}>
            <HugeiconsIcon icon={GitBranchIcon} size={12} /><span className="terminal-status-menu__git-branch">{headLabel(git.state)}</span>
            <span className="terminal-status-menu__git-changes" data-changed={git.changed > 0}>{changesLabel(git.changed)}</span><span className="terminal-status-menu__git-sync">{syncLabel(git.state)}</span>
          </DropdownMenuItem>}
          {git && githubAs && <DropdownMenuItem className="husk-context-menu-item terminal-status-menu__github"
            aria-label={`GitHub account for ${githubRepository}: ${githubName}, ${githubSource}${githubPush ? `; pushes sign in as ${githubPushName}` : ""}. Choose it in Source Control`}
            title={`Glyph’s GitHub requests for ${githubRepository} use ${githubName} (${githubSource}).${githubPush ? ` Pushes sign in as ${githubPushName}.` : ""} Choose the account in Source Control.`}
            onSelect={chooseGitHubAccount}>
            <HugeiconsIcon icon={GithubIcon} size={12} />
            <span className="terminal-status-menu__github-text">
              <span className="terminal-status-menu__github-name">GitHub as {githubName}</span>
              <span className="terminal-status-menu__github-source">{githubSource}{githubPush && <> · <span className="terminal-status-menu__github-push">pushes as {githubPushName}</span></>}</span>
            </span>
          </DropdownMenuItem>}
        </div>
        <div className="terminal-status-menu__integrations">
          <div className="terminal-status-menu__tool-list" role="group" aria-label="Terminal tools" aria-describedby={`${summaryId}-help`}>
            <p className="terminal-status-menu__help" id={`${summaryId}-help`}>
              Select to pin or unpin. Pinned tools appear first in the status bar, in this order; Alt+↑ or Alt+↓ moves one.
            </p>
            {pinned.length > 0 && <><DropdownMenuLabel>Pinned<span className="terminal-status-menu__label-hint">{pinned.length}</span></DropdownMenuLabel>{pinned.map(toolRow)}</>}
            {(observedTools.length > 0 || pinned.length === 0) && <>
              <DropdownMenuLabel>Observed here<span className="terminal-status-menu__label-hint">Not pinned</span></DropdownMenuLabel>
              {observedTools.length > 0 ? observedTools.map(toolRow) : <p className="terminal-status-menu__empty">Tools appear as you use them here.</p>}
            </>}
          </div>
          <DropdownMenuItem ref={addIntegration} className="husk-context-menu-item terminal-status-menu__add" onSelect={(event) => { event.preventDefault(); setCatalogOpen(true); }}><span aria-hidden="true">＋</span>Add integration<span className="terminal-status-menu__add-arrow" aria-hidden="true">›</span></DropdownMenuItem>
        </div>
        <div className="terminal-status-menu__footer">
          <p className="terminal-status-menu__note">Read from your commands and local config. Nothing is run or signed in.</p>
          <DropdownMenuItem className="husk-context-menu-item terminal-status-menu__connections" onSelect={() => openSettingsTo("connections")}>Manage connections<span className="terminal-status-menu__add-arrow" aria-hidden="true">›</span></DropdownMenuItem>
        </div>
        <div className="terminal-status-menu__machine">
          <DropdownMenuLabel>This computer<time className="terminal-status-menu__label-hint">{new Date(clock).toLocaleTimeString([], { hour12: false })}</time></DropdownMenuLabel>
          <p className="terminal-status-menu__machine-note">Local metrics · not the remote host</p>
          {vitals ? <dl className="terminal-status-menu__metrics" aria-label={machineText}>
            <div><dt>CPU</dt><dd>{Math.round(vitals.cpu_percent)}<span>%</span></dd></div>
            <div><dt>Memory</dt><dd>{(vitals.mem_used_mb / 1024).toFixed(1)}<span> / {(vitals.mem_total_mb / 1024).toFixed(1)} GiB</span></dd></div>
          </dl> : <p className="terminal-status-menu__empty">Metrics unavailable</p>}
          <DropdownMenuCheckboxItem className="husk-context-menu-item terminal-status-menu__metrics-toggle" aria-label="Show local machine metrics in bar" checked={display.machineMetrics} onSelect={(event) => event.preventDefault()}
            onCheckedChange={(machineMetrics) => updateStatusBarPreferences({ ...display, machineMetrics: machineMetrics === true })}>Show in status bar</DropdownMenuCheckboxItem>
        </div>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  </div>;
}
