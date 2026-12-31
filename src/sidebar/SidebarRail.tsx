import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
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

const SLOTS = [
  { id: "explorer", label: "Files", icon: FolderTreeIcon },
  { id: "source-control", label: "Source control", icon: FolderGitTwoIcon },
  { id: "remotes", label: "Remotes", icon: DatabaseIcon },
  { id: "workflows", label: "Workflows", icon: WorkflowCircle01Icon },
  { id: "vault", label: "Notes", icon: NotebookIcon },
  { id: "timeline", label: "Timeline", icon: TimelineListIcon },
  { id: "tools-hub", label: "Tools", icon: PuzzleIcon },
] as const;

/** 36px targets, 4px between them and 8px top/bottom padding. `reserved`
 *  slots (Home at the top, Settings at the foot) are never folded into More. */
export function visibleRailSlots(height: number, reserved = 0): number {
  const capacity = Math.max(1, Math.floor((height - 12) / 40) - reserved);
  return capacity >= SLOTS.length ? SLOTS.length : Math.max(0, capacity - 1);
}

const buttonClass = (selected: boolean) => cn(
  "sidebar-rail-button relative inline-flex shrink-0 cursor-pointer items-center justify-center outline-none",
  selected && "is-active",
);

export function SidebarRail({ view, onSelectView, changedCount = 0, panelOpen = true, onOpenSettings, settingsActive = false, onOpenHome, homeActive = false }: {
  view: SidebarViewId;
  onSelectView: (v: SidebarViewId) => void;
  changedCount?: number;
  panelOpen?: boolean;
  /** CORE keeps Settings at the foot of the rail. */
  onOpenSettings?: () => void;
  settingsActive?: boolean;
  /** CORE starts the rail with Home. */
  onOpenHome?: () => void;
  homeActive?: boolean;
}) {
  const reserved = (onOpenSettings ? 1 : 0) + (onOpenHome ? 1 : 0);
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
      const count = visibleRailSlots(height, reserved);
      if (count === measuredCount.current) return;
      measuredCount.current = count;
      displacedFocus.current = rail.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
      setVisibleCount(count);
    };
    measure(rail.getBoundingClientRect().height);
    const observer = new ResizeObserver(() => measure(rail.getBoundingClientRect().height));
    observer.observe(rail);
    return () => observer.disconnect();
  }, [reserved]);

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
    <TooltipProvider delayDuration={300}>
      <nav ref={railRef} aria-label="Sidebar sections" onKeyDownCapture={moveFocus}
        className="sidebar-rail">
        {onOpenHome && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" data-rail-button aria-label="Home" aria-pressed={homeActive}
                onClick={onOpenHome}
                className={cn(buttonClass(homeActive), "sidebar-rail-home")}>
                <HugeiconsIcon icon={Home01Icon} size={17} strokeWidth={homeActive ? 1.75 : 1.5} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}
              className="border border-border bg-popover text-[11.5px] text-popover-foreground shadow-lg">
              Home
            </TooltipContent>
          </Tooltip>
        )}
        {visible.map((slot) => (
          <Tooltip key={slot.id}>
            <TooltipTrigger asChild>
              <button type="button" data-rail-button aria-label={slot.label}
                aria-pressed={panelOpen && slot.id === parent}
                aria-expanded={panelOpen && slot.id === parent}
                onClick={() => onSelectView(slot.id)}
                className={buttonClass(panelOpen && slot.id === parent)}>
                <HugeiconsIcon icon={slot.icon} size={17} strokeWidth={slot.id === parent ? 1.75 : 1.5} />
                {slot.id === "source-control" && changedCount > 0 && (
                  <span className="pointer-events-none absolute -right-0.5 -top-0.5 rounded-full border border-border bg-card px-1 text-[10px] leading-3 text-foreground">
                    {changedCount > 99 ? "99+" : changedCount}
                  </span>
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}
              className="border border-border bg-popover text-[11.5px] text-popover-foreground shadow-lg">
              {slot.label}
            </TooltipContent>
          </Tooltip>
        ))}
        {hidden.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" data-rail-button
                aria-label={panelOpen && hiddenActive ? "More sections (" + hiddenActive.label + " active)" : "More sections"}
                className={buttonClass(panelOpen && !!hiddenActive)}>
                <HugeiconsIcon icon={MoreHorizontalIcon} size={17} strokeWidth={1.75} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="start" className="border border-border">
              <DropdownMenuRadioGroup value={parent} onValueChange={(id) => onSelectView(id as SidebarViewId)}>
                {hidden.map((slot) => (
                  <DropdownMenuRadioItem key={slot.id} value={slot.id} className="rounded-md px-2 py-1.5 text-[11px]">
                    <HugeiconsIcon icon={slot.icon} size={14} strokeWidth={1.5} />{slot.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {onOpenSettings && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" data-rail-button aria-label="Settings" aria-pressed={settingsActive}
                onClick={onOpenSettings}
                className={cn(buttonClass(settingsActive), "sidebar-rail-settings")}>
                <HugeiconsIcon icon={Settings01Icon} size={17} strokeWidth={settingsActive ? 1.75 : 1.5} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}
              className="border border-border bg-popover text-[11.5px] text-popover-foreground shadow-lg">
              Settings
            </TooltipContent>
          </Tooltip>
        )}
      </nav>
    </TooltipProvider>
  );
}
