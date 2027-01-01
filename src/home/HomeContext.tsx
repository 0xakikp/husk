import { useMemo, type ReactNode } from "react";
import { Add01Icon, DatabaseIcon, Folder01Icon, PinIcon, WorkflowCircle01Icon } from "@hugeicons/core-free-icons";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useWorkspaceRoot } from "../workspace/store";
import { useProjectRoots } from "../workspace/projectRoots";
import { useBookmarks } from "../bookmarks/store";
import { useSessions } from "../ai/sessionStore";
import { useWorkflows } from "../workflows/store";
import { useConnections } from "../remote/connectionManager";
import { useConnectedHosts } from "../remote/connectionStore";
import { isTimelineRecordingEnabled } from "../timeline/store";
import { relativeTime, savedWorkflows, workspaceLists } from "./homeModel";
import { useMinuteClock, useTimelineWorkspaces } from "./useHomeData";
import { Hint, homeIcon, Row, Section, useFolderPicker } from "./HomeParts";
import type { HomeActions } from "./HomeView";
import "./HomeContext.css";

export type HomeContextActions = Pick<HomeActions, "onReturn" | "onOpenFolder" | "onOpenWorkspace" | "onOpenRemote" | "onOpenWorkflows">;

/** Workspaces, saved connections and workflows: what Home offers to go back to. */
function useHomeContextData() {
  const root = useWorkspaceRoot();
  const sessions = useSessions();
  const workflows = useWorkflows();
  const connections = useConnections();
  const connected = useConnectedHosts();
  const projectRoots = useProjectRoots();
  const bookmarks = useBookmarks();
  const buckets = useTimelineWorkspaces();
  const pinned = useMemo(() => [
    ...projectRoots,
    ...bookmarks.filter((bookmark) => bookmark.type === "directory" && bookmark.path).map((bookmark) => bookmark.path!),
  ], [projectRoots, bookmarks]);
  return {
    lists: workspaceLists({ current: root, pinned, buckets, sessions, recordingEnabled: (path) => isTimelineRecordingEnabled(path) }),
    ssh: connections.slice(0, 5),
    connected,
    workflows: savedWorkflows(workflows),
  };
}

function useHomeContextSections(actions: HomeContextActions, workspaceAction?: ReactNode) {
  const now = useMinuteClock();
  const { lists, ssh, connected, workflows } = useHomeContextData();
  const open = (entry: { path: string; current: boolean }) => entry.current ? actions.onReturn() : actions.onOpenWorkspace(entry.path);
  return {
    workspaces: (
      <Section title="Workspaces" className="glyph-home__section--workspaces" action={workspaceAction} count={lists.pinned.length + lists.recent.length} empty="Open a folder to start a workspace.">
        {lists.pinned.map((entry) => (
          <Row key={`pinned-${entry.path}`} icon={homeIcon(PinIcon, "folder")} title={entry.name} hint={entry.path}
            detail={entry.current ? "Current" : "Pinned"} tone={entry.current ? "live" : undefined}
            onClick={() => open(entry)} />
        ))}
        {lists.recent.map((entry) => (
          <Row key={`recent-${entry.path}`} icon={homeIcon(Folder01Icon, "folder")} title={entry.name} hint={entry.path}
            detail={entry.current ? "Current" : entry.lastUsed ? relativeTime(entry.lastUsed, now) : undefined} tone={entry.current ? "live" : undefined}
            onClick={() => open(entry)} />
        ))}
      </Section>
    ),
    connections: (
      <Section title="Connections" count={ssh.length} empty={<>No saved SSH connections. <button type="button" className="glyph-home__link" onClick={() => actions.onOpenRemote(null)}>Open Remotes</button></>}>
        {ssh.map((connection) => (
          <Row key={connection.id} icon={homeIcon(DatabaseIcon, "connect")} title={connection.name || connection.host}
            detail={connected.includes(connection.host) ? "Connected" : "SSH"} tone={connected.includes(connection.host) ? "live" : undefined}
            hint="Opens Remotes with this connection selected. Connecting is up to you."
            onClick={() => actions.onOpenRemote(connection.host)} />
        ))}
      </Section>
    ),
    workflows: (
      <Section title="Saved workflows" count={workflows.length} empty="Workflows you save appear here.">
        {workflows.map((item) => (
          <Row key={item.id} icon={homeIcon(WorkflowCircle01Icon, "flow")} title={item.title} detail={item.detail}
            hint="Opens Workflows. Running one is always its own step." onClick={actions.onOpenWorkflows} />
        ))}
      </Section>
    ),
  };
}

/** On the page, in three columns, when the sidebar is not showing them. */
export function HomeContextColumns({ actions }: { actions: HomeContextActions }) {
  const sections = useHomeContextSections(actions);
  return (
    <div className="glyph-home__columns glyph-home__columns--three">
      {sections.workspaces}
      {sections.connections}
      {sections.workflows}
    </div>
  );
}

/**
 * The CORE Home sidebar: workspaces with a folder tool, then connections,
 * and saved workflows on the bottom shelf. It covers the workspace's own
 * views without replacing them, so Files keeps its tree and scroll.
 */
export function HomeSidebarContext(actions: HomeContextActions) {
  const picker = useFolderPicker(actions.onOpenFolder);
  const sections = useHomeContextSections(actions, (
    <Hint text={picker.busy ? "Opening the folder picker…" : "Open a folder"} side="bottom">
      <button type="button" className="panel-header-action glyph-home-context__tool" aria-label="Open a folder" disabled={picker.busy} onClick={() => { void picker.run(); }}>
        {homeIcon(Add01Icon)}
      </button>
    </Hint>
  ));
  return (
    <TooltipProvider delayDuration={300}>
      <div className="glyph-home-context">
        {sections.workspaces}
        {picker.failed ? <p className="glyph-home-context__error" role="alert">Could not open the folder picker. Please try again.</p> : null}
        {sections.connections}
        <div className="glyph-home-context__shelf">{sections.workflows}</div>
      </div>
    </TooltipProvider>
  );
}
