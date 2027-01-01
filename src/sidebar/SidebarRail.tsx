import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  FolderTreeIcon, FolderGitTwoIcon, DatabaseIcon, WorkflowCircle01Icon,
  PuzzleIcon, NotebookIcon, TimelineListIcon, MoreHorizontalIcon, Settings01Icon, Home01Icon,
} from "@hugeicons/core-free-icons";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuRadioGroup, DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { IS_MAC } from "@/lib/platform";
import "./SidebarRail.css";

export type SidebarViewId =
  | "explorer" | "source-control" | "remotes" | "workflows" | "vault"
  | "timeline" | "tools-hub" | "kubernetes" | "docker" | "tailscale"
  | "sftp" | "bookmarks";

/** Sub-panels keep their owning rail destination selected. IDs stay stable. */
export function sidebarRailParent(view: SidebarViewId): SidebarViewId {
  if (["kubernetes", "docker", "tailscale"].includes(view)) return "tools-hub";
  if (view === "sftp") return "remotes";
  if (view === "bookmarks") return "explorer";
  return view;
}

/** A destination's identity hue (glyph.css, semantic colour): its icon takes
 *  it, quietly at rest and in full on hover or while open. Tools, Timeline,
 *  Settings and More are utilities and stay slate. */
type RailHue = "glyph" | "files" | "scm" | "connect" | "flow" | "notes";

/** Three groups, each set off by a quiet rule: the code in this workspace,
 *  the machines and tools it reaches, and the work around it. */
const SLOTS: readonly { id: SidebarViewId; label: string; icon: typeof FolderTreeIcon; group: string; hue?: RailHue }[] = [
  { id: "explorer", label: "Files", icon: FolderTreeIcon, group: "code", hue: "files" },
  { id: "source-control", label: "Source control", icon: FolderGitTwoIcon, group: "code", hue: "scm" },
  { id: "remotes", label: "Remotes", icon: DatabaseIcon, group: "infrastructure", hue: "connect" },
  { id: "tools-hub", label: "Tools", icon: PuzzleIcon, group: "infrastructure" },
  { id: "workflows", label: "Workflows", icon: WorkflowCircle01Icon, group: "work", hue: "flow" },
  { id: "vault", label: "Notes", icon: NotebookIcon, group: "work", hue: "notes" },
  { id: "timeline", label: "Timeline", icon: TimelineListIcon, group: "work" },
];

/* Geometry, shared with SidebarRail.css (railGeometry.ts has the card's
   footprint): 40px targets 4px apart inside the card's hairline and 3px of
   padding, 8px in all; a group rule adds 9px (1px line, 2px margins and one
   more gap). */
const TARGET = 40;
const GAP = 4;
const PADDING = 8;
const RULE = 9;
const ICON = 20;
const STROKE = 1.6;
/** ⌘B / Ctrl+B shows or hides the sidebar on its current destination. */
const SIDEBAR_SHORTCUT = IS_MAC ? "⌘B" : "Ctrl+B";
const SIDEBAR_KEYS = IS_MAC ? "Meta+B" : "Control+B";

const startsGroup = (index: number) => index > 0 && SLOTS[index].group !== SLOTS[index - 1].group;
function railHeight(count: number, more: boolean, reserved: number, homeRule: boolean): number {
  const targets = count + (more ? 1 : 0) + reserved;
  let rules = homeRule && count > 0 ? 1 : 0;
  for (let index = 1; index < count; index++) if (startsGroup(index)) rules++;
  return PADDING + targets * TARGET + Math.max(0, targets - 1) * GAP + rules * RULE;
}

/** How many destinations fit; the rest fold into a full-size More button.
 *  `reserved` slots (Home at the top, Settings at the foot) are never folded
 *  into More, and `homeRule` counts the rule under Home. */
export function visibleRailSlots(height: number, reserved = 0, homeRule = false): number {
  if (railHeight(SLOTS.length, false, reserved, homeRule) <= height) return SLOTS.length;
  for (let count = SLOTS.length - 1; count > 0; count--) {
    if (railHeight(count, true, reserved, homeRule) <= height) return count;
  }
  return 0;
}

const buttonClass = (selected: boolean) => cn(
  "sidebar-rail-button relative inline-flex shrink-0 cursor-pointer items-center justify-center outline-none",
  selected && "is-active",
);

/** The rail's tooltip: the destination's name, what it holds when the app
 *  knows (changed files), and the shortcut only where one exists. */
function RailTip({ label, meta, shortcut, children }: { label: string; meta?: string; shortcut?: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={10} collisionPadding={8} className="sidebar-rail-tip">
        <span className="sidebar-rail-tip-label">{label}</span>
        {meta ? <span className="sidebar-rail-tip-meta">{meta}</span> : null}
        {shortcut ? <kbd>{shortcut}</kbd> : null}
      </TooltipContent>
    </Tooltip>
  );
}

export function SidebarRail({ view, onSelectView, panelOpen = true, onOpenSettings, settingsActive = false, onOpenHome, homeActive = false }: {
  view: SidebarViewId;
  onSelectView: (v: SidebarViewId) => void;
  panelOpen?: boolean;
  /** CORE keeps Settings at the foot of the rail. */
  onOpenSettings?: () => void;
  settingsActive?: boolean;
  /** CORE starts the rail with Home. */
  onOpenHome?: () => void;
  homeActive?: boolean;
}) {
  const reserved = (onOpenSettings ? 1 : 0) + (onOpenHome ? 1 : 0);
  const homeRule = !!onOpenHome;
  const railRef = useRef<HTMLElement>(null);
  const measuredCount = useRef<number>(SLOTS.length);
  const displacedFocus = useRef<HTMLElement | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(SLOTS.length);
  const parent = sidebarRailParent(view);
  const visible = SLOTS.slice(0, visibleCount);
  const hidden = SLOTS.slice(visibleCount);
  const hiddenActive = hidden.find((slot) => slot.id === parent);

  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const measure = (height: number) => {
      if (height <= 0) return;
      const count = visibleRailSlots(height, reserved, homeRule);
      if (count === measuredCount.current) return;
      measuredCount.current = count;
      displacedFocus.current = rail.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
      setVisibleCount(count);
    };
    measure(rail.getBoundingClientRect().height);
    const observer = new ResizeObserver(() => measure(rail.getBoundingClientRect().height));
    observer.observe(rail);
    return () => observer.disconnect();
  }, [reserved, homeRule]);

  useLayoutEffect(() => {
    const previous = displacedFocus.current;
    displacedFocus.current = null;
    const rail = railRef.current;
    if (!previous || !rail || rail.contains(previous) || document.activeElement !== document.body) return;
    // Resizing a short window can move the focused destination into More.
    // Keep keyboard navigation reachable instead of dropping focus into body.
    const buttons = rail.querySelectorAll<HTMLButtonElement>("[data-rail-button]");
    (rail.querySelector<HTMLButtonElement>(".is-active") ?? buttons[buttons.length - 1])?.focus();
  }, [visibleCount]);

  const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const buttons = [...(railRef.current?.querySelectorAll<HTMLButtonElement>("[data-rail-button]") ?? [])];
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return; // Leave portalled overflow-menu keys to Radix.
    event.preventDefault();
    event.stopPropagation();
    const index = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
      : (current + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[index]?.focus();
  };

  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={200}>
      <nav ref={railRef} aria-label="Sidebar sections" onKeyDownCapture={moveFocus}
        className="sidebar-rail">
        {onOpenHome && (
          <>
            <RailTip label="Home">
              <button type="button" data-rail-button aria-label="Home" aria-pressed={homeActive}
                onClick={onOpenHome}
                data-hue="glyph"
                className={cn(buttonClass(homeActive), "sidebar-rail-home")}>
                <HugeiconsIcon icon={Home01Icon} size={ICON} strokeWidth={STROKE} />
              </button>
            </RailTip>
            {visible.length ? <span className="sidebar-rail-rule" aria-hidden="true" /> : null}
          </>
        )}
        {visible.map((slot, index) => {
          const selected = panelOpen && slot.id === parent;
          const remembered = slot.id === parent;
          return (
            <Fragment key={slot.id}>
              {startsGroup(index) ? <span className="sidebar-rail-rule" aria-hidden="true" /> : null}
              <RailTip label={slot.label} shortcut={remembered ? SIDEBAR_SHORTCUT : undefined}>
                <button type="button" data-rail-button aria-label={slot.label}
                  aria-pressed={selected}
                  aria-expanded={selected}
                  aria-keyshortcuts={remembered ? SIDEBAR_KEYS : undefined}
                  onClick={() => onSelectView(slot.id)}
                  data-hue={slot.hue}
                  className={buttonClass(selected)}>
                  <HugeiconsIcon icon={slot.icon} size={ICON} strokeWidth={STROKE} />
                </button>
              </RailTip>
            </Fragment>
          );
        })}
        {hidden.length > 0 && (
          <DropdownMenu>
            <RailTip label={panelOpen && hiddenActive ? `More sections · ${hiddenActive.label}` : "More sections"}>
              <DropdownMenuTrigger asChild>
                <button type="button" data-rail-button
                  aria-label={panelOpen && hiddenActive ? "More sections (" + hiddenActive.label + " active)" : "More sections"}
                  className={buttonClass(panelOpen && !!hiddenActive)}>
                  <HugeiconsIcon icon={MoreHorizontalIcon} size={ICON} strokeWidth={STROKE} />
                </button>
              </DropdownMenuTrigger>
            </RailTip>
            <DropdownMenuContent side="right" align="start" sideOffset={10}>
              <DropdownMenuRadioGroup value={parent} onValueChange={(id) => onSelectView(id as SidebarViewId)}>
                {hidden.map((slot) => (
                  <DropdownMenuRadioItem key={slot.id} value={slot.id}>
                    <HugeiconsIcon icon={slot.icon} size={16} strokeWidth={STROKE} className="sidebar-rail-menu-icon" data-hue={slot.hue} />{slot.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {onOpenSettings && (
          <RailTip label="Settings">
            <button type="button" data-rail-button aria-label="Settings" aria-pressed={settingsActive}
              onClick={onOpenSettings}
              className={cn(buttonClass(settingsActive), "sidebar-rail-settings")}>
              <HugeiconsIcon icon={Settings01Icon} size={ICON} strokeWidth={STROKE} />
            </button>
          </RailTip>
        )}
      </nav>
    </TooltipProvider>
  );
}
