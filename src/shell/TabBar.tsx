import { useEffect, useRef, useState } from "react";
import type * as React from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Cancel01Icon,
  ComputerTerminal02Icon,
  PencilEdit02Icon,
  PinIcon,
  PlusSignIcon,
  Settings01Icon,
  TimelineListIcon,
} from "@hugeicons/core-free-icons";
import { leafIds } from "../terminal/paneUtils";
import { fileIconUrl } from "../explorer/iconResolver";
import { FileMenuInfo } from "../explorer/FileMenuInfo";
import type { OpenFile } from "../editor/EditorArea";
import type { TermTab } from "../useTerminalTabs";
import type { ActiveTab } from "./types";
import {
  huskContextMenuContentClass,
  huskContextMenuDangerClass,
  huskContextMenuItemClass,
} from "../components/HuskContextMenu";
import "./TabBar.css";
import { BRAND } from "../brand/brand";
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

function revealTabInStrip(tab: HTMLElement, strip: HTMLElement): void {
  const tabRect = tab.getBoundingClientRect();
  const stripRect = strip.getBoundingClientRect();
  // Scroll this viewport only, never the window or workspace.
  if (tabRect.left < stripRect.left) strip.scrollLeft -= stripRect.left - tabRect.left + 8;
  else if (tabRect.right > stripRect.right) strip.scrollLeft += tabRect.right - stripRect.right + 8;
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
const PANE_ACTION_LABELS = { split: "Split", switchPane: "Switch pane", focus: "Focus", restore: "Restore" } as const;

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
  children: React.ReactNode;
};

function TabChip({ label, title, active, onClick, onClose, onContextMenu, onDoubleClick, animate, color, pinned, draggable, onDragStart, onDragOver, onDrop, onDragEnd, dragOver, onMouseDragStart, onMouseDragEnter, onMouseDragEnd, isMouseDragging, children }: TabChipProps) {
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
        aria-label={label}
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
        }
      }}
      >
        {pinned && <HugeiconsIcon icon={PinIcon} size={9} className="shrink-0 opacity-60" />}
        {children}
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
      {(active || tabColor) && (
        <span
          aria-hidden="true"
          className={cn(
            "husk-tab-color-spine pointer-events-none absolute bottom-0 rounded-full transition-[height,opacity] duration-150",
            active ? "h-[2px] opacity-100" : "h-px opacity-45",
          )}
          style={{ backgroundColor: tabColor ?? "var(--chrome-accent, var(--accent))" }}
        />
      )}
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
}: {
  termTabs: TermTab[];
  openFiles: OpenFile[];
  active: ActiveTab;
  onSelectTerm: (id: number) => void;
  onSelectFile: (path: string) => void;
  onCloseTerm: (id: number) => void;
  onCloseFile: (path: string) => void;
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
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; kind: "term" | "file" | "ai" | "settings" | "strip"; id: number; path?: string } | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const menuRef = useMenuPosition(menu);
  const menuFile = menu?.kind === "file" ? openFiles.find(f => f.path === menu.path) : undefined;
  const menuTerm = menu?.kind === "term" ? termTabs.find(t => t.id === menu.id) : undefined;
  useEffect(() => {
    if (!menu) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [menu]);
  const [editValue, setEditValue] = useState("");
  const canClose = termTabs.length + openFiles.length > 1;
  const tabBarRef = useRef<HTMLDivElement>(null);

  /* Closing tabs with the pointer keeps the others at their width until the
     pointer leaves the bar, so compressed tabs do not widen under it and the
     next tab's close button arrives where the last one was. */
  const [heldWidth, setHeldWidth] = useState<number | null>(null);
  const tabCount = termTabs.length + openFiles.length + (settingsOpen ? 1 : 0) + (aiOpen ? 1 : 0);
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

  // Mouse-based drag state (more reliable than HTML5 DnD in Tauri/WebKit)
  const [mouseDrag, setMouseDrag] = useState<{ kind: "term" | "file"; fromIndex: number } | null>(null);
  const [mouseDragOverIndex, setMouseDragOverIndex] = useState<number | null>(null);
  const [mouseDragOverFileIndex, setMouseDragOverFileIndex] = useState<number | null>(null);

  // Prevent default drag behavior on the tab bar container
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  // Reveal the active tab when selection or the available strip width changes.
  useEffect(() => {
    const bar = tabBarRef.current;
    const strip = scrollRef.current;
    if (!bar || !strip) return;
    const tabs = Array.from(bar.querySelectorAll<HTMLElement>('[role="tab"]'));
    const focusedTab = tabs.find((tab) => tab.dataset.activeTab === "true") ?? tabs[0];
    // Auxiliary views may not own a tab. Keep the strip keyboard-reachable even
    // then, without changing the selected workspace or mounting any sessions.
    for (const tab of tabs) tab.tabIndex = tab === focusedTab ? 0 : -1;
    const revealActiveTab = () => {
      const activeTab = bar.querySelector<HTMLElement>('[data-active-tab="true"]');
      if (!activeTab) return;
      revealTabInStrip(activeTab, strip);
    };
    revealActiveTab();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(revealActiveTab);
    observer?.observe(strip);
    return () => observer?.disconnect();
  }, [active, termTabs, openFiles, settingsOpen, aiOpen, aiPinned]);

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
    <div className="husk-tab-bar flex min-w-0 items-center" onPointerLeave={() => setHeldWidth(null)} onContextMenu={(event) => {
      if (event.defaultPrevented || (event.target as HTMLElement).closest('input, [role="menu"]')) return;
      event.preventDefault();
      setMenu({ x: event.clientX, y: event.clientY, kind: "strip", id: -1 });
    }}>
    <div
      ref={scrollRef}
      className="husk-tab-strip relative min-w-0 shrink overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, kind: "ai", id: -1 });
            }}
          >
            <GlyphMark size={13} className="tab-identity-icon shrink-0" />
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
              <img src={fileIconUrl(f.name)} className="size-3.5 shrink-0" alt="" />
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
              <HugeiconsIcon icon={ComputerTerminal02Icon} size={12} strokeWidth={2} className="shrink-0" />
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
              label={leafIds(t.root).length > 1 ? `${t.title}, ${leafIds(t.root).length} panes` : t.title}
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
              <HugeiconsIcon icon={ComputerTerminal02Icon} size={13} strokeWidth={1.75} className="tab-identity-icon shrink-0" />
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
              <img src={fileIconUrl(f.name)} className="size-3.5 shrink-0" alt="" />
              <TabLabel text={f.name} />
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
            <HugeiconsIcon icon={Settings01Icon} size={13} strokeWidth={1.75} className="shrink-0" />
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
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, kind: "ai", id: -1 });
            }}
          >
            <GlyphMark size={13} className="tab-identity-icon shrink-0" />
            <TabLabel text={BRAND.ask} />
          </TabChip>
        )}
      </div>
    </div>
        <Button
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
        </Button>
        {termTabs.length > 0 || paneControls ? <TrailingActions controls={paneControls} /> : null}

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
                >
                  {menuFile ? <FileMenuInfo key={menuFile.path} entry={menuFile} /> :
                    <div className="husk-context-menu-label truncate max-w-56">{menuTerm?.title ?? (menu.kind === "settings" ? "Settings" : menu.kind === "ai" ? "Ask Glyph" : "Workspace tabs")}</div>}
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
                      {termTabs.map(tab => <button key={tab.id} type="button" role="menuitem" className={huskContextMenuItemClass}
                        onClick={() => { setMenu(null); onSelectTerm(tab.id); }}>
                        <HugeiconsIcon icon={ComputerTerminal02Icon} size={14} /><span className="max-w-56 truncate">{tab.title}</span>
                      </button>)}
                      {openFiles.map(file => <button key={file.path} type="button" role="menuitem" title={file.path} className={huskContextMenuItemClass}
                        onClick={() => { setMenu(null); onSelectFile(file.path); }}><span className="max-w-56 truncate">{file.name}</span></button>)}
                      {settingsOpen && <button type="button" role="menuitem" className={huskContextMenuItemClass}
                        onClick={() => { setMenu(null); onSelectSettings(); }}>Settings</button>}
                      {aiOpen && <button type="button" role="menuitem" className={huskContextMenuItemClass}
                        onClick={() => { setMenu(null); onSelectAi(); }}>Ask Glyph</button>}
                    </>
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
                          if (!file?.pinned) onCloseFile(menu.path!);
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
  focusMode: boolean;
  outlineOpen: boolean;
  onSplit: () => void;
  onSwitchPane: () => void;
  onToggleFocus: () => void;
  onToggleOutline: () => void;
};

/* The layout actions follow the active terminal, and their labels change when
   it splits or focuses. While any terminal is open the bar keeps room for the
   wider label of each pair, so selecting a file, Settings or Ask Glyph, or
   splitting a terminal, never changes the width the tabs share. */
function TrailingActions({ controls }: { controls: PaneControls | null }) {
  const pair = (a: string, b: string) => (
    <span className="husk-tab-action husk-tab-action-pair"><span>{a}</span><span>{b}</span></span>
  );
  return (
    <div className="husk-tab-trailing">
      <div className="husk-tab-actions-reserve" aria-hidden="true">
        {pair(PANE_ACTION_LABELS.split, PANE_ACTION_LABELS.switchPane)}
        {pair(PANE_ACTION_LABELS.focus, PANE_ACTION_LABELS.restore)}
        <span className="husk-tab-action husk-tab-action-icon" />
      </div>
      {controls && <PaneActions controls={controls} />}
    </div>
  );
}

/* CORE tab-row actions for the active terminal: Split becomes Switch pane once
   the tab is split, Focus solos the work (Restore undoes it), and the outline
   opens the session Timeline. Each drives the real pane and sidebar state. */
function PaneActions({ controls }: { controls: PaneControls }) {
  const split = controls.panes > 1;
  return (
    <div className="husk-tab-actions" role="group" aria-label="Terminal layout">
      <button
        type="button"
        className="husk-tab-action"
        onClick={split ? controls.onSwitchPane : controls.onSplit}
        title={split ? "Move focus to the next pane" : "Split terminal (⌘D)"}
      >
        {split ? PANE_ACTION_LABELS.switchPane : PANE_ACTION_LABELS.split}
      </button>
      <button
        type="button"
        className="husk-tab-action"
        aria-pressed={controls.focusMode}
        onClick={controls.onToggleFocus}
        title={controls.focusMode ? "Restore the sidebar and panes" : "Focus the current pane"}
      >
        {controls.focusMode ? PANE_ACTION_LABELS.restore : PANE_ACTION_LABELS.focus}
      </button>
      <button
        type="button"
        className="husk-tab-action husk-tab-action-icon"
        aria-label="Session outline"
        aria-pressed={controls.outlineOpen}
        onClick={controls.onToggleOutline}
        title="Session outline"
      >
        <HugeiconsIcon icon={TimelineListIcon} size={17} strokeWidth={1.65} />
      </button>
    </div>
  );
}
