import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type * as React from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowDataTransferHorizontalIcon,
  Cancel01Icon,
  ComputerTerminal02Icon,
  DatabaseIcon,
  Globe02Icon,
  FullScreenIcon,
  LayoutTwoColumnIcon,
  PencilEdit02Icon,
  PictureInPictureOnIcon,
  PinIcon,
  PlusSignIcon,
  Settings01Icon,
  TimelineListIcon,
} from "@hugeicons/core-free-icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { leafIds } from "../terminal/paneUtils";
import { getTerminalStatus, subscribeTerminalStatus } from "../terminal/statusBarState";
import { ExplorerEntryIcon } from "../explorer/ExplorerEntryIcon";
import { FileMenuInfo } from "../explorer/FileMenuInfo";
import type { OpenFile } from "../editor/EditorArea";
import type { TermTab } from "../useTerminalTabs";
import type { ActiveTab } from "./types";
import { stripFiles } from "./tabOrder";
import { workspaceActiveRef, workspaceTabKey, workspaceTabOrder } from "../browser/previewTabs";
import { keepPreview, setPresentation, type Preview } from "../browser/previewStore";
import { externalTarget, withoutCredentials } from "../browser/address";
import "../browser/previewTabs.css";
import { TAB_INDICATOR_WORDS, useTabIndicators, type TabIndicator, type TabIndicators } from "./tabIndicators";
import { bulkCloseTargets, type BulkCloseMode } from "./bulkClose";
import {
  HuskContextMenuShortcut,
  huskContextMenuContentClass,
  huskContextMenuDangerClass,
  huskContextMenuItemClass,
} from "../components/HuskContextMenu";
import { commandCenterShortcut, historyShortcut, useOpenCommandCenter } from "./menuShortcuts";
import "./TabBar.css";
import { BRAND } from "../brand/brand";
import { IS_MAC } from "@/lib/platform";
import { focusShortcutAria, focusShortcutLabel } from "./focusMode";
import { FocusBar, type FocusBarTarget } from "./FocusBar";
import { GlyphMark } from "../brand/GlyphLogo";
import { copyMenuText } from "../components/copyMenuText";
import { useMenuPosition } from "../components/useMenuPosition";

/* Session and editor tabs share a calm, compact workspace strip. */

const TAB_COLORS = [
  { name: "red", class: "border-l-red-500", hex: "#ef4444" },
  { name: "blue", class: "border-l-blue-500", hex: "#3b82f6" },
  { name: "green", class: "border-l-emerald-500", hex: "#10b981" },
  { name: "violet", class: "border-l-violet-500", hex: "#8b5cf6" },
  { name: "amber", class: "border-l-amber-500", hex: "#f59e0b" },
  { name: "cyan", class: "border-l-cyan-500", hex: "#06b6d4" },
  { name: "pink", class: "border-l-pink-500", hex: "#ec4899" },
  { name: "slate", class: "border-l-slate-500", hex: "#64748b" },
];

/* An overflowing strip fades out over this width on each side with hidden
   tabs (TabBar.css --husk-tab-fade). A revealed tab stops just clear of it. */
const TAB_FADE = 20;

/* A new tab is measured while it slides in. Where it will settle is what
   counts, or it stops inside the fade. */
function slideOffset(tab: HTMLElement): number {
  if (!tab.getAnimations?.().length) return 0;
  return new DOMMatrixReadOnly(getComputedStyle(tab).transform).m41;
}

function revealTabInStrip(tab: HTMLElement, strip: HTMLElement): void {
  const tabRect = tab.getBoundingClientRect();
  const stripRect = strip.getBoundingClientRect();
  const offset = slideOffset(tab);
  const left = tabRect.left - offset;
  const right = tabRect.right - offset;
  // Scroll this viewport only, never the window or workspace.
  if (left < stripRect.left) strip.scrollLeft -= stripRect.left - left + TAB_FADE;
  else if (right > stripRect.right) strip.scrollLeft += right - stripRect.right + TAB_FADE;
}

type Overflow = { left: boolean; right: boolean; hidden: number; running: number; unsaved: number };
const sameOverflow = (a: Overflow, b: Overflow) =>
  a.left === b.left && a.right === b.right && a.hidden === b.hidden && a.running === b.running && a.unsaved === b.unsaved;

/** The overflow control's accessible name: how many tabs, how many are out of
 *  view, and whether any of those is running or unsaved. */
function overflowLabel(total: number, overflow: Overflow): string {
  const notes = [
    overflow.running ? `${overflow.running} running` : "",
    overflow.unsaved ? `${overflow.unsaved} unsaved` : "",
  ].filter(Boolean).join(", ");
  const hidden = overflow.hidden === 1 ? "1 is out of view" : overflow.hidden ? `${overflow.hidden} are out of view` : "";
  const state = [hidden, notes].filter(Boolean).join(", ");
  return `Show all ${total} tabs.${state ? ` ${state.charAt(0).toUpperCase()}${state.slice(1)}.` : ""}`;
}

/* A tab's title. The hidden copy in the active weight (TabBar.css) keeps a
   content-sized tab, such as a pinned one, as wide when it becomes active, so
   selecting it never shifts the tabs beside it. */
function TabLabel({ text }: { text: string }) {
  return (
    <span className="husk-tab-label" data-label={text}>
      <span className="husk-tab-label-text">{text}</span>
    </span>
  );
}

/* Labels of the terminal layout actions; PaneActions shows one of each pair,
   and the bar reserves room for the wider one (see TrailingActions). */
const PANE_ACTION_LABELS = { split: "Split", switchPane: "Switch pane", focus: "Focus" } as const;

type TabHue = "glyph" | "files" | "connect";

/** Terminal tabs with a pane in an observed remote shell (SSH or Mosh), with
 *  the hosts those panes reported, read as the status bar reads them. Keyed
 *  by content, like the tab indicators, so a re-render keeps one subscription. */
function useRemoteTabs(termTabs: readonly TermTab[]): ReadonlyMap<number, readonly string[]> {
  const leafKey = termTabs.map((tab) => `${tab.id}:${leafIds(tab.root).join(",")}`).join(";");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tabs = useMemo(() => termTabs.map((tab) => ({ id: tab.id, leaves: leafIds(tab.root) })), [leafKey]);
  const subscribe = useCallback((listener: () => void) => {
    const stops = tabs.flatMap((tab) => tab.leaves.map((leaf) => subscribeTerminalStatus(leaf, listener)));
    return () => { for (const stop of stops) stop(); };
  }, [tabs]);
  // A string, so an unchanged state is the same snapshot.
  const read = useCallback(() => JSON.stringify(tabs.flatMap((tab) => {
    const remote = tab.leaves.map((leaf) => getTerminalStatus(leaf)).filter((status) => status?.scope === "remote");
    return remote.length ? [[tab.id, [...new Set(remote.flatMap((status) => status?.host ? [status.host] : []))]] as const] : [];
  })), [tabs]);
  const snapshot = useSyncExternalStore(subscribe, read, read);
  return useMemo(() => new Map(JSON.parse(snapshot) as [number, string[]][]), [snapshot]);
}

/** A terminal tab's accessible name: its title, its panes, and where a remote
 *  shell runs, since the strip shows that only as the icon's shape and hue. */
function terminalTabLabel(tab: TermTab, remoteHosts?: readonly string[]): string {
  const panes = leafIds(tab.root).length;
  return [
    tab.title,
    panes > 1 && `${panes} panes`,
    remoteHosts && (remoteHosts.length ? `remote: ${remoteHosts.join(", ")}` : "remote"),
  ].filter(Boolean).join(", ");
}

type TabChipProps = {
  label: string;
  /** Hover text that adds something the tab never shows, such as a file's
   *  path. Without it, the title is offered on hover only when it is cut off. */
  title?: string;
  active: boolean;
  onClick: () => void;
  onClose?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  animate?: boolean;
  color?: string;
  pinned?: boolean;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  onDragEnd?: () => void;
  dragOver?: boolean;
  onMouseDragStart?: () => void;
  onMouseDragEnter?: () => void;
  onMouseDragEnd?: () => void;
  isMouseDragging?: boolean;
  /** Observed state shown as a dot after the title: a running command, or
   *  text that closing would lose. */
  indicator?: TabIndicator;
  /** Keep the dot's room even without one, so a content-sized (pinned) tab
   *  never changes width when a command starts or a file is edited. */
  reserveIndicator?: boolean;
  /** A quick preview, replaced by the next one until it is kept (italic). */
  quick?: boolean;
  /** The feature hue of the tab's leading icon (glyph.css, semantic colour);
   *  without one the icon is slate. */
  hue?: TabHue;
  children: React.ReactNode;
};

function TabChip({ label, title, active, onClick, onClose, onContextMenu, onDoubleClick, animate, color, pinned, draggable, onDragStart, onDragOver, onDrop, onDragEnd, dragOver, onMouseDragStart, onMouseDragEnter, onMouseDragEnd, isMouseDragging, indicator, reserveIndicator, quick, hue, children }: TabChipProps) {
  const chipRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const mouseDownRef = useRef<{ x: number; y: number; time: number } | null>(null);
  /* Persisted tab colours use the original Tailwind border-class tokens. Keep
     accepting those values, but translate them into a real colour variable so
     the presentation can evolve without invalidating existing preferences. */
  const tabColor = TAB_COLORS.find((candidate) => candidate.class === color)?.hex;

  const handleCloseClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClose?.();
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    mouseDownRef.current = { x: e.clientX, y: e.clientY, time: Date.now() };
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (!mouseDownRef.current) return;
    const dx = e.clientX - mouseDownRef.current.x;
    const dy = e.clientY - mouseDownRef.current.y;
    const dt = Date.now() - mouseDownRef.current.time;
    // If moved more than 5px or held for >300ms, treat as drag start
    if ((Math.abs(dx) > 5 || Math.abs(dy) > 5) && dt > 300) {
      onMouseDragStart?.();
    }
    mouseDownRef.current = null;
  };

  /* Measured on hover rather than observed per tab: the title is offered
     only when the tab cuts it off, and a file's path (`title`) always. */
  const offerTitleIfCut = () => {
    const main = mainRef.current;
    if (!main || title) return;
    const text = main.querySelector<HTMLElement>(".husk-tab-label-text");
    if (text && text.scrollWidth > text.clientWidth) main.setAttribute("title", label);
    else main.removeAttribute("title");
  };

  const handleMouseEnter = () => {
    offerTitleIfCut();
    if (isMouseDragging) {
      onMouseDragEnter?.();
    }
  };

  const handleMouseLeave = () => {
    if (isMouseDragging) {
      onMouseDragEnd?.();
    }
  };

  return (
    /* The chip is presentational; the tab and its close button are siblings.
       A control nested inside role="tab" is invalid ARIA, and WebKit resolved
       an accessibility press on the tab (VoiceOver, Switch Control) to the
       nested Close button, closing the tab instead of selecting it. */
    <div
      ref={chipRef}
      role="presentation"
      data-active-tab={active ? "true" : undefined}
      data-tab-color={tabColor ? "true" : undefined}
      data-pinned={pinned ? "true" : undefined}
      data-closable={onClose ? "true" : undefined}
      data-indicator={indicator}
      data-reserve-indicator={reserveIndicator ? "true" : undefined}
      data-quick={quick ? "true" : undefined}
      data-tab-hue={hue}
      style={tabColor ? ({ "--tab-color": tabColor } as React.CSSProperties) : undefined}
      // The chip's padding still selects, as before; only the tab is focusable.
      onClick={(e) => { if (e.target === e.currentTarget) onClick(); }}
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={cn(
        /* Width comes from TabBar.css: one shared width that compresses
           evenly to a readable minimum; pinned tabs fit their label. */
        "husk-tab-chip group relative flex items-center gap-1 overflow-hidden select-none",
        animate && "animate-tab-slide-in",
        dragOver && "ring-1 ring-primary/50 bg-primary/5",
        draggable && "cursor-grab active:cursor-grabbing",
        isMouseDragging && "opacity-50",
      )}
    >
      <div
        ref={mainRef}
        role="tab"
        aria-label={indicator ? `${label}, ${TAB_INDICATOR_WORDS[indicator]}` : label}
        aria-selected={active}
        tabIndex={active ? 0 : -1}
        title={title}
        className="husk-tab-main flex min-w-0 flex-1 items-center gap-1.5 self-stretch"
        onClick={onClick}
        onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onClick();
        } else if (e.key === "Delete" && onClose) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        } else if ((e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) && onContextMenu) {
          // The tab's menu from the keyboard, opened below the tab, as in Files.
          e.preventDefault();
          e.stopPropagation();
          const bounds = e.currentTarget.getBoundingClientRect();
          chipRef.current?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: bounds.left + 20, clientY: bounds.bottom }));
        }
      }}
      >
        {pinned && <HugeiconsIcon icon={PinIcon} size={9} className="shrink-0 opacity-60" />}
        {children}
        {(indicator || reserveIndicator) && <span className="husk-tab-state" data-state={indicator} aria-hidden="true" />}
      </div>
      {onClose ? (
        <button
          type="button"
          tabIndex={active ? 0 : -1}
          aria-label={`Close ${label}`}
          onClick={handleCloseClick}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="husk-tab-close shrink-0"
        >
          <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} />
        </button>
      ) : null}
      {tabColor && <span aria-hidden="true" className="husk-tab-color-mark" />}
    </div>
  );
}

function TabColorPicker({
  value,
  onChange,
}: {
  value?: string;
  onChange: (color: string | undefined) => void;
}) {
  return (
    <div className="px-2 py-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Color</span>
        <button
          type="button"
          onClick={() => onChange(undefined)}
          className="rounded px-1 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          None
        </button>
      </div>
      <div className="mt-1.5 grid grid-cols-4 gap-1.5">
        {TAB_COLORS.map((color) => {
          const selected = value === color.class;
          return (
            <button
              key={color.name}
              type="button"
              aria-label={`${color.name} tab color`}
              aria-pressed={selected}
              onClick={() => onChange(color.class)}
              className={cn(
                "group/swatch flex h-6 items-center justify-center rounded-md border bg-card/30 transition-[border-color,background-color,transform] hover:scale-105 hover:bg-muted/70",
                selected ? "border-foreground/45 bg-muted/80" : "border-border/35",
              )}
              title={color.name}
            >
              <span
                className={cn(
                  "size-3 rounded-full transition-shadow",
                  selected && "ring-2 ring-foreground/25 ring-offset-1 ring-offset-background",
                )}
                style={{ backgroundColor: color.hex }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}


export function TabBar({
  termTabs,
  openFiles,
  active,
  onSelectTerm,
  onSelectFile,
  onCloseTerm,
  onCloseFile,
  onNewTerm,
  onRenameTerm,
  onSetTabColor,
  onPinTerm,
  onUnpinTerm,
  onPinFile,
  onUnpinFile,
  onMoveTerm,
  onMoveFile,
  settingsOpen,
  onSelectSettings,
  onCloseSettings,
  onSelectAi,
  onCloseAi,
  aiOpen,
  onPinAi,
  onUnpinAi,
  onSetAiTabColor,
  aiPinned,
  aiColor,
  animationsEnabled,
  paneControls = null,
  onShowAllTabs,
  onCloseTerms,
  onCloseFiles,
  onOpenTermHistory,
  focusMode = false,
  focusNavigatorOpen = false,
  onExitFocus,
  focusReviewCount = 0,
  onFocusReview,
  previews = NO_PREVIEWS,
  onSelectPreview,
  onClosePreview,
}: {
  termTabs: TermTab[];
  openFiles: OpenFile[];
  active: ActiveTab;
  onSelectTerm: (id: number) => void;
  onSelectFile: (path: string) => void;
  onCloseTerm: (id: number) => void;
  /** May return a promise that settles once an unsaved-text question is answered. */
  onCloseFile: (path: string) => unknown;
  onNewTerm: () => void;
  onRenameTerm: (id: number, title: string) => void;
  onSetTabColor: (id: number, color: string | undefined) => void;
  onPinTerm: (id: number) => void;
  onUnpinTerm: (id: number) => void;
  onPinFile: (path: string) => void;
  onUnpinFile: (path: string) => void;
  onMoveTerm: (fromIndex: number, toIndex: number) => void;
  onMoveFile: (fromIndex: number, toIndex: number) => void;
  settingsOpen: boolean;
  onSelectSettings: () => void;
  onCloseSettings: () => void;
  onSelectAi: () => void;
  onCloseAi: () => void;
  aiOpen: boolean;
  onPinAi: () => void;
  onUnpinAi: () => void;
  onSetAiTabColor?: (color: string | undefined) => void;
  aiPinned: boolean;
  /** CORE workspace controls for the active terminal tab; null elsewhere. */
  paneControls?: PaneControls | null;
  aiColor?: string;
  animationsEnabled?: boolean;
  /** Opens the Tab Navigator; offered while the strip has tabs out of view. */
  onShowAllTabs?: () => void;
  /** Close other terminals, or those to the right of `id` (the tab's menu). */
  /** May return a promise that settles once any question is answered. */
  onCloseTerms?: (id: number, mode: BulkCloseMode) => unknown;
  /** Close other editor tabs, or those to the right of `path`. */
  onCloseFiles?: (path: string, mode: BulkCloseMode) => unknown;
  /** Recall for a terminal tab's focused pane (registry.openTerminalHistory).
   *  Offered on the active tab only: its pane is the one with a view listening. */
  onOpenTermHistory?: (leafId: number) => void;
  /** True terminal Focus Mode: the bar is the only chrome. FocusBar's row,
   *  with the Focus Capsule, replaces the strip and carries the window's drag
   *  region and controls, and Exit Focus. */
  focusMode?: boolean;
  /** The Tab Navigator is open, dropped from the Focus Capsule. */
  focusNavigatorOpen?: boolean;
  onExitFocus?: () => void;
  /** Ask Glyph reviews waiting while Focus hides the docked composer. */
  focusReviewCount?: number;
  onFocusReview?: () => void;
  /** Open previews, one tab each (src/browser/previewStore.ts). */
  previews?: readonly Preview[];
  onSelectPreview?: (id: string) => void;
  onClosePreview?: (id: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; kind: "term" | "file" | "ai" | "settings" | "strip" | "preview"; id: number; path?: string; preview?: string } | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const menuRef = useMenuPosition(menu);
  const menuFile = menu?.kind === "file" ? openFiles.find(f => f.path === menu.path) : undefined;
  const menuTerm = menu?.kind === "term" ? termTabs.find(t => t.id === menu.id) : undefined;
  const menuPreview = menu?.kind === "preview" ? previews.find((preview) => preview.id === menu.preview) : undefined;
  const openCommandCenter = useOpenCommandCenter();
  const recallLeaf = menuTerm && onOpenTermHistory && active.kind === "term" && active.id === menuTerm.id ? menuTerm.focused : null;
  useEffect(() => {
    if (!menu) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [menu]);
  /* Where focus was before the menu opened. A menu action that asks a
     question (unsaved text, running work) closes the menu first, and the
     dialog's own focus return then aims at the removed menu item. */
  const menuReturn = useRef<HTMLElement | null>(null);
  const afterMenuAction = (result: unknown) => {
    const returnTo = menuReturn.current;
    void Promise.resolve(result).finally(() => requestAnimationFrame(() => {
      const active = document.activeElement;
      if ((!active || active === document.body) && returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    }));
  };
  useEffect(() => {
    if (!menu) return;
    const element = menuRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menuReturn.current = previous;
    element?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus({ preventScroll: true });
    return () => {
      if (element?.contains(document.activeElement) || document.activeElement === document.body) previous?.focus({ preventScroll: true });
    };
  }, [menu, menuRef]);
  const typeahead = useRef({ text: "", timer: 0 });
  const menuKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); }
      setMenu(null);
      return;
    }
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next: HTMLButtonElement | undefined;
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      next = buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length];
    } else if (event.key.length === 1 && event.key !== " ") {
      window.clearTimeout(typeahead.current.timer);
      typeahead.current.text += event.key.toLocaleLowerCase();
      next = [...buttons.slice(index + 1), ...buttons.slice(0, index + 1)]
        .find((button) => button.textContent?.trim().toLocaleLowerCase().startsWith(typeahead.current.text));
      typeahead.current.timer = window.setTimeout(() => { typeahead.current.text = ""; }, 500);
    }
    next?.focus({ preventScroll: true });
  };
  const [editValue, setEditValue] = useState("");
  const canClose = termTabs.length + openFiles.length > 1;
  const tabBarRef = useRef<HTMLDivElement>(null);

  /* Closing tabs with the pointer keeps the others at their width until the
     pointer leaves the bar, so compressed tabs do not widen under it and the
     next tab's close button arrives where the last one was. */
  const [heldWidth, setHeldWidth] = useState<number | null>(null);
  const tabCount = termTabs.length + openFiles.length + previews.length + (settingsOpen ? 1 : 0) + (aiOpen ? 1 : 0);
  const tabCountRef = useRef(tabCount);
  useEffect(() => {
    // Opening a tab ends the hold: it may need the room to compress into.
    if (tabCount > tabCountRef.current) setHeldWidth(null);
    tabCountRef.current = tabCount;
  }, [tabCount]);
  const holdWidthsOnPointerClose = (event: React.MouseEvent) => {
    // detail is 0 when a key activated the button; only pointer clicks hold.
    if (event.detail === 0) return;
    const chip = (event.target as Element).closest(".husk-tab-close")?.closest<HTMLElement>(".husk-tab-chip");
    const width = chip?.getBoundingClientRect().width ?? 0;
    if (width > 0) setHeldWidth(width);
  };

  const indicators = useTabIndicators(termTabs, openFiles.map((file) => file.path));
  const remoteTabs = useRemoteTabs(termTabs);

  /* Overflow signposting: the strip fades out on each side that has tabs out
     of view, and a control after it says how many there are and opens the
     Tab Navigator. It shows only while tabs do not fit. */
  const [overflow, setOverflow] = useState<Overflow | null>(null);
  const overflowRef = useRef<HTMLButtonElement>(null);
  const measureOverflow = useCallback(() => {
    const strip = scrollRef.current;
    const list = tabBarRef.current;
    if (!strip || !list) return;
    /* When the window grows, include the space returned by removing the
       navigator. Otherwise the control can keep the last tab clipped by the
       very width it occupies. A one-pixel tolerance covers rounding. */
    const control = overflowRef.current;
    const reclaimed = control
      ? control.getBoundingClientRect().width + (parseFloat(getComputedStyle(strip.parentElement!).columnGap) || 0)
      : 0;
    if (strip.scrollWidth <= strip.clientWidth + reclaimed + 1) {
      setOverflow((previous) => (previous === null ? previous : null));
      return;
    }
    const view = strip.getBoundingClientRect();
    let hidden = 0;
    let running = 0;
    let unsaved = 0;
    for (const chip of list.querySelectorAll<HTMLElement>(".husk-tab-chip, .husk-tab-rename")) {
      const box = chip.getBoundingClientRect();
      // Less than half in view counts as out of view.
      if (Math.min(box.right, view.right) - Math.max(box.left, view.left) >= box.width / 2) continue;
      hidden += 1;
      if (chip.dataset.indicator === "running") running += 1;
      else if (chip.dataset.indicator) unsaved += 1;
    }
    const next = {
      left: strip.scrollLeft > 1,
      right: strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1,
      hidden, running, unsaved,
    };
    setOverflow((previous) => (previous && sameOverflow(previous, next) ? previous : next));
  }, []);
  // After every render: tabs, their widths and their dots may have changed.
  useLayoutEffect(measureOverflow);
  useEffect(() => {
    const strip = scrollRef.current;
    const list = tabBarRef.current;
    if (!strip || !list) return;
    let frame = 0;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; measureOverflow(); });
    };
    strip.addEventListener("scroll", schedule, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(strip);
    observer?.observe(list);
    return () => {
      strip.removeEventListener("scroll", schedule);
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [measureOverflow]);

  // Mouse-based drag state (more reliable than HTML5 DnD in Tauri/WebKit)
  const [mouseDrag, setMouseDrag] = useState<{ kind: "term" | "file"; fromIndex: number } | null>(null);
  const [mouseDragOverIndex, setMouseDragOverIndex] = useState<number | null>(null);
  const [mouseDragOverFileIndex, setMouseDragOverFileIndex] = useState<number | null>(null);

  // Prevent default drag behavior on the tab bar container
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  // Auxiliary views may not own a tab. Keep the strip keyboard-reachable even
  // then, without changing the selected workspace or mounting any sessions.
  useEffect(() => {
    const tabs = Array.from(tabBarRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
    const focusedTab = tabs.find((tab) => tab.getAttribute("aria-selected") === "true") ?? tabs[0];
    for (const tab of tabs) tab.tabIndex = tab === focusedTab ? 0 : -1;
  }, [active, termTabs, openFiles, previews, settingsOpen, aiOpen, aiPinned]);

  /* Reveal the active tab when it changes, moves, or the strip's width
     changes. Not when a background terminal retitles itself or a command
     finishes: those update the tabs too, and revealing then would snap the
     strip back while someone scrolls it to look at other tabs. */
  const order = workspaceTabOrder({ termTabs, openFiles, settingsOpen, aiOpen, aiPinned, previews });
  const activeRef = workspaceActiveRef(active);
  const activeKey = activeRef ? workspaceTabKey(activeRef) : "";
  const activePosition = activeRef ? order.findIndex((ref) => workspaceTabKey(ref) === activeKey) : -1;
  useEffect(() => {
    const bar = tabBarRef.current;
    const strip = scrollRef.current;
    if (!bar || !strip) return;
    const revealActiveTab = () => {
      const activeTab = bar.querySelector<HTMLElement>('[data-active-tab="true"]');
      if (!activeTab) return;
      revealTabInStrip(activeTab, strip);
    };
    revealActiveTab();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(revealActiveTab);
    observer?.observe(strip);
    return () => observer?.disconnect();
  }, [activeKey, activePosition]);

  // Horizontal wheel scroll
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      if (el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const beginRename = (id: number, current: string) => {
    setMenu(null);
    setEditValue(current);
    setEditingId(id);
  };
  const commitRename = () => {
    if (editingId != null && editValue.trim()) onRenameTerm(editingId, editValue.trim());
    setEditingId(null);
  };

  return (
    <div className={cn("husk-tab-bar flex min-w-0 items-center", focusMode && "husk-tab-bar-focus", focusMode && IS_MAC && "husk-tab-bar-focus-mac")}
      data-focus-mode={focusMode ? "" : undefined} data-tauri-drag-region={focusMode ? "" : undefined}
      onPointerLeave={() => setHeldWidth(null)} onContextMenu={(event) => {
      if (focusMode || event.defaultPrevented || (event.target as HTMLElement).closest('input, [role="menu"]')) return;
      event.preventDefault();
      setMenu({ x: event.clientX, y: event.clientY, kind: "strip", id: -1 });
    }}>
    <div
      ref={scrollRef}
      className="husk-tab-strip relative min-w-0 shrink overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      data-overflow-left={overflow?.left ? "true" : undefined}
      data-overflow-right={overflow?.right ? "true" : undefined}
    >
      {/* As wide as the strip, so tabs compress into it before it scrolls. */}
      <div
        className="husk-tab-list flex min-w-0 items-center gap-0.5"
        ref={tabBarRef}
        role="tablist"
        aria-label="Workspace tabs"
        style={heldWidth === null ? undefined : ({
          "--husk-tab-width": `${heldWidth}px`,
          "--husk-tab-min-width": `${heldWidth}px`,
        } as React.CSSProperties)}
        onClickCapture={holdWidthsOnPointerClose}
        onDragOver={handleDragOver}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey || e.target !== (e.target as HTMLElement).closest('[role="tab"]')) return;
          const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
          const current = tabs.indexOf(e.target as HTMLElement);
          if (current < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
          const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1
            : (current + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
          // Manual activation keeps keyboard navigation in the strip. Selecting
          // a terminal focuses its shell, so activate only on Enter/Space rather
          // than handing the next arrow key to that shell mid-navigation.
          for (const [index, tab] of tabs.entries()) tab.tabIndex = index === next ? 0 : -1;
          tabs[next].focus({ preventScroll: true });
          if (scrollRef.current) revealTabInStrip(tabs[next], scrollRef.current);
        }}
      >
        {/* Pinned Ask Glyph tab — rendered first when pinned */}
        {aiOpen && aiPinned && (
          <TabChip
            label={BRAND.ask}
            active={active.kind === "ai"}
            onClick={onSelectAi}
            animate={animationsEnabled}
            pinned={true}
            color={aiColor}
            hue="glyph"
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, kind: "ai", id: -1 });
            }}
          >
            <GlyphMark size={14} className="tab-identity-icon shrink-0" />
            <TabLabel text={BRAND.ask} />
          </TabChip>
        )}

        {/* Pinned file tabs — rendered first so they appear at the far left */}
        {openFiles.filter((f) => f.pinned).map((f) => {
          const originalIndex = openFiles.findIndex((of) => of.path === f.path);
          return (
            <TabChip
              key={`f${f.path}`}
              label={f.name}
              title={f.path}
              active={active.kind === "file" && active.path === f.path}
              onClick={() => onSelectFile(f.path)}
              onClose={undefined}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, kind: "file", id: originalIndex, path: f.path });
              }}
              animate={animationsEnabled}
              pinned={true}
              hue="files"
              indicator={indicators.unsaved.get(f.path)}
              reserveIndicator
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", `file:${f.path}`);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setMouseDragOverFileIndex(originalIndex);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const data = e.dataTransfer.getData("text/plain");
                const fromPath = data.startsWith("file:") ? data.slice(5) : null;
                const fromIndex = fromPath ? openFiles.findIndex((of) => of.path === fromPath) : -1;
                if (fromIndex >= 0 && fromIndex !== originalIndex) {
                  onMoveFile(fromIndex, originalIndex);
                }
                setMouseDragOverFileIndex(null);
              }}
              onDragEnd={() => {
                setMouseDragOverFileIndex(null);
              }}
              dragOver={mouseDragOverFileIndex === originalIndex}
              // Mouse-based drag fallback
              onMouseDragStart={() => setMouseDrag({ kind: "file", fromIndex: originalIndex })}
              onMouseDragEnter={() => {
                if (mouseDrag?.kind === "file" && mouseDrag.fromIndex !== originalIndex) {
                  setMouseDragOverFileIndex(originalIndex);
                }
              }}
              onMouseDragEnd={() => {
                if (mouseDrag?.kind === "file" && mouseDrag.fromIndex !== originalIndex && mouseDragOverFileIndex === originalIndex) {
                  onMoveFile(mouseDrag.fromIndex, originalIndex);
                }
                setMouseDrag(null);
                setMouseDragOverFileIndex(null);
              }}
              isMouseDragging={mouseDrag?.kind === "file" && mouseDrag.fromIndex === originalIndex}
            >
              <ExplorerEntryIcon name={f.name} size={14} className="tab-identity-icon" />
              <TabLabel text={f.name} />
            </TabChip>
          );
        })}
        {/* Terminal tabs */}
        {termTabs.map((t, index) =>
          editingId === t.id ? (
            <div
              key={`t${t.id}`}
              /* Same width rules as a tab (TabBar.css), so renaming moves nothing. */
              className="husk-tab-rename flex items-center gap-1.5"
              data-pinned={t.pinned ? "true" : undefined}
            >
              <HugeiconsIcon icon={remoteTabs.has(t.id) ? DatabaseIcon : ComputerTerminal02Icon} size={14} strokeWidth={1.75} className="tab-identity-icon shrink-0" />
              <input
                autoFocus
                aria-label="Rename terminal tab"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitRename();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setEditingId(null);
                  }
                }}
                className="min-w-0 flex-1 bg-transparent text-foreground outline-none"
              />
            </div>
          ) : (
            <TabChip
              key={`t${t.id}`}
              label={terminalTabLabel(t, remoteTabs.get(t.id))}
              active={active.kind === "term" && active.id === t.id}
              onClick={() => onSelectTerm(t.id)}
              onClose={t.pinned ? undefined : canClose ? () => onCloseTerm(t.id) : undefined}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, kind: "term", id: t.id });
              }}
              onDoubleClick={() => beginRename(t.id, t.title)}
              animate={animationsEnabled}
              color={t.color}
              pinned={t.pinned}
              hue={remoteTabs.has(t.id) ? "connect" : undefined}
              indicator={indicators.running.has(t.id) ? "running" : undefined}
              reserveIndicator={t.pinned}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", `term:${index}`);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setMouseDragOverIndex(index);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const data = e.dataTransfer.getData("text/plain");
                const fromIndex = data.startsWith("term:") ? parseInt(data.split(":")[1]) : -1;
                if (fromIndex >= 0 && fromIndex !== index) {
                  onMoveTerm(fromIndex, index);
                }
                setMouseDragOverIndex(null);
              }}
              onDragEnd={() => {
                setMouseDragOverIndex(null);
              }}
              dragOver={mouseDragOverIndex === index}
              // Mouse-based drag fallback
              onMouseDragStart={() => setMouseDrag({ kind: "term", fromIndex: index })}
              onMouseDragEnter={() => {
                if (mouseDrag?.kind === "term" && mouseDrag.fromIndex !== index) {
                  setMouseDragOverIndex(index);
                }
              }}
              onMouseDragEnd={() => {
                if (mouseDrag?.kind === "term" && mouseDrag.fromIndex !== index && mouseDragOverIndex === index) {
                  onMoveTerm(mouseDrag.fromIndex, index);
                }
                setMouseDrag(null);
                setMouseDragOverIndex(null);
              }}
              isMouseDragging={mouseDrag?.kind === "term" && mouseDrag.fromIndex === index}
            >
              <HugeiconsIcon icon={remoteTabs.has(t.id) ? DatabaseIcon : ComputerTerminal02Icon} size={14} strokeWidth={1.75} className="tab-identity-icon shrink-0" />
              <TabLabel text={t.title} />
              {leafIds(t.root).length > 1 && (
                <span className="husk-tab-panes" aria-hidden="true">
                  {" · "}{leafIds(t.root).length}
                </span>
              )}
            </TabChip>
          ),
        )}
        {/* Unpinned file tabs */}
        {openFiles.filter((f) => !f.pinned).map((f) => {
          const originalIndex = openFiles.findIndex((of) => of.path === f.path);
          return (
            <TabChip
              key={`f${f.path}`}
              label={f.name}
              title={f.path}
              active={active.kind === "file" && active.path === f.path}
              onClick={() => onSelectFile(f.path)}
              onClose={() => onCloseFile(f.path)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, kind: "file", id: originalIndex, path: f.path });
              }}
              animate={animationsEnabled}
              pinned={false}
              hue="files"
              indicator={indicators.unsaved.get(f.path)}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", `file:${f.path}`);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setMouseDragOverFileIndex(originalIndex);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const data = e.dataTransfer.getData("text/plain");
                const fromPath = data.startsWith("file:") ? data.slice(5) : null;
                const fromIndex = fromPath ? openFiles.findIndex((of) => of.path === fromPath) : -1;
                if (fromIndex >= 0 && fromIndex !== originalIndex) {
                  onMoveFile(fromIndex, originalIndex);
                }
                setMouseDragOverFileIndex(null);
              }}
              onDragEnd={() => {
                setMouseDragOverFileIndex(null);
              }}
              dragOver={mouseDragOverFileIndex === originalIndex}
              // Mouse-based drag fallback
              onMouseDragStart={() => setMouseDrag({ kind: "file", fromIndex: originalIndex })}
              onMouseDragEnter={() => {
                if (mouseDrag?.kind === "file" && mouseDrag.fromIndex !== originalIndex) {
                  setMouseDragOverFileIndex(originalIndex);
                }
              }}
              onMouseDragEnd={() => {
                if (mouseDrag?.kind === "file" && mouseDrag.fromIndex !== originalIndex && mouseDragOverFileIndex === originalIndex) {
                  onMoveFile(mouseDrag.fromIndex, originalIndex);
                }
                setMouseDrag(null);
                setMouseDragOverFileIndex(null);
              }}
              isMouseDragging={mouseDrag?.kind === "file" && mouseDrag.fromIndex === originalIndex}
            >
              <ExplorerEntryIcon name={f.name} size={14} className="tab-identity-icon" />
              <TabLabel text={f.name} />
            </TabChip>
          );
        })}
        {/* Previews, one tab each, after the files (previewTabs.ts) */}
        {previews.map((preview) => {
          const place = preview.presentation === "side" ? "beside the workspace" : preview.presentation === "window" ? "in its own window" : null;
          return (
            <TabChip
              key={`p${preview.id}`}
              label={[preview.title, preview.quick ? "quick preview" : null, place].filter(Boolean).join(", ")}
              title={previewAddress(preview) ?? undefined}
              active={active.kind === "preview" && active.id === preview.id}
              onClick={() => onSelectPreview?.(preview.id)}
              onClose={() => onClosePreview?.(preview.id)}
              onDoubleClick={() => keepPreview(preview.id)}
              onContextMenu={(event) => {
                event.preventDefault();
                setMenu({ x: event.clientX, y: event.clientY, kind: "preview", id: -1, preview: preview.id });
              }}
              animate={animationsEnabled}
              quick={preview.quick}
            >
              <HugeiconsIcon icon={Globe02Icon} size={14} strokeWidth={1.75} className="tab-identity-icon shrink-0" />
              <TabLabel text={preview.title} />
              {place ? <HugeiconsIcon icon={preview.presentation === "side" ? LayoutTwoColumnIcon : PictureInPictureOnIcon} size={11} strokeWidth={1.75} className="preview-tab-place" aria-hidden="true" /> : null}
            </TabChip>
          );
        })}
        {settingsOpen ? (
          <TabChip
            label="Settings"
            active={active.kind === "settings"}
            onClick={onSelectSettings}
            onClose={onCloseSettings}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu({ x: event.clientX, y: event.clientY, kind: "settings", id: -1 });
            }}
            animate={animationsEnabled}
          >
            <HugeiconsIcon icon={Settings01Icon} size={14} strokeWidth={1.75} className="tab-identity-icon shrink-0" />
            <TabLabel text="Settings" />
          </TabChip>
        ) : null}
        {aiOpen && !aiPinned && (
          <TabChip
            label={BRAND.ask}
            active={active.kind === "ai"}
            onClick={onSelectAi}
            onClose={onCloseAi}
            animate={animationsEnabled}
            pinned={false}
            color={aiColor}
            hue="glyph"
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, kind: "ai", id: -1 });
            }}
          >
            <GlyphMark size={14} className="tab-identity-icon shrink-0" />
            <TabLabel text={BRAND.ask} />
          </TabChip>
        )}
      </div>
    </div>
        {overflow ? (
          <button
            ref={overflowRef}
            type="button"
            className="husk-tab-overflow"
            aria-label={overflowLabel(tabCount, overflow)}
            aria-keyshortcuts={IS_MAC ? "Meta+Shift+A" : "Control+Shift+A"}
            title={`${overflow.hidden ? `${overflow.hidden === 1 ? "1 tab" : `${overflow.hidden} tabs`} out of view · ` : ""}Show all tabs (${IS_MAC ? "⌘⇧A" : "Ctrl+Shift+A"})`}
            data-indicator={overflow.running ? "running" : overflow.unsaved ? "unsaved" : undefined}
            onClick={() => onShowAllTabs?.()}
          >
            {overflow.hidden ? <span className="husk-tab-overflow-count">{overflow.hidden > 99 ? "99+" : overflow.hidden}</span> : null}
            <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
        {!focusMode && <Button
          type="button"
          variant="ghost"
          size="icon"
          /* Keep the action out of the scrolling viewport: sticky placement
             covered tab labels and could be clipped in crowded WebKit strips. */
          className="husk-tab-new shrink-0 p-0"
          aria-label="New terminal tab"
          title="New tab"
          onClick={() => onNewTerm()}
        >
          <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.75} />
        </Button>}
        {!focusMode && (termTabs.length > 0 || paneControls) ? <TrailingActions controls={paneControls} /> : null}
        {/* In Focus, FocusBar's one row replaces the strip. The strip stays
            mounted, hidden, so nothing in it is lost (FocusBar.css). */}
        {focusMode && (
          <FocusBar
            target={focusBarTarget(active, termTabs, openFiles, indicators, previews, remoteTabs)}
            navigatorOpen={focusNavigatorOpen}
            onOpenNavigator={onShowAllTabs}
            onExit={onExitFocus}
            reviewCount={focusReviewCount}
            onReview={onFocusReview}
          />
        )}

        {/* Context menu for rename/color/close */}
        {menu
          ? createPortal(
              <>
                <div
                  className="fixed inset-0 z-50"
                  onClick={() => setMenu(null)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu(null);
                  }}
                />
                <div
                  className={cn(huskContextMenuContentClass, "fixed z-50 min-w-[160px]", menuFile && "file-entry-menu")}
                  ref={menuRef}
                  role="menu"
                  aria-label={menuFile?.name ?? menuTerm?.title ?? menuPreview?.title ?? (menu.kind === "settings" ? "Settings" : menu.kind === "ai" ? "Ask Glyph" : "Workspace tabs")}
                  onKeyDown={menuKeys}
                >
                  {menuFile ? <FileMenuInfo key={menuFile.path} entry={menuFile} /> :
                    <div className="husk-context-menu-label truncate max-w-56">{menuTerm?.title ?? menuPreview?.title ?? (menu.kind === "settings" ? "Settings" : menu.kind === "ai" ? "Ask Glyph" : "Workspace tabs")}</div>}
                  <button type="button" role="menuitem" className={huskContextMenuItemClass}
                    onClick={() => { setMenu(null); onNewTerm(); }}>
                    <HugeiconsIcon icon={PlusSignIcon} size={14} />New terminal
                  </button>
                  {menuTerm && <button type="button" role="menuitem" className={huskContextMenuItemClass}
                    onClick={() => { setMenu(null); void copyMenuText(menuTerm.title, "Tab title"); }}>Copy tab title</button>}
                  {menuFile && <>
                    <button type="button" role="menuitem" className={huskContextMenuItemClass}
                      onClick={() => { setMenu(null); void copyMenuText(menuFile.name, "File name"); }}>Copy file name</button>
                    <button type="button" role="menuitem" className={huskContextMenuItemClass}
                      onClick={() => { setMenu(null); void copyMenuText(menuFile.path, "File path"); }}>Copy file path</button>
                  </>}
                  <div className="husk-context-menu-separator" />
                  {menu.kind === "strip" ? (
                    <>
                      {/* Each tab leads with its strip icon and hue, so the
                          names line up and read as they do in the strip. */}
                      {termTabs.map(tab => <button key={tab.id} type="button" role="menuitem" className={cn(huskContextMenuItemClass, "husk-tab-menu-item")}
                        data-tab-hue={remoteTabs.has(tab.id) ? "connect" : undefined}
                        aria-label={terminalTabLabel(tab, remoteTabs.get(tab.id))}
                        onClick={() => { setMenu(null); onSelectTerm(tab.id); }}>
                        <HugeiconsIcon icon={remoteTabs.has(tab.id) ? DatabaseIcon : ComputerTerminal02Icon} size={14} /><span className="max-w-56 truncate">{tab.title}</span>
                      </button>)}
                      {openFiles.map(file => <button key={file.path} type="button" role="menuitem" title={file.path} className={cn(huskContextMenuItemClass, "husk-tab-menu-item")}
                        data-tab-hue="files"
                        onClick={() => { setMenu(null); onSelectFile(file.path); }}>
                        <ExplorerEntryIcon name={file.name} size={14} /><span className="max-w-56 truncate">{file.name}</span>
                      </button>)}
                      {previews.map((preview) => <button key={preview.id} type="button" role="menuitem" title={previewAddress(preview) ?? undefined} className={huskContextMenuItemClass}
                        onClick={() => { setMenu(null); onSelectPreview?.(preview.id); }}>
                        <HugeiconsIcon icon={Globe02Icon} size={14} /><span className="max-w-56 truncate">{preview.title}</span>
                      </button>)}
                      {settingsOpen && <button type="button" role="menuitem" className={huskContextMenuItemClass}
                        onClick={() => { setMenu(null); onSelectSettings(); }}><HugeiconsIcon icon={Settings01Icon} size={14} />Settings</button>}
                      {aiOpen && <button type="button" role="menuitem" className={cn(huskContextMenuItemClass, "husk-tab-menu-item")}
                        data-tab-hue="glyph"
                        onClick={() => { setMenu(null); onSelectAi(); }}><GlyphMark size={14} className="shrink-0" />{BRAND.ask}</button>}
                    </>
                  ) : menu.kind === "preview" && menuPreview ? (
                    <PreviewMenuItems preview={menuPreview} close={() => setMenu(null)} onClosePreview={onClosePreview} />
                  ) : menu.kind === "settings" ? (
                    <button type="button" role="menuitem" className={huskContextMenuItemClass}
                      onClick={() => { setMenu(null); onCloseSettings(); }}>Close Settings</button>
                  ) : menu.kind === "term" ? (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className={huskContextMenuItemClass}
                        onClick={() => {
                          const tab = termTabs.find((t) => t.id === menu.id);
                          if (tab?.pinned) {
                            onUnpinTerm(menu.id);
                          } else {
                            onPinTerm(menu.id);
                          }
                          setMenu(null);
                        }}
                      >
                        <HugeiconsIcon icon={PinIcon} size={14} strokeWidth={1.75} />
                        <span className="flex-1 text-left">
                          {termTabs.find((t) => t.id === menu.id)?.pinned ? "Unpin" : "Pin"}
                        </span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className={huskContextMenuItemClass}
                        onClick={() => beginRename(menu.id, termTabs.find((t) => t.id === menu.id)?.title ?? "")}
                      >
                        <HugeiconsIcon icon={PencilEdit02Icon} size={14} strokeWidth={1.75} />
                        <span className="flex-1 text-left">Rename</span>
                      </button>
                      <TabColorPicker
                        value={termTabs.find((tab) => tab.id === menu.id)?.color}
                        onChange={(color) => {
                          onSetTabColor(menu.id, color);
                          setMenu(null);
                        }}
                      />
                    </>
                  ) : menu.kind === "file" ? (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className={huskContextMenuItemClass}
                        onClick={() => {
                          const file = openFiles.find((f) => f.path === menu.path);
                          if (file?.pinned) {
                            onUnpinFile(menu.path!);
                          } else {
                            onPinFile(menu.path!);
                          }
                          setMenu(null);
                        }}
                      >
                        <HugeiconsIcon icon={PinIcon} size={14} strokeWidth={1.75} />
                        <span className="flex-1 text-left">
                          {openFiles.find((f) => f.path === menu.path)?.pinned ? "Unpin" : "Pin"}
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className={huskContextMenuItemClass}
                        onClick={() => {
                          if (aiPinned) {
                            onUnpinAi();
                          } else {
                            onPinAi();
                          }
                          setMenu(null);
                        }}
                      >
                        <HugeiconsIcon icon={PinIcon} size={14} strokeWidth={1.75} />
                        <span className="flex-1 text-left">{aiPinned ? "Unpin" : "Pin"}</span>
                      </button>
                      <TabColorPicker
                        value={aiColor}
                        onChange={(color) => {
                          onSetAiTabColor?.(color);
                          setMenu(null);
                        }}
                      />
                    </>
                  )}
                  {menu.kind === "ai" && !aiPinned && <button type="button" role="menuitem" className={huskContextMenuItemClass}
                    onClick={() => { setMenu(null); onCloseAi(); }}>Close Ask Glyph</button>}
                  {canClose && (menu.kind === "file" || menu.kind === "term") ? (
                    <button
                      type="button"
                      role="menuitem"
                      className={cn(
                        huskContextMenuItemClass,
                        (menu.kind === "term" && termTabs.find((t) => t.id === menu.id)?.pinned) ||
                        (menu.kind === "file" && openFiles.find((f) => f.path === menu.path)?.pinned)
                          ? "text-muted-foreground cursor-not-allowed"
                          : huskContextMenuDangerClass
                      )}
                      onClick={() => {
                        if (menu.kind === "term") {
                          const tab = termTabs.find((t) => t.id === menu.id);
                          if (!tab?.pinned) onCloseTerm(menu.id);
                        } else if (menu.kind === "file") {
                          const file = openFiles.find((f) => f.path === menu.path);
                          if (!file?.pinned) afterMenuAction(onCloseFile(menu.path!));
                        }
                        setMenu(null);
                      }}
                      disabled={
                        (menu.kind === "term" && termTabs.find((t) => t.id === menu.id)?.pinned) ||
                        (menu.kind === "file" && openFiles.find((f) => f.path === menu.path)?.pinned)
                      }
                    >
                      <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.75} />
                      <span className="flex-1 text-left">Close</span>
                    </button>
                  ) : null}
                  {(menu.kind === "term" && onCloseTerms) || (menu.kind === "file" && onCloseFiles) ? (() => {
                    // Within the tab's own kind; pinned tabs stay (bulkClose.ts).
                    const terminal = menu.kind === "term";
                    // Strip order: "to the right" is what the person sees to the right.
                    const files = stripFiles(openFiles);
                    const index = terminal ? termTabs.findIndex((t) => t.id === menu.id) : files.findIndex((f) => f.path === menu.path);
                    const tabs: readonly { pinned?: boolean }[] = terminal ? termTabs : files;
                    const noun = terminal ? "terminals" : "files";
                    const run = (mode: BulkCloseMode) => {
                      setMenu(null);
                      afterMenuAction(terminal ? onCloseTerms!(menu.id, mode) : onCloseFiles!(menu.path!, mode));
                    };
                    return (["others", "right"] as const).map((mode) => {
                      const none = bulkCloseTargets(tabs, index, mode).length === 0;
                      return <button key={mode} type="button" role="menuitem" disabled={none}
                        className={cn(huskContextMenuItemClass, none && "text-muted-foreground cursor-not-allowed")}
                        onClick={() => run(mode)}>
                        <span className="flex-1 text-left">{mode === "others" ? `Close other ${noun}` : `Close ${noun} to the right`}</span>
                      </button>;
                    });
                  })() : null}
                  {openCommandCenter || recallLeaf !== null ? (
                    <>
                      <div className="husk-context-menu-separator" />
                      {openCommandCenter && <button type="button" role="menuitem" className={huskContextMenuItemClass} aria-keyshortcuts={commandCenterShortcut().aria}
                        onClick={() => { setMenu(null); openCommandCenter(); }}>
                        <span className="flex-1 text-left">Command Center…</span><HuskContextMenuShortcut>{commandCenterShortcut().label}</HuskContextMenuShortcut>
                      </button>}
                      {recallLeaf !== null && <button type="button" role="menuitem" className={huskContextMenuItemClass} aria-keyshortcuts={historyShortcut().aria}
                        onClick={() => { setMenu(null); onOpenTermHistory?.(recallLeaf); }}>
                        <span className="flex-1 text-left">Search command history…</span><HuskContextMenuShortcut>{historyShortcut().label}</HuskContextMenuShortcut>
                      </button>}
                    </>
                  ) : null}
                </div>
              </>,
              document.body,
            )
          : null}
    </div>
  );
}

export type PaneControls = {
  panes: number;
  outlineOpen: boolean;
  onSplit: () => void;
  onSwitchPane: () => void;
  onToggleFocus: () => void;
  onToggleOutline: () => void;
};

/* The layout actions follow the active terminal, and Split's label changes
   when it splits. While any terminal is open the bar keeps room for the wider
   label of the pair, so selecting a file, Settings or Ask Glyph, or splitting
   a terminal, never changes the width the tabs share. */
function TrailingActions({ controls }: { controls: PaneControls | null }) {
  const pair = (a: string, b: string) => (
    <span className="husk-tab-action husk-tab-action-pair"><span>{a}</span><span>{b}</span></span>
  );
  return (
    <div className="husk-tab-trailing">
      <div className="husk-tab-actions-reserve" aria-hidden="true">
        {pair(PANE_ACTION_LABELS.split, PANE_ACTION_LABELS.switchPane)}
        <span className="husk-tab-action">{PANE_ACTION_LABELS.focus}</span>
        <span className="husk-tab-action husk-tab-action-icon" />
      </div>
      {controls && <PaneActions controls={controls} />}
    </div>
  );
}

/* What the Focus Capsule names: the active tab, a terminal's pane count, and
   the state dot the tab's chip would show. */
function focusBarTarget(active: ActiveTab, termTabs: TermTab[], openFiles: OpenFile[], indicators: TabIndicators, previews: readonly Preview[] = NO_PREVIEWS, remoteTabs: ReadonlyMap<number, readonly string[]> = NO_REMOTE_TABS): FocusBarTarget {
  switch (active.kind) {
    case "term": {
      const tab = termTabs.find((t) => t.id === active.id);
      return {
        kind: "term",
        title: tab?.title ?? "Terminal",
        panes: tab ? leafIds(tab.root).length : 1,
        remoteHosts: remoteTabs.get(active.id),
        indicator: indicators.running.has(active.id) ? "running" : undefined,
      };
    }
    case "file": {
      const file = openFiles.find((f) => f.path === active.path);
      return { kind: "file", title: file?.name ?? active.path, fileName: file?.name, indicator: indicators.unsaved.get(active.path) };
    }
    case "ai": return { kind: "ai", title: BRAND.ask };
    case "settings": return { kind: "settings", title: "Settings" };
    case "preview": return { kind: "other", title: previews.find((preview) => preview.id === active.id)?.title ?? "Preview" };
    default: return { kind: "other", title: active.kind === "issues" ? "Issues" : "Git graph" };
  }
}

/* CORE tab-row actions for the active terminal: Split becomes Switch pane once
   the tab is split, Focus enters Focus Mode (the bar then shows Exit Focus),
   and the outline shows the Session outline beside the terminal (src/outline). */
function PaneActions({ controls }: { controls: PaneControls }) {
  const split = controls.panes > 1;
  return (
    <div className="husk-tab-actions" role="group" aria-label="Terminal layout">
      <button
        type="button"
        className="husk-tab-action"
        aria-label={split ? PANE_ACTION_LABELS.switchPane : PANE_ACTION_LABELS.split}
        onClick={split ? controls.onSwitchPane : controls.onSplit}
        title={split ? "Move focus to the next pane" : "Split terminal (⌘D)"}
      >
        <HugeiconsIcon className="husk-tab-compact-icon" icon={split ? ArrowDataTransferHorizontalIcon : LayoutTwoColumnIcon} size={16} strokeWidth={1.75} aria-hidden="true" />
        <span className="husk-tab-action-label">{split ? PANE_ACTION_LABELS.switchPane : PANE_ACTION_LABELS.split}</span>
      </button>
      <button
        type="button"
        className="husk-tab-action"
        aria-label={PANE_ACTION_LABELS.focus}
        onClick={controls.onToggleFocus}
        title={`Focus Mode: hide everything but the terminals (${focusShortcutLabel()})`}
        aria-keyshortcuts={focusShortcutAria()}
      >
        <HugeiconsIcon className="husk-tab-compact-icon" icon={FullScreenIcon} size={16} strokeWidth={1.75} aria-hidden="true" />
        <span className="husk-tab-action-label">{PANE_ACTION_LABELS.focus}</span>
      </button>
      <button
        type="button"
        className="husk-tab-action husk-tab-action-icon"
        aria-label="Session outline"
        aria-pressed={controls.outlineOpen}
        onClick={controls.onToggleOutline}
        title="Session outline"
      >
        <HugeiconsIcon icon={TimelineListIcon} size={16} strokeWidth={1.75} />
      </button>
    </div>
  );
}

const NO_PREVIEWS: readonly Preview[] = [];
const NO_REMOTE_TABS: ReadonlyMap<number, readonly string[]> = new Map();

/** A preview tab's address, for hover text and Copy address. */
function previewAddress(preview: Preview): string | null {
  if (preview.source.kind === "web") return withoutCredentials(preview.source.url);
  if (preview.source.kind === "local") return preview.source.path;
  return null;
}

/* A preview tab's menu: keep a quick preview, show it beside the workspace or
   in its own window, copy its address, open a web address in the system
   browser (http and https only), or close it. */
function PreviewMenuItems({ preview, close, onClosePreview }: { preview: Preview; close: () => void; onClosePreview?: (id: string) => void }) {
  const address = previewAddress(preview);
  const external = preview.source.kind === "web" ? externalTarget(preview.source.url) : null;
  const item = huskContextMenuItemClass;
  return (
    <>
      {preview.quick && <button type="button" role="menuitem" className={item}
        onClick={() => { close(); keepPreview(preview.id); }}>Keep open</button>}
      <button type="button" role="menuitem" className={item}
        onClick={() => { close(); setPresentation(preview.id, preview.presentation === "side" ? "tab" : "side"); }}>
        <HugeiconsIcon icon={LayoutTwoColumnIcon} size={14} strokeWidth={1.75} />
        <span className="flex-1 text-left">{preview.presentation === "side" ? "Back to its tab" : "Show beside the workspace"}</span>
      </button>
      {address && <button type="button" role="menuitem" className={item}
        onClick={() => { close(); setPresentation(preview.id, preview.presentation === "window" ? "tab" : "window"); }}>
        <HugeiconsIcon icon={PictureInPictureOnIcon} size={14} strokeWidth={1.75} />
        <span className="flex-1 text-left">{preview.presentation === "window" ? "Return to its tab" : "Open in its own window"}</span>
      </button>}
      {address && <button type="button" role="menuitem" className={item}
        onClick={() => { close(); void copyMenuText(address, "Address"); }}>Copy address</button>}
      {external && <button type="button" role="menuitem" className={item}
        onClick={() => { close(); void openUrl(external).catch(() => undefined); }}>Open in system browser</button>}
      <div className="husk-context-menu-separator" />
      <button type="button" role="menuitem" className={cn(item, huskContextMenuDangerClass)}
        onClick={() => { close(); onClosePreview?.(preview.id); }}>
        <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.75} />
        <span className="flex-1 text-left">Close preview</span>
      </button>
    </>
  );
}
