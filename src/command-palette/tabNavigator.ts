import type { Command } from "./CommandPalette";
import type { Pane } from "../terminalPanes";
import type { TerminalStatusSnapshot } from "../terminal/statusBarState";
import type { UnsavedKind } from "../editor/dirtyStore";
import { findLeaf, leafIds } from "../terminal/paneUtils";
import { safeTimelineCommand } from "../timeline/commandMetadata";
import { isCodingAgent } from "../shell/quitGuard";
import { workspaceTabKey, type WorkspaceTabRef } from "../browser/previewTabs";
import { BRAND } from "../brand/brand";
import type { TerminalTask } from "../ai/taskOverview";

/** The Tab Navigator is the Command Center scoped to open tabs (tabs:).
 *  Every row comes from state Glyph has already observed: titles, the folder
 *  each pane last reported, the status bar's view of running commands and
 *  remote shells, unsaved editor text, and branches already read
 *  (observedHeads). Building the rows runs nothing and asks nothing. */
export type TabNavigatorSource = {
  /** Every tab, in the strip's order. */
  order: readonly WorkspaceTabRef[];
  current: WorkspaceTabRef | null;
  terminals: ReadonlyMap<number, { title: string; pinned?: boolean; root: Pane; focused: number }>;
  files: ReadonlyMap<string, { name: string; remoteHost?: string | null; pinned?: boolean }>;
  home: string;
  /** The open workspace folder, if any. */
  workspace: string | null;
  status: (leafId: number) => TerminalStatusSnapshot | null;
  unsaved: (path: string) => UnsavedKind | null;
  head: (path: string) => { root: string; label: string } | null;
  /** When the tab was last active in this run; larger is more recent, 0 never. */
  visit: (key: string) => number;
  activate: (ref: WorkspaceTabRef) => void;
  /** A terminal's AI task, if its conversation has one (10C, roadmap §7). */
  task?: (tabId: number) => TerminalTask | null;
  /** Open previews by id: title, address as shown, and where it shows. */
  previews?: ReadonlyMap<string, { title: string; address: string | null; local: boolean; quick: boolean; presentation: "tab" | "side" | "window" }>;
};

const UNSAVED_HINT: Record<UnsavedKind, string> = {
  modified: "unsaved",
  new: "unsaved new file",
  deleted: "deleted on disk",
};

const trimEnd = (path: string) => path.length > 1 ? path.replace(/[\\/]+$/, "") : path;

function homeRelative(path: string, home: string): string {
  const base = trimEnd(home);
  if (!base || base === "/") return path;
  return path === base ? "~" : path.startsWith(`${base}/`) ? `~${path.slice(base.length)}` : path;
}

function baseName(path: string): string {
  return trimEnd(path).split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function inside(path: string, root: string | null): boolean {
  if (!root) return false;
  const base = trimEnd(root);
  return path === base || path.startsWith(base.endsWith("/") ? base : `${base}/`);
}

/** The program a command starts, as the quit guard reads it: past variable
 *  assignments, sudo and env. Sensitive or unsupported commands have none. */
function executableOf(command: string | undefined): string {
  if (!command) return "";
  const token = command.split(/\s+/).find((part) => part && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(part) && part !== "sudo" && part !== "env") ?? "";
  return token.split("/").pop() ?? "";
}

type PaneView = {
  scope: TerminalStatusSnapshot["scope"];
  host: string | null;
  /** Remote panes report a folder on the remote host; never shorten it with the local home. */
  folder: string;
  running: { display: string; executable: string } | null;
};

function paneView(root: Pane, leafId: number, status: TerminalStatusSnapshot | null): PaneView {
  const leaf = findLeaf(root, leafId);
  const scope = status?.scope ?? "unknown";
  const running = status?.startedAt == null ? null
    : status.command ? (({ display, command }) => ({ display, executable: executableOf(command) }))(safeTimelineCommand(status.command))
      : { display: "a command", executable: "" };
  return {
    scope,
    host: scope === "remote" ? status?.host ?? null : null,
    folder: scope === "remote" ? status?.cwd ?? "" : leaf?.initialCwd ?? "",
    running,
  };
}

const words = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");
const joined = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" · ");

/** Rows for every open tab: the most recently active first and the current tab
 *  last, so Enter on the first row returns to the previous tab. */
export function tabNavigatorItems(source: TabNavigatorSource): Command[] {
  const currentKey = source.current ? workspaceTabKey(source.current) : null;
  const ranked = source.order
    .map((ref, position) => {
      const key = workspaceTabKey(ref);
      return { ref, key, position, visit: source.visit(key), current: key === currentKey };
    })
    .sort((a, b) => Number(a.current) - Number(b.current) || b.visit - a.visit || a.position - b.position);
  const workspaceWords = (path: string) => !!path && inside(path, source.workspace) ? `workspace ${baseName(source.workspace!)}` : "";
  const items: Command[] = [];
  for (const { ref, key, current } of ranked) {
    const base = {
      id: `tab:${key}`,
      kind: "tab" as const,
      group: "Tabs",
      order: items.length,
      transient: true,
      scopeOnly: true,
      primaryLabel: "Go to tab",
      run: () => source.activate(ref),
    };
    if (ref.kind === "term") {
      const tab = source.terminals.get(ref.id);
      if (!tab) continue;
      const leaves = leafIds(tab.root);
      const panes = leaves.map((leaf) => paneView(tab.root, leaf, source.status(leaf)));
      const focused = panes[Math.max(0, leaves.indexOf(tab.focused))];
      const remote = panes.filter((pane) => pane.scope === "remote");
      const hosts = [...new Set(remote.map((pane) => pane.host).filter((host): host is string => !!host))];
      const running = panes.flatMap((pane) => pane.running ? [pane.running] : []);
      const agent = running.map((run) => run.executable).find(isCodingAgent) ?? null;
      const shown = focused.scope === "remote" ? focused.folder : homeRelative(focused.folder, source.home);
      const head = focused.scope !== "remote" && focused.folder ? source.head(focused.folder) : null;
      const task = source.task?.(ref.id) ?? null;
      const objective = task && (task.objective.length > 80 ? `${task.objective.slice(0, 79)}…` : task.objective);
      items.push({
        ...base,
        label: tab.title,
        hint: joined(
          task && `task ${task.status}`,
          running.length > 0 && (agent ? `${agent} running` : "running"),
          remote.length > 0 && (hosts.length ? `ssh ${hosts.join(", ")}` : "remote"),
          leaves.length > 1 && `${leaves.length} panes`,
          tab.pinned && "pinned",
          current && "current",
        ) || undefined,
        detail: joined(
          focused.scope === "remote" ? (focused.host ? `SSH ${focused.host}` : "Remote shell") : "Terminal",
          shown,
          head?.label,
          running.length > 0 && `running ${running.map((run) => run.display).join(", ")}`,
          task && `Task: ${objective} (${task.engine})`,
        ),
        keywords: words(
          "terminal shell",
          panes.some((pane) => pane.scope === "local") && "local",
          remote.length > 0 && words("remote ssh", ...hosts),
          ...panes.map((pane) => pane.folder && (pane.scope === "remote"
            ? pane.folder
            : words(pane.folder, homeRelative(pane.folder, source.home), workspaceWords(pane.folder)))),
          head && `branch ${head.label} repository ${baseName(head.root)} git`,
          running.length > 0 && words("running", ...running.map((run) => `${run.display} ${run.executable}`)),
          agent && "agent ai",
          task && words("task ai", task.status, task.objective, task.engine),
          tab.pinned && "pinned",
          leaves.length > 1 && "split panes",
        ),
      });
    } else if (ref.kind === "file") {
      const file = source.files.get(ref.path);
      if (!file) continue;
      const host = file.remoteHost || null;
      const unsaved = source.unsaved(ref.path);
      const head = host ? null : source.head(ref.path);
      items.push({
        ...base,
        label: file.name,
        file: { path: ref.path, host: host ?? undefined },
        hint: joined(unsaved && UNSAVED_HINT[unsaved], host && `ssh ${host}`, file.pinned && "pinned", current && "current") || undefined,
        detail: joined(host ? `${host}:${ref.path}` : ref.path, head?.label),
        ...(host ? {} : { context: head?.label ?? "" }),
        keywords: words(
          "file editor", ref.path,
          host ? `remote ssh ${host}` : words("local", homeRelative(ref.path, source.home), workspaceWords(ref.path)),
          unsaved && "unsaved modified changes",
          head && `branch ${head.label} repository ${baseName(head.root)} git`,
          file.pinned && "pinned",
        ),
      });
    } else if (ref.kind === "preview") {
      const preview = source.previews?.get(ref.id);
      if (!preview) continue;
      items.push({
        ...base,
        label: preview.title,
        hint: joined(
          preview.quick && "quick preview",
          preview.presentation === "side" && "beside",
          preview.presentation === "window" && "own window",
          current && "current",
        ) || undefined,
        detail: joined(preview.local ? "Local preview" : "Preview", preview.address),
        keywords: words(
          "preview browser web page",
          preview.address,
          preview.local ? "local file html" : "url localhost server",
          preview.presentation === "side" && "beside side by side split",
          preview.presentation === "window" && "window detached",
        ),
      });
    } else if (ref.kind === "settings") {
      items.push({ ...base, label: "Settings", hint: current ? "current" : undefined, keywords: "settings preferences configuration" });
    } else {
      items.push({ ...base, label: BRAND.ask, hint: current ? "current" : undefined, keywords: "ai chat assistant ask conversation" });
    }
  }
  return items;
}
