import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon, ArrowRight01Icon, ComputerTerminal02Icon, DatabaseIcon, FolderOpenIcon,
  GitBranchIcon, MessageMultiple02Icon, NotebookIcon, Search01Icon, Task01Icon, WorkflowCircle01Icon,
} from "@hugeicons/core-free-icons";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BRAND } from "../brand/brand";
import { GlyphLockup, GlyphMark } from "../brand/GlyphLogo";
import { IS_MAC } from "../lib/platform";
import { usePrefs } from "../settings/preferences";
import { useWorkspaceRoot } from "../workspace/store";
import { useSessions } from "../ai/sessionStore";
import { getRecentNoteEntries } from "../notes/store";
import { changesLabel, headLabel } from "../git/repositoryWording";
import type { ClosedTerminal } from "../terminal/closedTerminals";
import type { TermTab } from "../useTerminalTabs";
import {
  basename, closedSessions, greeting, isLive, longDate, outcomeLabel, recentConversations, recentNotes,
  relativeTime, unfinishedTasks, type PaneSession, type PickUpItem,
} from "./homeModel";
import { useMinuteClock, usePaneSessions, useWorkspaceGit } from "./useHomeData";
import { Hint, homeIcon, Row, Section, useFolderPicker, type HomeTone } from "./HomeParts";
import { HomeContextColumns } from "./HomeContext";
import "./HomeView.css";

export type HomeActions = {
  /** Back to the workspace behind Home. */
  onReturn: () => void;
  onNewTerminal: () => void;
  /** The native folder picker; resolves true when a folder was chosen. */
  onOpenFolder: () => Promise<boolean>;
  onOpenCommandCenter: () => void;
  onAskGlyph: () => void;
  /** Opens a new terminal in that folder; never types into an existing one. */
  onOpenWorkspace: (path: string) => void;
  onSelectPane: (tabId: number, leafId: number) => void;
  onReopenClosed: (id: number) => void;
  onOpenConversation: (id: string) => void;
  onOpenNote: (path: string) => void;
  onOpenWorkflows: () => void;
  /** Remotes with this connection selected; connecting stays its own step. */
  onOpenRemote: (host: string | null) => void;
  onOpenSourceControl: () => void;
  onChangeStartup: () => void;
  onShowWalkthrough: () => void;
};

const STARTUP_LABEL = { home: "Home", workspace: "your previous workspace", terminal: "a fresh terminal" } as const;

function paneTone(pane: PaneSession): HomeTone {
  if (pane.state === "running") return "live";
  if (!isLive(pane)) return "ended";
  return pane.command?.outcome === "failed" ? "failed" : "idle";
}

/* A small terminal drawn from the pane's observed state: where it is, the
   last command through the timeline's redaction, and how it ended. Never
   its output. */
function ShellPreview({ pane, now, onSelect }: { pane: PaneSession; now: number; onSelect: () => void }) {
  const command = pane.command;
  const place = pane.scope === "remote" && pane.host ? pane.host : pane.cwd ? basename(pane.cwd) : null;
  const live = isLive(pane);
  const when = live && command && command.outcome !== "running" && command.at ? relativeTime(command.at, now) : null;
  return (
    <button type="button" className="glyph-home__shell" onClick={onSelect} aria-label={`Open ${pane.title}`}>
      <span className="glyph-home__shell-head">
        {homeIcon(pane.scope === "remote" ? DatabaseIcon : ComputerTerminal02Icon)}
        <span className="glyph-home__shell-title">{pane.title}</span>
        {place ? <span className="glyph-home__shell-place">{place}</span> : null}
      </span>
      <code className="glyph-home__shell-line">
        <span aria-hidden="true">❯</span>{" "}
        {command ? command.text ?? <em>Sensitive command hidden</em> : live ? <i className="glyph-home__caret" aria-hidden="true" /> : null}
      </code>
      <span className="glyph-home__shell-status" data-tone={paneTone(pane)}>
        <i className="glyph-home__dot" aria-hidden="true" />
        <span>
          {command && live ? outcomeLabel(command) : pane.stateLabel}
          {when ? ` · ${when}` : ""}
          {pane.restored && live ? " · new shell in the saved folder" : ""}
        </span>
      </span>
    </button>
  );
}

/**
 * Home (Phase 12): the CORE Home composition over the real workspace. It
 * shows what Glyph knows locally — terminals with their observed state,
 * the workspace's branch and changes, conversations, notes, workflows and
 * saved connections — and starts nothing on its own. Commands appear only
 * through the timeline's redaction; terminal output never appears.
 *
 * Workspaces, connections and saved workflows belong to the sidebar's Home
 * context (HomeContext.tsx); the page lists them itself only when that
 * sidebar is not showing.
 */
export function HomeView({ tabs, closed, contextInSidebar = false, ...actions }: {
  tabs: readonly TermTab[];
  closed: readonly ClosedTerminal[];
  /** The sidebar is showing Home's workspaces, connections and workflows. */
  contextInSidebar?: boolean;
} & HomeActions) {
  const prefs = usePrefs();
  const now = useMinuteClock();
  const root = useWorkspaceRoot();
  const git = useWorkspaceGit(root);
  const panes = usePaneSessions(tabs);
  const sessions = useSessions();
  const [notes] = useState(getRecentNoteEntries);
  const primary = useRef<HTMLButtonElement>(null);
  const picker = useFolderPicker(actions.onOpenFolder);

  useEffect(() => { primary.current?.focus({ preventScroll: true }); }, []);

  const inWorkspace = (pane: PaneSession) => !root || (pane.scope !== "remote" && !!pane.cwd && (pane.cwd === root || pane.cwd.startsWith(`${root}/`) || pane.cwd.startsWith(`${root}\\`)));
  const live = panes.filter(isLive);
  const here = live.filter(inWorkspace);
  const previews = [...here, ...live.filter((pane) => !here.includes(pane))]
    .sort((a, b) => Number(Boolean(b.command)) - Number(Boolean(a.command)))
    .slice(0, 2);
  const ordered = [...live, ...panes.filter((pane) => !isLive(pane))];
  const restorable = closedSessions(closed, now).slice(0, 3);
  const pickUp: PickUpItem[] = [
    ...(prefs.aiEnabled ? unfinishedTasks(sessions, now).slice(0, 3) : []),
    ...(prefs.aiEnabled ? recentConversations(sessions, now, 3) : []),
    ...recentNotes(notes, now, 2),
  ];

  const gitLine = git.state === "repo"
    ? [headLabel(git.head), changesLabel(git.files.length)]
    : git.state === "not-repo" ? ["Not a Git repository"] : git.state === "unavailable" ? ["Git status unavailable"] : [];
  const shellCount = root ? here.length : live.length;
  const meta = [...gitLine.slice(0, 1), `${shellCount} ${shellCount === 1 ? "shell" : "shells"}`, ...gitLine.slice(1)];
  const changed = git.state === "repo" ? git.files : [];

  const openItem = (item: PickUpItem) => {
    if (item.kind === "note") actions.onOpenNote(item.id);
    else if (item.kind === "workflow") actions.onOpenWorkflows();
    else actions.onOpenConversation(item.id);
  };
  const itemIcon = (item: PickUpItem) => homeIcon(item.kind === "task" ? Task01Icon : item.kind === "note" ? NotebookIcon : item.kind === "workflow" ? WorkflowCircle01Icon : MessageMultiple02Icon);
  const openFolder = () => { void picker.run(); };

  return (
    <section
      className="glyph-home"
      aria-label="Home"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable='true']")) return;
        event.preventDefault();
        actions.onReturn();
      }}
    >
      <TooltipProvider delayDuration={300}>
      <div className="glyph-home__page">
        <header className="glyph-home__hello">
          <GlyphLockup height={18} className="glyph-home__brand" />
          <time dateTime={new Date(now).toISOString().slice(0, 10)}>{longDate(new Date(now))}</time>
        </header>
        <h1 className="glyph-home__greeting">{greeting(new Date(now), prefs.userName)}</h1>

        <section className="glyph-home__resume" aria-labelledby="glyph-home-continue">
          <div className="glyph-home__resume-copy">
            <h2 id="glyph-home-continue" className="glyph-home__label">Continue working</h2>
            <Hint text={root || undefined} side="bottom">
              <p className="glyph-home__workspace">{root ? basename(root) : "No folder open yet"}</p>
            </Hint>
            <p className="glyph-home__meta">
              {git.state === "repo" ? <HugeiconsIcon icon={GitBranchIcon} size={14} strokeWidth={1.7} aria-hidden="true" /> : null}
              {meta.join(" · ")}
            </p>
            {changed.length > 0 ? (
              <Hint text="Open Source Control" side="bottom">
                <button type="button" className="glyph-home__changes" onClick={actions.onOpenSourceControl}>
                  {changed.slice(0, 3).map((file) => (
                    <span key={file.path}><b>{file.conflicted ? "U" : file.index.trim() || file.work.trim() || "M"}</b>{file.path}</span>
                  ))}
                  {changed.length > 3 ? <span className="glyph-home__changes-more">and {changed.length - 3} more in Source Control</span> : null}
                </button>
              </Hint>
            ) : null}
            {root ? (
              <button ref={primary} type="button" className="glyph-home__primary" onClick={actions.onReturn}>
                Return to workspace <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
            ) : (
              <button ref={primary} type="button" className="glyph-home__primary" disabled={picker.busy} onClick={openFolder}>
                {picker.busy ? "Opening picker…" : "Open a folder"} <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="glyph-home__shells" data-count={previews.length || 1}>
            {previews.length ? previews.map((pane) => (
              <ShellPreview key={pane.leafId} pane={pane} now={now} onSelect={() => actions.onSelectPane(pane.tabId, pane.leafId)} />
            )) : (
              <div className="glyph-home__shell glyph-home__shell--empty">
                <span className="glyph-home__shell-head">{homeIcon(ComputerTerminal02Icon)}<span className="glyph-home__shell-title">No shells running</span></span>
                <span className="glyph-home__shell-status">A new terminal starts in this workspace.</span>
              </div>
            )}
          </div>
        </section>

        <nav className="glyph-home__actions" aria-label="Quick actions">
          <button type="button" onClick={actions.onNewTerminal}>{homeIcon(Add01Icon)}New terminal</button>
          <button type="button" disabled={picker.busy} onClick={openFolder}>{homeIcon(FolderOpenIcon)}{picker.busy ? "Opening picker…" : "Open folder"}</button>
          <button type="button" onClick={actions.onOpenCommandCenter}>{homeIcon(Search01Icon)}Command Center<kbd>{IS_MAC ? "⌘K" : "Ctrl K"}</kbd></button>
          {prefs.aiEnabled ? <button type="button" onClick={actions.onAskGlyph}><GlyphMark size={16} />{BRAND.ask}</button> : null}
        </nav>
        {picker.failed ? <p className="glyph-home__error" role="alert">Could not open the folder picker. Please try again.</p> : null}

        <div className="glyph-home__columns">
          <Section title="Open sessions" count={Math.min(ordered.length, 6) + restorable.length} empty="No terminals are open.">
            {ordered.slice(0, 6).map((pane) => (
              <Row key={pane.leafId}
                icon={homeIcon(pane.scope === "remote" ? DatabaseIcon : ComputerTerminal02Icon)}
                title={pane.scope === "remote" && pane.host ? `${pane.title} · ${pane.host}` : pane.title}
                detail={pane.stateLabel}
                tone={paneTone(pane)}
                hint={pane.restored ? "Restored from your saved layout as a new shell. Commands are never replayed." : undefined}
                onClick={() => actions.onSelectPane(pane.tabId, pane.leafId)} />
            ))}
            {restorable.map((entry) => (
              <Row key={`closed-${entry.id}`}
                icon={homeIcon(ComputerTerminal02Icon)}
                title={entry.title}
                detail={entry.live ? "Closed · still running" : "Saved layout"}
                tone="ended"
                hint={`${entry.detail}. Reopen it; nothing is replayed.`}
                onClick={() => actions.onReopenClosed(entry.id)} />
            ))}
          </Section>
          <Section title="Pick up here" count={pickUp.length} empty={prefs.aiEnabled ? "Conversations, tasks and notes you return to appear here." : "Notes you return to appear here."}>
            {pickUp.map((item) => (
              <Row key={`${item.kind}-${item.id}`} icon={itemIcon(item)} title={item.title} detail={item.detail} onClick={() => openItem(item)} />
            ))}
          </Section>
        </div>

        {contextInSidebar ? null : <HomeContextColumns actions={actions} />}

        <footer className="glyph-home__footer">
          <span>{BRAND.name} opens with {STARTUP_LABEL[prefs.startupView]}.</span>
          <button type="button" className="glyph-home__link" onClick={actions.onChangeStartup}>Change</button>
          <span aria-hidden="true">·</span>
          <button type="button" className="glyph-home__link" onClick={actions.onShowWalkthrough}>Take the walkthrough</button>
        </footer>
      </div>
      </TooltipProvider>
    </section>
  );
}
