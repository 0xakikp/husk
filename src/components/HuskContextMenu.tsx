import type { ComponentProps, ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "./ui/context-menu";
import { cn } from "@/lib/utils";

/**
 * A chord a menu entry also answers to: `label` as the chrome writes it (⌘K,
 * Ctrl+R) and `aria` as aria-keyshortcuts spells it (Meta+K, Control+R).
 */
export type MenuShortcut = { label: string; aria: string };

export const huskContextMenuContentClass =
  "husk-context-menu z-[100] min-w-[168px] overflow-x-hidden overflow-y-auto";

export const huskContextMenuItemClass =
  "husk-context-menu-item flex w-full items-center gap-2 text-left outline-none data-disabled:pointer-events-none data-disabled:opacity-40";

export const huskContextMenuDangerClass =
  "husk-context-menu-item-danger";

export const HuskContextMenu = ContextMenu;
export const HuskContextMenuTrigger = ContextMenuTrigger;

export function HuskContextMenuContent({
  title,
  className,
  children,
  ...props
}: ComponentProps<typeof ContextMenuContent> & { title?: string; children: ReactNode }) {
  return (
    <ContextMenuContent className={cn(huskContextMenuContentClass, className)} {...props}>
      {title ? (
        <ContextMenuLabel className="husk-context-menu-label truncate">
          {title}
        </ContextMenuLabel>
      ) : null}
      {children}
    </ContextMenuContent>
  );
}

/**
 * The chord drawn after an entry's label, in the menu's meta size and faint
 * ink. It stays out of the entry's accessible name: `aria-keyshortcuts` on
 * the entry carries the chord, as the shell's other shortcut controls do.
 */
export function HuskContextMenuShortcut({ children }: { children: ReactNode }) {
  return <ContextMenuShortcut aria-hidden="true">{children}</ContextMenuShortcut>;
}

export function HuskContextMenuItem({
  icon,
  danger = false,
  shortcut,
  className,
  children,
  ...props
}: ComponentProps<typeof ContextMenuItem> & {
  icon?: Parameters<typeof HugeiconsIcon>[0]["icon"];
  danger?: boolean;
  /** Shown after the label and announced through aria-keyshortcuts. */
  shortcut?: MenuShortcut;
  children: ReactNode;
}) {
  return (
    <ContextMenuItem
      {...props}
      {...(shortcut ? { "aria-keyshortcuts": shortcut.aria } : null)}
      className={cn(huskContextMenuItemClass, danger && huskContextMenuDangerClass, className)}
      variant={danger ? "destructive" : "default"}
    >
      {icon ? <HugeiconsIcon icon={icon} size={12} strokeWidth={1.7} className="shrink-0 opacity-80" /> : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut ? <HuskContextMenuShortcut>{shortcut.label}</HuskContextMenuShortcut> : null}
    </ContextMenuItem>
  );
}

export function HuskContextMenuSeparator({ className, ...props }: ComponentProps<typeof ContextMenuSeparator>) {
  return <ContextMenuSeparator className={cn("husk-context-menu-separator", className)} {...props} />;
}
