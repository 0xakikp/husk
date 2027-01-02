import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  FolderTreeIcon, FolderGitTwoIcon, DatabaseIcon, WorkflowCircle01Icon,
  PuzzleIcon, NotebookIcon, TimelineListIcon, MoreHorizontalIcon, Settings01Icon, Home01Icon,
  ArrowLeftDoubleIcon, ArrowRightDoubleIcon, Search01Icon,
} from "@hugeicons/core-free-icons";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut,
} from "@/components/ui/dropdown-menu";
import { IS_MAC } from "@/lib/platform";
import { commandCenterShortcut, useOpenCommandCenter } from "../shell/menuShortcuts";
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

/* With a 1px rim and 6px inset on either end, the content height is
   14px plus the buttons, gaps and group rules in SidebarRail.css. */
const TARGET = 38;
const GAP = 4;
const PADDING = 14;
const RULE = 9;
const TOGGLE = 24;
const ICON = 20;
const TOGGLE_ICON = 16;
const STROKE = 1.6;
/** ⌘B / Ctrl+B shows or hides the sidebar on its current destination. */
const SIDEBAR_SHORTCUT = IS_MAC ? "⌘B" : "Ctrl+B";
const SIDEBAR_KEYS = IS_MAC ? "Meta+B" : "Control+B";

const startsGroup = (index: number) => index > 0 && SLOTS[index].group !== SLOTS[index - 1].group;
function railHeight(count: number, more: boolean, reserved: number, homeRule: boolean, toggle: boolean): number {
  const targets = count + (more ? 1 : 0) + reserved;
  let rules = homeRule && count > 0 ? 1 : 0;
  for (let index = 1; index < count; index++) if (startsGroup(index)) rules++;
  return PADDING + targets * TARGET + Math.max(0, targets - 1) * GAP + rules * RULE + (toggle ? TOGGLE + GAP : 0);
}

/** How many destinations fit; the rest fold into a full-size More button.
 *  `reserved` slots (Home at the top, Settings at the foot) are never folded
 *  into More, `homeRule` counts the rule under Home and `toggle` the labels
 *  toggle above Settings. */
export function visibleRailSlots(height: number, reserved = 0, homeRule = false, toggle = false): number {
  if (railHeight(SLOTS.length, false, reserved, homeRule, toggle) <= height) return SLOTS.length;
  for (let count = SLOTS.length - 1; count > 0; count--) {
    if (railHeight(count, true, reserved, homeRule, toggle) <= height) return count;
  }
  return 0;
}

const buttonClass = (selected: boolean) => cn(
  "sidebar-rail-button relative inline-flex shrink-0 cursor-pointer items-center justify-center outline-none",
  selected && "is-active",
);

/** The rail's tooltip: the destination's name, what it holds when the app
 *  knows (changed files), and the shortcut only where one exists. While the
 *  labels name every destination it stays closed: the same tooltip, held
 *  shut, so no button is remounted and focus stays where it is. A request
 *  made meanwhile is dropped, so hiding the labels never pops one open. */
function RailTip({ label, meta, shortcut, suppressed = false, children }: { label: string; meta?: string; shortcut?: string; suppressed?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open && !suppressed} onOpenChange={(next) => setOpen(next && !suppressed)}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={10} collisionPadding={8} className="sidebar-rail-tip">
        <span className="sidebar-rail-tip-label">{label}</span>
        {meta ? <span className="sidebar-rail-tip-meta">{meta}</span> : null}
        {shortcut ? <kbd>{shortcut}</kbd> : null}
      </TooltipContent>
    </Tooltip>
  );
}

export function SidebarRail({ view, onSelectView, panelOpen = true, onOpenSettings, settingsActive = false, onOpenHome, homeActive = false, labels = false, onToggleLabels }: {
  view: SidebarViewId;
  onSelectView: (v: SidebarViewId) => void;
  panelOpen?: boolean;
  /** CORE keeps Settings at the foot of the rail. */
  onOpenSettings?: () => void;
  settingsActive?: boolean;
  /** CORE starts the rail with Home. */
  onOpenHome?: () => void;
  homeActive?: boolean;
  /** Navigation labels (railLabels.ts): each destination named beside its icon. */
  labels?: boolean;
  /** The labels toggle above Settings; without it there is none, as in the
   *  compact overlay, which never expands. */
  onToggleLabels?: () => void;
}) {
  const reserved = (onOpenSettings ? 1 : 0) + (onOpenHome ? 1 : 0);
  const homeRule = !!onOpenHome;
  const toggle = !!onToggleLabels;
  /* The More menu ends with the Command Center, as every workspace menu does
     (menuShortcuts.ts); without App's provider above it there is no entry. */
  const openCommandCenter = useOpenCommandCenter();
  const railRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const indicatorShown = useRef(false);
  const measuredCount = useRef<number>(SLOTS.length);
  const displacedFocus = useRef<HTMLElement | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(SLOTS.length);
  const parent = sidebarRailParent(view);
  const visible = SLOTS.slice(0, visibleCount);
  const hidden = SLOTS.slice(visibleCount);
  const hiddenActive = hidden.find((slot) => slot.id === parent);

  useLayoutEffect(() => {
    const rail = railRef.current;
    // The dock is content-sized. Observe its available room so a taller
    // window can restore destinations previously folded away.
    const region = rail?.parentElement;
    if (!rail || !region) return;
    const measure = (height: number) => {
      if (height <= 0) return;
      const count = visibleRailSlots(height, reserved, homeRule, toggle);
      if (count === measuredCount.current) return;
      measuredCount.current = count;
      displacedFocus.current = rail.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
      setVisibleCount(count);
    };
    measure(region.getBoundingClientRect().height);
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.height));
    observer.observe(region);
    return () => observer.disconnect();
  }, [reserved, homeRule, toggle]);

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

  /* The open destination's fill is one indicator that slides between the
     destinations (or to More, holding a folded one) by a transform measured
     from the buttons, and fades in as the panel opens (SidebarRail.css). It
     follows the remembered destination while hidden, so opening the panel
     fades it in where it stands; one chosen while hidden appears in place
     rather than sliding from the last. No layout moves, and reduced motion
     or motion off make both instant. */
  useLayoutEffect(() => {
    const rail = railRef.current;
    const indicator = indicatorRef.current;
    if (!rail || !indicator) return;
    const target = rail.querySelector<HTMLElement>(hiddenActive ? "[data-rail-more]" : `[data-rail-slot="${parent}"]`);
    const show = panelOpen && !!target;
    if (target) {
      const place = `translateY(${target.offsetTop}px)`;
      if (show && !indicatorShown.current && indicator.style.transform !== place) {
        indicator.style.transition = "none";
        indicator.style.transform = place;
        void indicator.offsetHeight;
        indicator.style.transition = "";
      } else indicator.style.transform = place;
    }
    indicator.toggleAttribute("data-shown", show);
    indicatorShown.current = show;
    // Targets keep their offsets until the fold, Home or the destination changes.
  }, [parent, panelOpen, hiddenActive, visibleCount, homeRule]);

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
        className="sidebar-rail" data-labels={labels || undefined}>
        <span ref={indicatorRef} className="sidebar-rail-indicator" aria-hidden="true" />
        {onOpenHome && (
          <>
            <RailTip label="Home" suppressed={labels}>
              <button type="button" data-rail-button aria-label="Home" aria-pressed={homeActive}
                onClick={onOpenHome}
                data-hue="glyph"
                className={cn(buttonClass(homeActive), "sidebar-rail-home")}>
                <HugeiconsIcon icon={Home01Icon} size={ICON} strokeWidth={STROKE} />
                {labels ? <span className="sidebar-rail-label">Home</span> : null}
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
              <RailTip label={slot.label} shortcut={remembered ? SIDEBAR_SHORTCUT : undefined} suppressed={labels}>
                <button type="button" data-rail-button data-rail-slot={slot.id} aria-label={slot.label}
                  aria-pressed={selected}
                  aria-expanded={selected}
                  aria-keyshortcuts={remembered ? SIDEBAR_KEYS : undefined}
                  onClick={() => onSelectView(slot.id)}
                  data-hue={slot.hue}
                  className={buttonClass(selected)}>
                  <HugeiconsIcon icon={slot.icon} size={ICON} strokeWidth={STROKE} />
                  {labels ? <span className="sidebar-rail-label">{slot.label}</span> : null}
                </button>
              </RailTip>
            </Fragment>
          );
        })}
        {hidden.length > 0 && (
          <DropdownMenu>
            <RailTip label={panelOpen && hiddenActive ? `More sections · ${hiddenActive.label}` : "More sections"} suppressed={labels}>
              <DropdownMenuTrigger asChild>
                <button type="button" data-rail-button data-rail-more
                  aria-label={panelOpen && hiddenActive ? "More sections (" + hiddenActive.label + " active)" : "More sections"}
                  className={buttonClass(panelOpen && !!hiddenActive)}>
                  <HugeiconsIcon icon={MoreHorizontalIcon} size={ICON} strokeWidth={STROKE} />
                  {labels ? <span className="sidebar-rail-label">More</span> : null}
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
              {openCommandCenter ? (
                <>
                  <DropdownMenuSeparator />
                  {/* As every menu ends (HuskContextMenu): the chord is drawn
                      but left out of the name; aria-keyshortcuts carries it. */}
                  <DropdownMenuItem onSelect={() => openCommandCenter()} aria-keyshortcuts={commandCenterShortcut().aria}>
                    <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={STROKE} className="sidebar-rail-menu-icon" aria-hidden="true" />
                    Command Center…
                    <DropdownMenuShortcut aria-hidden="true">{commandCenterShortcut().label}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {onToggleLabels && (
          <RailTip label="Show navigation labels" suppressed={labels}>
            <button type="button" data-rail-button
              aria-label={labels ? "Hide navigation labels" : "Show navigation labels"}
              onClick={onToggleLabels}
              className={cn(buttonClass(false), "sidebar-rail-labels-toggle")}>
              <HugeiconsIcon icon={labels ? ArrowLeftDoubleIcon : ArrowRightDoubleIcon} size={TOGGLE_ICON} strokeWidth={STROKE} />
            </button>
          </RailTip>
        )}
        {onOpenSettings && (
          <RailTip label="Settings" suppressed={labels}>
            <button type="button" data-rail-button aria-label="Settings" aria-pressed={settingsActive}
              onClick={onOpenSettings}
              className={cn(buttonClass(settingsActive), "sidebar-rail-settings")}>
              <HugeiconsIcon icon={Settings01Icon} size={ICON} strokeWidth={STROKE} />
              {labels ? <span className="sidebar-rail-label">Settings</span> : null}
            </button>
          </RailTip>
        )}
      </nav>
    </TooltipProvider>
  );
}
