import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  CommandDialog,
  Command as CommandRoot,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { SearchDialogBody, SearchDialogFooter, keepSearchFocus } from "@/components/SearchDialog";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Search01Icon,
  SidebarLeftIcon,
  Folder01Icon,
  Settings01Icon,
  Layers01Icon,
  SecurityCheckIcon,
  PuzzleIcon,
  Download01Icon,
  TimeScheduleIcon,
  MessageMultiple02Icon,
  ImageIcon,
  PaintBoardIcon,
  FlashIcon,
  AlertCircleIcon,
  DatabaseIcon,
  Database01Icon,
  GlobalIcon,
  GithubIcon,
  FileDiffIcon,
  ClipboardIcon,
  FileAddIcon,
  ComputerTerminal02Icon,
  Cancel01Icon,
  ZoomInAreaIcon,
  ZoomOutAreaIcon,
  File01Icon,
  Files02Icon,
  GitBranchIcon,
  SparklesIcon,
  CloudIcon,
  PlusSignIcon,
  PlayIcon,
  CommandIcon,
  DownloadCircle01Icon,
  NotebookIcon,
  Home01Icon,
  CodeIcon,
} from "@hugeicons/core-free-icons";
import { recordCommandUse, getFrecencyScore, getCommandHistory } from "./history";
import { cn } from "@/lib/utils";
import { IS_MAC } from "@/lib/platform";
import { useHomeFolder } from "@/lib/homeFolder";
import { normalizeWorkspacePath } from "../ai/workspaceScope";
import { useWorkspaceRoot } from "../workspace/store";
import { fileMatches, fileViews, type FileView } from "./filePlace";
import { hintParts, readShortcut } from "./shortcutHint";
import { parseQuery, scopeQuery } from "./query";
import "./CommandPalette.css";

export { matchScopeTokens, parseQuery } from "./query";

export type LauncherKind =
  | "command"
  | "tab"
  | "note"
  | "file"
  | "container"
  | "k8s"
  | "workflow"
  | "job"
  | "remote"
  | "clipboard"
  | "bookmark"
  | "grep"
  | "code"
  | "totp"
  | "session"
  | "wallpaper"
  | "ai";

export type CommandConfirmation = {
  title: string;
  description: string;
  confirmLabel?: string;
};

export type CommandAction = {
  label: string;
  hint?: string;
  confirmation?: CommandConfirmation;
  run: () => void | Promise<void>;
};

export type Command = {
  id: string;
  label: string;
  hint?: string;
  group?: string;
  kind?: LauncherKind;
  /** Extra text merged into the match value. */
  keywords?: string;
  /** Full path, destination, or other context, whole in the actions view. */
  detail?: string;
  /** The part of `detail` its row does not already show, for the footer while
   *  the result is selected. Without it the footer shows `detail`. */
  context?: string;
  /** File presentation only; search labels, ranking, and execution stay unchanged. */
  file?: { path: string; host?: string };
  /** Human-readable Enter action, also used in the actions menu. */
  primaryLabel?: string;
  confirmation?: CommandConfirmation;
  /** Secondary action, triggered with Cmd/Ctrl+Enter. */
  secondary?: CommandAction;
  /** Extra verbs listed in the ⌘. action menu, after run() and secondary. */
  actions?: CommandAction[];
  /** Rendered even when cmdk's fuzzy filter would score it 0 — for rows whose
   *  label never matches the query but must stay reachable. */
  alwaysShow?: boolean;
  /** Preserve a search provider's relevance order instead of fuzzy-ranking again. */
  searchScore?: number;
  /** Runs without dismissing the palette — for rows that rewrite the query. */
  keepOpen?: boolean;
  /** Non-interactive status row: implies alwaysShow, and is skipped by keyboard
   *  navigation since cmdk's getValidItems excludes aria-disabled items. */
  status?: boolean;
  /** The provider's own order (smaller first): how rows sort with nothing
   *  typed, and how equal matches sort. The Tab Navigator's recent-tab order. */
  order?: number;
  /** Not recorded in the palette's history (navigation, such as open tabs). */
  transient?: boolean;
  /** Listed only within its scope, not among all results. */
  scopeOnly?: boolean;
  run: () => void | Promise<void>;
};

const GROUP_ORDER = [
  "Notes",
  "Files",
  "Tabs",
  "Code",
  "Clipboard",
  "Bookmarks",
  "Workflows",
  "Jobs",
  "Docker",
  "Kubernetes",
  "Remotes",
  "Chats",
  "2FA",
  "AI",
  "General",
  "View",
  "Tools",
  "Git",
  /* Ornamental choices sit below every command group when nothing is typed. */
  "Appearance",
  "Wallpaper",
  "Other",
  /* Deliberately near the end: cmdk auto-selects the first row, so putting scope
     suggestions on top would mean typing "doc" and pressing Enter scoped you to
     Docker instead of opening the top result. The per-group "type files: for all"
     rows teach the syntax inline, where it actually matters. */
  "Scopes",
  "Ask AI",
];

/** Group order: the fixed order with nothing typed; with a query, groups follow
 * their best match so a strong command is never buried under a weak source.
 * Scope suggestions and Ask AI stay last, because cmdk selects the first row. */
export function orderPaletteGroups(names: readonly string[], bestRank: (name: string) => number, hasQuery: boolean): string[] {
  const fixed = (name: string) => { const index = GROUP_ORDER.indexOf(name); return index < 0 ? GROUP_ORDER.length - 2 : index; };
  const pinned = new Set(["Scopes", "Ask AI"]);
  return [...names].sort((a, b) => {
    if (pinned.has(a) !== pinned.has(b)) return pinned.has(a) ? 1 : -1;
    if (hasQuery && !pinned.has(a)) {
      const difference = bestRank(b) - bestRank(a);
      if (difference) return difference;
    }
    return fixed(a) - fixed(b);
  });
}

/** Rows shown per source before the rest is folded behind its scope token. */
const GROUP_CAP = 8;

const FILTER_KINDS: LauncherKind[] = [
  "command", "note", "file", "tab", "grep", "code", "clipboard", "bookmark", "workflow",
  "job", "container", "k8s", "remote", "session", "wallpaper", "totp",
];

const ICON_MAP: Record<string, typeof Search01Icon> = {
  explorer: SidebarLeftIcon,
  "open-folder": Folder01Icon,
  settings: Settings01Icon,
  "settings-window": Settings01Icon,
  workflows: Layers01Icon,
  authenticator: SecurityCheckIcon,
  integrations: PuzzleIcon,
  "install-cli-tools": Download01Icon,
  jobs: TimeScheduleIcon,
  suggest: FlashIcon,
  "explain-error": AlertCircleIcon,
  docker: DatabaseIcon,
  k8s: Database01Icon,
  remotes: GlobalIcon,
  github: GithubIcon,
  diff: FileDiffIcon,
  totp: SecurityCheckIcon,
  clipboard: ClipboardIcon,
  "new-file": FileAddIcon,
  "new-terminal": ComputerTerminal02Icon,
  "close-tab": Cancel01Icon,
  "close-all-tabs": Cancel01Icon,
  "zoom-in": ZoomInAreaIcon,
  "zoom-out": ZoomOutAreaIcon,
  "sidebar-explorer": Folder01Icon,
  "sidebar-git": GitBranchIcon,
  "sidebar-ai": SparklesIcon,
  "sidebar-remotes": GlobalIcon,
  aws: CloudIcon,
  "open-file": File01Icon,
  "working-set": Files02Icon,
  "new-tab": PlusSignIcon,
  "run-workflow": PlayIcon,
  "open-clipboard": ClipboardIcon,
  "open-totp": SecurityCheckIcon,
  "check-updates": DownloadCircle01Icon,
  "open-jobs": TimeScheduleIcon,
  "open-authenticator": SecurityCheckIcon,
  "appearance-studio": PaintBoardIcon,
  theme: PaintBoardIcon,
  "wall-": ImageIcon,
};

const KIND_META: Record<LauncherKind, { icon: typeof Search01Icon }> = {
  command: { icon: CommandIcon },
  tab: { icon: ComputerTerminal02Icon },
  note: { icon: NotebookIcon },
  file: { icon: File01Icon },
  container: { icon: DatabaseIcon },
  k8s: { icon: Database01Icon },
  workflow: { icon: PlayIcon },
  job: { icon: TimeScheduleIcon },
  remote: { icon: Home01Icon },
  clipboard: { icon: ClipboardIcon },
  bookmark: { icon: Folder01Icon },
  grep: { icon: ZoomInAreaIcon },
  code: { icon: CodeIcon },
  totp: { icon: TimeScheduleIcon },
  session: { icon: MessageMultiple02Icon },
  wallpaper: { icon: ImageIcon },
  ai: { icon: SparklesIcon },
};

const SCOPE_LABELS: Record<LauncherKind, { label: string }> = {
  command: { label: "Command" },
  tab: { label: "Tabs" },
  note: { label: "Notes" },
  file: { label: "Files" },
  container: { label: "Docker" },
  k8s: { label: "Kubernetes" },
  workflow: { label: "Workflows" },
  job: { label: "Jobs" },
  remote: { label: "Remotes" },
  clipboard: { label: "Clipboard" },
  bookmark: { label: "Bookmarks" },
  grep: { label: "Grep" },
  code: { label: "Code" },
  totp: { label: "2FA" },
  session: { label: "Chats" },
  wallpaper: { label: "Wallpaper" },
  ai: { label: "AI" },
};

function ScopePill({ kind, onClear }: { kind: LauncherKind; onClear: () => void }) {
  const meta = SCOPE_LABELS[kind];
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClear();
      }}
      aria-label={`Clear ${meta.label} filter`}
      className="launcher-scope-pill flex shrink-0 items-center"
    >
      <span>{meta.label}</span>
      <span className="opacity-50">×</span>
    </button>
  );
}

function getIcon(id: string, kind: LauncherKind): typeof Search01Icon {
  if (kind === "tab") {
    if (id.startsWith("tab:file:")) return File01Icon;
    if (id === "tab:settings") return Settings01Icon;
    if (id === "tab:ai") return SparklesIcon;
    return ComputerTerminal02Icon;
  }
  if (kind === "command") {
    if (ICON_MAP[id]) return ICON_MAP[id];
    for (const [key, icon] of Object.entries(ICON_MAP)) {
      if (id.includes(key)) return icon;
    }
  }
  return KIND_META[kind].icon;
}

/* The feature a result belongs to, for its icon's identity hue (glyph.css
   "Semantic colour"), so a result wears the colour its feature wears
   everywhere else: files and folders blue, Source Control lavender,
   connections cyan, workflows sage, notes sand, Ask Glyph and Home mint.
   Utilities, settings, terminals and statuses stay slate. */
export type LauncherHue = "glyph" | "files" | "scm" | "connect" | "flow" | "notes";
const KIND_HUE: Partial<Record<LauncherKind, LauncherHue>> = {
  note: "notes", bookmark: "notes",
  file: "files", grep: "files", code: "files",
  container: "connect", k8s: "connect", remote: "connect",
  workflow: "flow", job: "flow",
  session: "glyph", ai: "glyph",
};
const COMMAND_HUE: Record<string, LauncherHue> = {
  "source-control": "scm", git: "scm", github: "scm", diff: "scm",
  explorer: "files", folder: "files", file: "files", directory: "files", "working-set": "files",
  remotes: "connect", remote: "connect", ssh: "connect", docker: "connect", k8s: "connect", kubernetes: "connect", aws: "connect", cloud: "connect", tailscale: "connect",
  workflow: "flow", workflows: "flow", runbooks: "flow", jobs: "flow",
  ai: "glyph", ask: "glyph", chat: "glyph", suggest: "glyph", explain: "glyph", home: "glyph",
  note: "notes", notes: "notes", vault: "notes", bookmark: "notes",
};
export function launcherHue(id: string, kind: LauncherKind, status?: boolean): LauncherHue | undefined {
  if (status) return undefined;
  if (kind === "tab") return id.startsWith("tab:file:") ? "files" : id === "tab:ai" ? "glyph" : undefined;
  if (kind !== "command") return KIND_HUE[kind];
  const named = (key: string) => Object.prototype.hasOwnProperty.call(COMMAND_HUE, key) ? COMMAND_HUE[key] : undefined;
  // The whole id, then its first word that names a feature: git-history, open-folder.
  return named(id) ?? id.split(/[-:._]/).map(named).find(Boolean);
}

function getGroup(id: string, label: string): string {
  const lower = `${id} ${label}`.toLowerCase();
  if (lower.includes("ai") || lower.includes("suggest") || lower.includes("explain")) return "AI";
  if (lower.includes("docker") || lower.includes("k8s") || lower.includes("kubernetes") || lower.includes("remotes") || lower.includes("github") || lower.includes("aws")) return "Tools";
  if (lower.includes("git") || lower.includes("diff")) return "Git";
  if (lower.includes("explorer") || lower.includes("sidebar") || lower.includes("folder") || lower.includes("file") || lower.includes("zoom")) return "View";
  if (lower.includes("settings") || lower.includes("workflows") || lower.includes("authenticator") || lower.includes("plugins") || lower.includes("install") || lower.includes("jobs") || lower.includes("totp") || lower.includes("clipboard") || lower.includes("terminal") || lower.includes("tab")) return "General";
  return "Other";
}

/** Match scoring for the cmdk filter. Higher = better; 0 hides the item. */
function rankText(text: string, query: string): number {
  if (!query) return 1;
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  // Word-boundary match: each query char begins a word.
  let ti = 0;
  let qi = 0;
  let wordStart = true;
  let wordMatched = 0;
  while (ti < t.length && qi < q.length) {
    if (t[ti] === q[qi]) {
      if (!wordStart) {
        // Not a word start; abort boundary match.
        wordMatched = -1;
        break;
      }
      wordMatched++;
      qi++;
      ti++;
      wordStart = false;
    } else {
      ti++;
      if (!/[a-z0-9]/.test(t[ti - 1] ?? "")) wordStart = true;
    }
  }
  if (wordMatched === q.length) return 60;
  if (t.includes(q)) return 40;
  // Fuzzy subsequence.
  qi = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) qi++;
  }
  return qi === q.length ? 20 : 0;
}

function rankMatch(value: string, query: string): number {
  const q = parseQuery(query).query;
  if (!q) return 1;
  const [label, id, keywords] = value.split("\t");
  const meta = `${id ?? ""} ${keywords ?? ""}`;
  return Math.max(rankText(label ?? "", q), rankText(meta, q));
}

/** Returns the indices of characters in `text` that match the fuzzy query,
 *  preferring exact substring, then prefix/word boundaries, then subsequence. */
function getMatchIndices(text: string, query: string): number[] {
  if (!query) return [];
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  const sub = t.indexOf(q);
  if (sub !== -1) return Array.from({ length: q.length }, (_, i) => sub + i);
  // Word-boundary greedy match.
  let ti = 0;
  let qi = 0;
  let wordStart = true;
  const wordIndices: number[] = [];
  while (ti < t.length && qi < q.length) {
    if (t[ti] === q[qi]) {
      if (!wordStart) { wordIndices.length = 0; break; }
      wordIndices.push(ti);
      qi++;
      ti++;
      wordStart = false;
    } else {
      ti++;
      if (!/[a-z0-9]/.test(t[ti - 1] ?? "")) wordStart = true;
    }
  }
  if (wordIndices.length === q.length) return wordIndices;
  // Fallback subsequence.
  const indices: number[] = [];
  qi = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) { indices.push(i); qi++; }
  }
  return indices;
}

function HighlightLabel({ text, indices, className }: { text: string; indices: number[]; className?: string }) {
  if (!indices.length) return <span className={cn("truncate", className)}>{text}</span>;
  const set = new Set(indices);
  const parts: { char: string; match: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    parts.push({ char: text[i], match: set.has(i) });
  }
  const nodes: ReactNode[] = [];
  let buf = "";
  let bufMatch = false;
  for (const p of parts) {
    if (p.match === bufMatch) {
      buf += p.char;
    } else {
      if (buf) {
        nodes.push(
          bufMatch ? (
            <span key={nodes.length} className="cmdk-match">{buf}</span>
          ) : (
            <span key={nodes.length}>{buf}</span>
          ),
        );
      }
      buf = p.char;
      bufMatch = p.match;
    }
  }
  if (buf) {
    nodes.push(
      bufMatch ? (
        <span key={nodes.length} className="cmdk-match">{buf}</span>
      ) : (
        <span key={nodes.length}>{buf}</span>
      ),
    );
  }
  return <span className={cn("truncate", className)}>{nodes}</span>;
}

/** File results, and file tabs in the Tab Navigator. */
function isFileRow(command: Command): boolean {
  return (command.kind === "file" || (command.kind === "tab" && !!command.file)) && !command.status && !command.keepOpen;
}

const fileOf = (command: Command) => command.file ?? { path: command.label };

const capOf = (keys: string) => readShortcut(keys, IS_MAC)?.cap ?? keys;

/** One keycap for a whole chord. Silent where the control names its own keys. */
function Keycap({ keys, silent }: { keys: string; silent?: boolean }) {
  const shortcut = readShortcut(keys, IS_MAC);
  if (!shortcut) return null;
  return <><kbd aria-hidden="true">{shortcut.cap}</kbd>{!silent && <span className="sr-only">{shortcut.name}</span>}</>;
}

/** The row's one right-hand column: a few quiet words, a shortcut, or both. */
function RowHint({ hint }: { hint: string }) {
  const parts = hintParts(hint, IS_MAC);
  const words = parts.some((part) => "text" in part);
  return (
    <span className="launcher-item-hint" title={words ? parts.map((part) => "text" in part ? part.text : part.shortcut.cap).join(" · ") : undefined}>
      {parts.map((part, index) => "text" in part
        ? <span key={index} className="truncate">{part.text}</span>
        : <Fragment key={index}><kbd aria-hidden="true">{part.shortcut.cap}</kbd><span className="sr-only">{part.shortcut.name}</span></Fragment>)}
    </span>
  );
}

/** A file row: its name, a quiet state beside it, and its folder on the right. */
function FileLabel({ command, view, query }: { command: Command; view: FileView; query: string }) {
  const matches = fileMatches(view, query, getMatchIndices);
  // The place already names a remote file's host.
  const state = command.hint?.split(" · ").filter((part) => part !== `ssh ${command.file?.host}`).join(" · ");
  return <>
    <HighlightLabel text={view.name} indices={matches.name} className="launcher-file-name" />
    {state && <span className="launcher-file-state">{state}</span>}
    {view.place.text && <HighlightLabel text={view.place.text} indices={matches.place} className="launcher-file-place" />}
  </>;
}

/** An entry of the actions menu, with the keys that run it from the results. */
type MenuAction = CommandAction & { keys?: string };

/** What the footer adds about the selected result. A local file's row already
 *  says where it is; a note or a picture from a folder says only its name. */
function footerContext(command: Command, home: string): string | undefined {
  if (command.context !== undefined) return command.context;
  if (isFileRow(command) && !command.file?.host) return undefined;
  if ((command.kind === "note" || command.kind === "wallpaper") && command.detail && normalizeWorkspacePath(command.detail)) {
    return fileViews([{ path: command.detail }], { root: "", home })[0]?.place.text;
  }
  return command.detail;
}

/** Text worth selecting: a press there is not a press on the dialog's padding. */
const allowSelection = (event: MouseEvent) => event.stopPropagation();

/* After the palette closes, the keyboard goes back to the opener if it was
   left nowhere: on the page, in a palette that is no longer open, or on an
   inert surface. A palette open again keeps it. */
function returnKeyboard(opener: HTMLElement): number {
  return window.setTimeout(() => {
    const active = document.activeElement;
    const lost = !active || active === document.body || !!active.closest('.launcher-palette:not([data-state="open"]), [inert]');
    if (lost && opener.getClientRects().length) opener.focus({ preventScroll: true });
  }, 0);
}

/** Controlled cmdk value changes update aria-selected without revealing the
 *  row. Adjust only the result scrollport, including the short-window layout
 *  where the results share the body's scrollport. */
function revealPaletteSelection(list: HTMLElement) {
  const row = list.querySelector<HTMLElement>('[cmdk-item][aria-selected="true"]');
  if (!row) return;
  const style = getComputedStyle(list);
  const port = style.overflowY === "visible" ? list.parentElement : list;
  if (!port) return;
  /* Inset by the list's own padding, so revealing the first result returns
     the list to its very top instead of leaving its group name against the edge. */
  const box = port.getBoundingClientRect();
  const above = Number.parseFloat(style.scrollPaddingTop) || 0;
  const below = Number.parseFloat(style.scrollPaddingBottom) || 0;
  const viewport = { top: box.top + above, bottom: box.bottom - below, height: box.height - above - below };
  const bounds = row.getBoundingClientRect();
  if (viewport.height <= 0 || !bounds.height) return;
  if (bounds.top < viewport.top) {
    const heading = row === row.parentElement?.firstElementChild
      ? row.closest("[cmdk-group]")?.querySelector("[cmdk-group-heading]") : null;
    const top = heading?.getBoundingClientRect().top ?? bounds.top;
    port.scrollTop += (bounds.bottom - top <= viewport.height ? top : bounds.top) - viewport.top;
  } else if (bounds.bottom > viewport.bottom) {
    port.scrollTop += bounds.bottom - viewport.bottom;
  }
}

export function CommandPalette({
  open,
  commands,
  inputValue,
  onInputChange,
  onClose,
  initialInput = "",
  anchored = false,
}: {
  open: boolean;
  commands: Command[];
  inputValue?: string;
  onInputChange?: (value: string) => void;
  onClose: () => void;
  /** What the field holds when the palette opens, such as `tabs: ` for the Tab Navigator. */
  initialInput?: string;
  /** Focus Mode: drop from the Focus Capsule instead of the usual place. */
  anchored?: boolean;
}) {
  /* Where it opened holds until it has closed, so leaving Focus from the
     palette never moves it mid-exit. */
  const [anchoredOpen, setAnchoredOpen] = useState(anchored);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setAnchoredOpen(anchored);
  }
  /* Local state is authoritative for what the field displays.
     It used to be `inputValue ?? internalInput`, i.e. the parent's state drove the
     value. That froze the field: `??` only falls back on null/undefined, never on
     a string, so any stale `inputValue` (an empty string, or the first character)
     pinned the display there and every later keystroke was discarded on the next
     render — you could type exactly one character.
     The parent is still notified via onInputChange, because it needs the query to
     assemble launcher items, but it no longer dictates the value. Externally
     driven rewrites (a scope row calling ctx.setQuery) are adopted by the effect
     below; the echo of our own keystrokes is ignored via lastPushedRef. */
  const [internalInput, setInternalInput] = useState(inputValue ?? "");
  const rawInput = internalInput;
  const lastPushedRef = useRef(inputValue ?? "");
  const setRawInput = (v: string) => {
    lastPushedRef.current = v;
    setInternalInput(v);
    onInputChange?.(v);
  };

  useEffect(() => {
    if (inputValue === undefined) return;
    if (inputValue === lastPushedRef.current) return; // our own change coming back
    lastPushedRef.current = inputValue;
    setInternalInput(inputValue);
  }, [inputValue]);
  const [selectedValue, setSelectedValue] = useState("");
  const [actionTarget, setActionTarget] = useState<Command | null>(null);
  const [confirmation, setConfirmation] = useState<{ command: Command; action: CommandAction } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const generationRef = useRef(0);
  useLayoutEffect(() => {
    runningRef.current = false;
    setRunning(false);
    return () => { generationRef.current++; };
  }, [open]);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const [filtersVisible, setFiltersVisible] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const preActionInputRef = useRef("");
  const historyIndexRef = useRef(-1);
  const historyRef = useRef<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const root = normalizeWorkspacePath(useWorkspaceRoot());
  const home = useHomeFolder();

  // Reset input each time the palette opens
  useEffect(() => {
    if (open) {
      setRawInput(initialInput);
      historyIndexRef.current = -1;
      setActionTarget(null);
      setConfirmation(null);
      setError(null);
      setFiltersVisible(false);
      setExpandedGroups(new Set());
    }
  }, [open]);

  useEffect(() => {
    if (open && confirmation && !running) cancelRef.current?.focus();
  }, [open, confirmation, running]);

  useEffect(() => {
    setExpandedGroups(new Set());
  }, [rawInput]);

  /* Keyboard focus goes back where it was when the palette opened, but only
     when the command left it nowhere: on the page, or in the closing palette.
     Claiming the field below runs before Radix records its own return target,
     so Radix would only refocus the removed field. A command that moved focus
     (a tab, the editor, a dialog) keeps it, and an opener the command hid or
     removed (no client rects either way) is left alone, and so is a palette
     open again by then. Runs after Radix's own 0 ms unmount focus. */
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) return;
    const opener = openerRef.current;
    openerRef.current = null;
    if (!opener) return;
    const timer = returnKeyboard(opener);
    return () => window.clearTimeout(timer);
  }, [open]);
  /* With motion off (Animations off, or the OS's reduced motion) the host
     drops the palette in the same render that closes it, so the effect above
     never sees it close: return the keyboard as it goes. */
  useEffect(() => () => {
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener) returnKeyboard(opener);
  }, []);

  /* Claim focus in a LAYOUT effect, which runs before passive effects — and
     Radix's focus scope autofocuses from a passive effect (useEffect). Winning
     that race matters for more than ordering: Radix's focus helper only calls
     .select() when the element it focuses was not already the active element, so
     if the input already has focus its autofocus becomes a no-op instead of
     select-alling the query. Belt and braces: onOpenAutoFocus is also prevented,
     and any selection we did not ask for is collapsed by handleSelectionChange. */
  useLayoutEffect(() => {
    if (!open) return;
    // Before the field takes focus: where to return it if a command leaves it nowhere.
    const opener = document.activeElement;
    openerRef.current = opener instanceof HTMLElement && opener !== document.body && !opener.closest(".launcher-palette") ? opener : null;
    const el = inputRef.current;
    if (el) {
      el.focus({ preventScroll: true });
      const end = el.value.length;
      el.setSelectionRange(end, end);
    }
    // The dialog portal may attach its input after the first layout pass.
    const frame = requestAnimationFrame(() => {
      const later = inputRef.current;
      if (!later || document.activeElement === later) return;
      later.focus({ preventScroll: true });
      const end = later.value.length;
      later.setSelectionRange(end, end);
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  /* Radix's focus scope calls .select() from six places — mount autofocus, focus
     re-entry, focus-out recovery, unmount, and its Tab loop. Suppressing only the
     mount path left the others, and a select-alled query means the next keypress
     REPLACES it rather than appending, so the field appears to accept just one
     word. Collapse any full-value selection we did not initiate; a genuine Cmd+A
     or mouse selection is preserved via the gesture timestamp. */
  const userSelectAtRef = useRef(0);
  const markUserSelection = () => {
    userSelectAtRef.current = Date.now();
  };
  const handleSelectionChange = (e: React.SyntheticEvent<HTMLInputElement>) => {
    if (Date.now() - userSelectAtRef.current < 500) return; // user asked for it
    const el = e.currentTarget;
    const whole = el.selectionStart === 0 && el.selectionEnd === el.value.length;
    if (!whole || el.value.length === 0) return;
    const end = el.value.length;
    // Collapsing fires another select event, but it is no longer a full-value
    // selection, so this does not recurse.
    el.setSelectionRange(end, end);
  };

  const { kind: scopedKind, query } = useMemo(() => parseQuery(rawInput), [rawInput]);

  // Filter before capping, and disable cmdk's second filtering/sorting pass.
  // alwaysShow is also used by sources that already ranked content matches.
  const enriched = useMemo(() => {
    const q = query.trim();
    return commands
      .filter((c) => scopedKind ? (c.kind ?? "command") === scopedKind : !c.scopeOnly)
      .map((c) => ({
        ...c,
        group: c.group || getGroup(c.id, c.label),
        frecency: getFrecencyScore(c.id),
        rank: q ? (Number.isFinite(c.searchScore) ? c.searchScore!
          : rankMatch(c.label + "\t" + c.id + "\t" + (c.keywords ?? ""), rawInput)) : 0,
      }))
      .filter((c) => !q || c.rank > 0 || c.alwaysShow || c.status)
      // NaN (neither has an order) falls through to frecency.
      .sort((a, b) => b.rank - a.rank || (a.order ?? Infinity) - (b.order ?? Infinity) || b.frecency - a.frecency);
  }, [commands, query, scopedKind, rawInput, open]);

  const sortedGroups = useMemo(() => {
    const available = new Map(enriched.map((command) => [command.id, command]));
    const recent = !scopedKind && !query.trim()
      ? getCommandHistory()
        .map((id) => available.get(id))
        .filter((command): command is typeof enriched[number] => !!command && !command.status && !command.keepOpen)
        .slice(0, 5)
      : [];
    const recentIds = new Set(recent.map((command) => command.id));
    const groups = new Map<string, typeof enriched>();
    for (const command of enriched) {
      if (recentIds.has(command.id)) continue;
      const group = groups.get(command.group) ?? [];
      group.push(command);
      groups.set(command.group, group);
    }
    // Unknown producer groups must remain reachable, too.
    const names = orderPaletteGroups(
      [...groups.keys()],
      (name) => Math.max(0, ...groups.get(name)!.filter((command) => !command.status).map((command) => command.rank)),
      Boolean(query.trim()),
    );
    const result = names.map((name) => {
      const all = groups.get(name)!;
      const results = all.filter((command) => !command.status);
      const capped = !scopedKind && !expandedGroups.has(name) && results.length > GROUP_CAP;
      const visibleIds = new Set(results.slice(0, GROUP_CAP).map((command) => command.id));
      const items = capped ? all.filter((command) => command.status || visibleIds.has(command.id)) : all;
      const kinds = new Set(results.map((command) => command.kind ?? "command"));
      const onlyKind = kinds.size === 1 ? [...kinds][0] : null;
      return { name, items, hidden: capped ? results.length - GROUP_CAP : 0, kind: onlyKind };
    });
    return recent.length
      ? [{ name: "Recent", items: recent, hidden: 0, kind: null }, ...result]
      : result;
  }, [enriched, scopedKind, query, expandedGroups]);

  // Places are chosen across the visible rows, so two never read the same.
  const fileRows = useMemo(() => {
    const rows = sortedGroups.flatMap((group) => group.items).filter(isFileRow);
    const views = fileViews(rows.map(fileOf), { root, home });
    return new Map(rows.map((row, index) => [row.id, views[index]]));
  }, [sortedGroups, root, home]);

  // Async sources (files, notes) can land above the row cmdk auto-selected.
  // Until the person moves the highlight themselves, keep it on the top row.
  const navigatedRef = useRef(false);
  const browsingRef = useRef(false);
  const firstResult = actionTarget ? "" : (sortedGroups.flatMap((group) => group.items).find((command) => !command.status)?.id ?? "");
  useLayoutEffect(() => {
    navigatedRef.current = false;
    browsingRef.current = false;
  }, [open, rawInput, scopedKind, actionTarget]);
  useEffect(() => {
    if (firstResult && !navigatedRef.current) setSelectedValue(firstResult);
  }, [firstResult]);
  useLayoutEffect(() => {
    if (!open || confirmation || navigatedRef.current || browsingRef.current) return;
    // Wait for cmdk to commit its option registry and controlled selection.
    const frame = requestAnimationFrame(() => {
      if (listRef.current && !navigatedRef.current && !browsingRef.current) revealPaletteSelection(listRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [open, confirmation, rawInput, sortedGroups, selectedValue, actionTarget]);


  const resolveSelected = (): Command | null => commands.find((command) => command.id === selectedValue) ?? null;
  const primaryAction = (command: Command): MenuAction => ({
    label: command.primaryLabel ?? ((command.kind ?? "command") === "command" ? "Run" : "Open"),
    keys: "Enter",
    confirmation: command.confirmation,
    run: command.run,
  });
  const actionsFor = (command: Command): MenuAction[] => [
    primaryAction(command),
    ...(command.secondary ? [{ ...command.secondary, keys: "Ctrl/Cmd+Enter" }] : []),
    ...(command.actions ?? []),
  ];
  const visibleActions = actionTarget
    ? actionsFor(actionTarget).map((action, index) => ({ ...action, index }))
      .filter((action) => !rawInput.trim() || rankText(action.label + " " + (action.hint ?? ""), rawInput.trim()) > 0)
    : [];
  const selectedCommand = actionTarget ?? resolveSelected();
  const selectedAction = actionTarget
    ? visibleActions.find((action) => "action:" + action.index === selectedValue)
    : selectedCommand ? primaryAction(selectedCommand) : null;
  const moreGroup = sortedGroups.find((group) => "more:" + group.name === selectedValue);
  const primaryLabel = selectedAction?.label ?? (moreGroup && !actionTarget ? "Show more" : null);
  const context = selectedCommand && !actionTarget ? footerContext(selectedCommand, home) : undefined;
  const targetFile = actionTarget && isFileRow(actionTarget) ? fileViews([fileOf(actionTarget)], { root, home })[0] : null;
  const targetName = targetFile?.name ?? actionTarget?.label ?? "";
  const targetDetail = actionTarget?.detail ?? targetFile?.full;

  const restoreInputFocus = () => {
    const generation = generationRef.current;
    requestAnimationFrame(() => {
      if (openRef.current && generationRef.current === generation) inputRef.current?.focus();
    });
  };
  const closeActions = () => {
    setActionTarget(null);
    setRawInput(preActionInputRef.current);
    preActionInputRef.current = "";
    setError(null);
    restoreInputFocus();
  };
  const openActions = () => {
    const command = resolveSelected();
    if (!openRef.current || !command || command.status || runningRef.current) return;
    preActionInputRef.current = rawInput;
    setActionTarget(command);
    setRawInput("");
    setError(null);
    restoreInputFocus();
  };
  const cancelConfirmation = () => {
    if (runningRef.current) return;
    setConfirmation(null);
    setError(null);
    restoreInputFocus();
  };

  const execute = async (command: Command, action: CommandAction) => {
    if (!openRef.current || runningRef.current || command.status) return;
    const generation = generationRef.current;
    const current = () => openRef.current && generationRef.current === generation;
    runningRef.current = true;
    setRunning(true);
    setError(null);
    // Restore the source query before a scope action rewrites it, not afterwards.
    if (command.keepOpen && actionTarget) closeActions();
    try {
      await action.run();
      if (!command.keepOpen && !command.transient) recordCommandUse(command.id);
      if (!current()) return;
      setConfirmation(null);
      if (!command.keepOpen) onClose();
      else restoreInputFocus();
    } catch (cause) {
      if (!current()) return;
      setError((cause instanceof Error ? cause.message : String(cause)).slice(0, 1000));
      if (!confirmation) restoreInputFocus();
    } finally {
      if (current()) {
        runningRef.current = false;
        setRunning(false);
      }
    }
  };
  const requestAction = (command: Command, action: CommandAction) => {
    if (!openRef.current || runningRef.current || command.status) return;
    setError(null);
    if (action.confirmation) {
      setConfirmation({ command, action });
      return;
    }
    void execute(command, action);
  };

  const applyScope = (kind: LauncherKind | null) => {
    setRawInput(scopeQuery(kind, rawInput));
    setFiltersVisible(false);
    historyIndexRef.current = -1;
    setError(null);
    restoreInputFocus();
  };
  const focusFilters = (toggle = false) => {
    if (toggle && filtersVisible) {
      setFiltersVisible(false);
      restoreInputFocus();
      return;
    }
    setFiltersVisible(true);
    const generation = generationRef.current;
    requestAnimationFrame(() => {
      if (openRef.current && generationRef.current === generation) filtersRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
    });
  };
  const showMore = (group: typeof sortedGroups[number]) => {
    // Files may contain grep hits. Infer the scope from rows, never the heading.
    if (group.kind && FILTER_KINDS.includes(group.kind)) applyScope(group.kind);
    else {
      setExpandedGroups((previous) => new Set([...previous, group.name]));
      restoreInputFocus();
    }
  };
  const historyStep = (direction: 1 | -1) => {
    if (direction === 1 && historyIndexRef.current === -1) {
      const available = new Set(commands.filter((command) => !command.status && !command.keepOpen).map((command) => command.id));
      historyRef.current = getCommandHistory().filter((id) => available.has(id));
    }
    const history = historyRef.current;
    if (!history.length) return;
    historyIndexRef.current = direction === 1
      ? Math.min(historyIndexRef.current + 1, history.length - 1)
      : Math.max(historyIndexRef.current - 1, -1);
    const command = commands.find((item) => item.id === history[historyIndexRef.current]);
    setRawInput(command?.label ?? "");
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!openRef.current) { event.preventDefault(); return; }
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (runningRef.current) {
      event.preventDefault();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") markUserSelection();
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key)
      || (event.ctrlKey && ["n", "p", "j", "k"].includes(event.key.toLowerCase()))) navigatedRef.current = true;
    if (!actionTarget && event.altKey && (event.code === "KeyS" || event.key.toLowerCase() === "s")) {
      event.preventDefault();
      focusFilters();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === ".") {
      event.preventDefault();
      if (actionTarget) closeActions();
      else openActions();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      // Action-menu Enter must execute the selected verb, not an unrelated row.
      if (actionTarget) {
        if (selectedAction) requestAction(actionTarget, selectedAction);
      } else {
        const command = resolveSelected();
        if (command?.secondary) requestAction(command, command.secondary);
      }
      return;
    }
    if (event.key === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      event.currentTarget.dispatchEvent(new KeyboardEvent("keydown", {
        key: event.shiftKey ? "ArrowUp" : "ArrowDown",
        bubbles: true,
        cancelable: true,
      }));
      return;
    }
    if (!actionTarget && event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      historyStep(event.key === "ArrowUp" ? 1 : -1);
    }
  };

  return (
    <CommandDialog
      open={open}
      inert={!open}
      role={confirmation ? "alertdialog" : "dialog"}
      className={cn("launcher-palette search-dialog", anchoredOpen && "launcher-palette-anchored")}
      onOpenChange={(nextOpen) => { if (openRef.current && !nextOpen && !runningRef.current) onClose(); }}
      onOpenAutoFocus={(event) => event.preventDefault()}
      onEscapeKeyDown={(event) => {
        if (runningRef.current) event.preventDefault();
        else if (confirmation) {
          event.preventDefault();
          cancelConfirmation();
        } else if (actionTarget) {
          event.preventDefault();
          closeActions();
        } else if (filtersRef.current?.contains(document.activeElement)) {
          event.preventDefault();
          setFiltersVisible(false);
          restoreInputFocus();
        }
      }}
    >
      {confirmation ? (
        <>
          <SearchDialogBody className="launcher-confirmation">
            <DialogTitle className="launcher-confirm-title">{confirmation.action.confirmation!.title}</DialogTitle>
            <DialogDescription className="launcher-confirm-description">{confirmation.action.confirmation!.description}</DialogDescription>
          </SearchDialogBody>
          {error && <p role="alert" className="launcher-error">{error}</p>}
          <SearchDialogFooter className="launcher-confirm-actions">
            <div className="search-dialog-footer-end">
              <button ref={cancelRef} type="button" disabled={running} className="launcher-button" onClick={cancelConfirmation}>Cancel</button>
              <button type="button" disabled={running} className="launcher-button launcher-button-primary" onClick={() => void execute(confirmation.command, confirmation.action)}>
                {running ? "Working…" : confirmation.action.confirmation!.confirmLabel ?? confirmation.action.label}
              </button>
            </div>
          </SearchDialogFooter>
        </>
      ) : (
        <CommandRoot
          className="search-dialog-layout" label="Command Center" onMouseDown={keepSearchFocus}
          value={selectedValue} onValueChange={setSelectedValue} shouldFilter={false} loop aria-busy={running}
          onKeyDownCapture={(event) => {
            // Native buttons (source filters, scope clear, footer) must activate
            // themselves, not cmdk's currently selected result as well.
            if (event.key === "Enter" && event.target instanceof Element && event.target.closest("button")) {
              event.stopPropagation();
            }
          }}
        >
          <CommandInput
            ref={inputRef}
            autoFocus
            disabled={running}
            leftSlot={actionTarget
              ? <ScopePill kind={actionTarget.kind ?? "command"} onClear={closeActions} />
              : scopedKind ? <ScopePill kind={scopedKind} onClear={() => applyScope(null)} /> : undefined}
            aria-keyshortcuts={actionTarget ? undefined : "Alt+ArrowUp Alt+ArrowDown"}
            placeholder={actionTarget
              ? "Filter actions for " + targetName + "…"
              : scopedKind ? "Search " + SCOPE_LABELS[scopedKind].label.toLowerCase() + "…"
                : "Search commands, files, and more…"}
            value={rawInput}
            onValueChange={(value) => {
              historyIndexRef.current = -1;
              setRawInput(value);
              setError(null);
            }}
            onKeyDown={handleKeyDown}
            onSelect={handleSelectionChange}
            onPointerDown={markUserSelection}
            onDoubleClick={markUserSelection}
          />
          <SearchDialogBody
            onWheelCapture={() => { browsingRef.current = true; }}
            onPointerDownCapture={() => { browsingRef.current = true; }}
          >
            {!actionTarget && (
              <div
                ref={filtersRef}
                id="launcher-source-filters"
                className="launcher-filters"
                hidden={!filtersVisible}
                role="group"
                aria-label="Filter results by source"
                aria-keyshortcuts="Alt+S"
                onWheel={(event) => { event.currentTarget.scrollLeft += event.deltaY; }}
                onKeyDown={(event) => {
                  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
                  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                  if (index < 0) return;
                  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault();
                    event.stopPropagation();
                    buttons[(index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
                  }
                }}
              >
                <button type="button" aria-pressed={!scopedKind} disabled={running} onClick={() => applyScope(null)}>All</button>
                {FILTER_KINDS.map((kind) => (
                  <button key={kind} type="button" aria-pressed={scopedKind === kind} disabled={running} onClick={() => applyScope(kind)}>
                    {SCOPE_LABELS[kind].label}
                  </button>
                ))}
              </div>
            )}
            {actionTarget && (
              <div className="launcher-target" onMouseDown={allowSelection}>
                <div className="launcher-target-name truncate" title={targetName}>{targetName}</div>
                {targetDetail && <div className="launcher-target-detail">{targetDetail}</div>}
              </div>
            )}
            <CommandList ref={listRef} onPointerMove={() => { navigatedRef.current = true; }}>
              <CommandEmpty className="launcher-empty">
                <HugeiconsIcon icon={Search01Icon} size={20} strokeWidth={1.6} className="launcher-empty-mark" aria-hidden="true" />
                <p>{actionTarget ? "No matching actions." : "No results found."}</p>
                <p>{actionTarget ? "Try a different action name." : "Try a command, file name, or source such as files:."}</p>
                {rawInput && <button type="button" className="launcher-button" disabled={running} onClick={() => {
                  setRawInput("");
                  historyIndexRef.current = -1;
                  setError(null);
                  restoreInputFocus();
                }}>Clear search</button>}
              </CommandEmpty>
              {actionTarget ? (
                <CommandGroup heading="Actions">
                  {visibleActions.map((action) => (
                    <CommandItem key={action.index} value={"action:" + action.index} disabled={running} onSelect={() => requestAction(actionTarget, action)}>
                      <span aria-hidden="true" data-kind={actionTarget.kind ?? "command"} className="launcher-kind-icon">
                        <HugeiconsIcon icon={FlashIcon} size={16} strokeWidth={1.6} aria-hidden="true" />
                      </span>
                      <span className="launcher-label truncate">{action.label}</span>
                      {action.keys ? <Keycap keys={action.keys} /> : action.hint && <RowHint hint={action.hint} />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : sortedGroups.map((group) => (
                <CommandGroup key={group.name} heading={group.name}>
                  {group.items.map((command) => {
                    const file = fileRows.get(command.id);
                    return (
                      <CommandItem
                        key={command.id}
                        value={command.id}
                        // A file row is named by its full path; keep its visible hint (unsaved, current) in that name.
                        aria-label={file ? [file.full, command.hint].filter(Boolean).join(", ") : undefined}
                        // Not shown on the row; the actions menu lists it with its keys.
                        aria-description={command.secondary ? `${command.secondary.label}: ${readShortcut("Ctrl/Cmd+Enter", IS_MAC)!.name}` : undefined}
                        // A long name that the row truncates is whole in its tooltip.
                        title={file?.full ?? (command.label.length > 56 ? command.label : undefined)}
                        className={command.status ? "launcher-status-row" : undefined}
                        disabled={command.status || running || undefined}
                        onSelect={() => requestAction(command, primaryAction(command))}
                      >
                        <span aria-hidden="true" data-kind={command.kind ?? "command"} data-hue={launcherHue(command.id, command.kind ?? "command", command.status)} className="launcher-kind-icon">
                          <HugeiconsIcon icon={getIcon(command.id, command.kind ?? "command")} size={16} strokeWidth={1.6} aria-hidden="true" />
                        </span>
                        {file
                          ? <FileLabel command={command} view={file} query={query} />
                          : <>
                            <HighlightLabel text={command.label} indices={command.status ? [] : getMatchIndices(command.label, query)} className="launcher-label" />
                            {command.hint && <RowHint hint={command.hint} />}
                          </>}
                      </CommandItem>
                    );
                  })}
                  {group.hidden > 0 && (
                    <CommandItem
                      value={"more:" + group.name}
                      disabled={running}
                      className="launcher-show-more"
                      onSelect={() => showMore(group)}
                    >
                      Show {group.hidden} more results
                      <span className="sr-only"> in {group.name}</span>
                    </CommandItem>
                  )}
                </CommandGroup>
              ))}
            </CommandList>
            {error && <p role="alert" className="launcher-error" onMouseDown={allowSelection}>{error}</p>}
          </SearchDialogBody>
          <SearchDialogFooter className="launcher-footer" aria-live="polite">
            {actionTarget
              ? <button type="button" className="search-dialog-action" disabled={running} aria-keyshortcuts="Escape" onClick={closeActions}><Keycap keys="Esc" silent />Back</button>
              : <button type="button" className="search-dialog-action launcher-sources-toggle" disabled={running} aria-keyshortcuts="Alt+S" aria-expanded={filtersVisible} aria-controls="launcher-source-filters" title={`Sources (${capOf("Alt+S")})`} onClick={() => focusFilters(true)}>Sources<Keycap keys="Alt+S" silent /></button>}
            {/* Beside a control that never moves, so arrowing changes only the words. */}
            {context
              ? <span className="launcher-footer-context truncate" title={selectedCommand?.detail ?? context}>{context.slice(0, 300)}</span>
              : <span className="launcher-footer-context search-dialog-key" aria-hidden="true" title={actionTarget ? undefined : `Recent commands (${capOf("Alt+Up")} / ${capOf("Alt+Down")})`}><kbd>↑↓</kbd>Navigate</span>}
            <div className="search-dialog-footer-end">
              {!actionTarget && selectedCommand && !selectedCommand.status && <button type="button" className="search-dialog-action" disabled={running} onClick={openActions} aria-keyshortcuts={IS_MAC ? "Meta+." : "Control+."} title={`Actions (${capOf("Ctrl/Cmd+.")})`}>Actions<Keycap keys="Ctrl/Cmd+." silent /></button>}
              {(running || primaryLabel) && <span className="search-dialog-key launcher-primary">{running ? "Working…" : <><Keycap keys="Enter" /><span className="truncate">{primaryLabel}</span></>}</span>}
            </div>
          </SearchDialogFooter>
        </CommandRoot>
      )}
    </CommandDialog>
  );
}
