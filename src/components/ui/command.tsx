import * as React from "react"
import { Command as CommandPrimitive } from "cmdk"

import { cn } from "@/lib/utils"
import { SearchDialogBackdrop, SearchDialogHeader } from "@/components/SearchDialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { HugeiconsIcon } from "@hugeicons/react"
import { SearchIcon } from "@hugeicons/core-free-icons"

function Command({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        "flex min-h-0 min-w-0 flex-col text-foreground",
        className
      )}
      {...props}
    />
  )
}

function CommandDialog({
  title = "Command Center",
  description = "Search commands, files, and more.",
  role = "dialog",
  children,
  className,
  showCloseButton = false,
  onEscapeKeyDown,
  onOpenAutoFocus,
  inert,
  ...props
}: React.ComponentProps<typeof Dialog> & {
  title?: string
  description?: string
  role?: "dialog" | "alertdialog"
  className?: string
  showCloseButton?: boolean
  inert?: React.ComponentProps<typeof DialogContent>["inert"]
  /** Forwarded to the content layer so Escape can be intercepted (e.g. to close
   *  a nested action menu) by calling preventDefault on the event. */
  onEscapeKeyDown?: React.ComponentProps<typeof DialogContent>["onEscapeKeyDown"]
  /** Forwarded so the caller can suppress Radix's mount autofocus, which focuses
   *  the first tabbable element with `select: true` and so select-alls the search
   *  field. The palette focuses the input itself instead. */
  onOpenAutoFocus?: React.ComponentProps<typeof DialogContent>["onOpenAutoFocus"]
}) {
  return (
    <Dialog {...props}>
      <DialogContent
        role={role}
        aria-modal="true"
        className={className}
        /* A plain dim behind the dialog. Radix's own overlay would blur the
           window and change body scroll styles; dismissal does not need it. */
        showOverlay={false}
        backdrop={<SearchDialogBackdrop open={!!props.open} />}
        noZoom
        inert={inert}
        showCloseButton={showCloseButton}
        onEscapeKeyDown={onEscapeKeyDown}
        onOpenAutoFocus={onOpenAutoFocus}
      >
        {role === "dialog" && <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>}
        {children}
      </DialogContent>
    </Dialog>
  )
}

function CommandInput({
  className,
  leftSlot,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input> & {
  leftSlot?: React.ReactNode;
}) {
  return (
    <SearchDialogHeader data-slot="command-input-wrapper">
      <HugeiconsIcon icon={SearchIcon} strokeWidth={1.75} className="search-dialog-icon" aria-hidden="true" />
      {leftSlot}
      <CommandPrimitive.Input
        data-slot="command-input"
        className={cn("search-dialog-input", className)}
        {...props}
      />
      <kbd className="search-dialog-esc" aria-hidden="true">Esc</kbd>
    </SearchDialogHeader>
  )
}

function CommandList({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      className={cn(
        /* Fallback for other command lists. The launcher caps its own list. */
        "max-h-[60vh] scroll-py-1 overflow-x-hidden overflow-y-auto p-1.5 outline-none",
        className
      )}
      {...props}
    />
  )
}

function CommandEmpty({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn("py-6 text-center text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        "overflow-hidden px-1 py-1 text-foreground **:[[cmdk-group-heading]]:mb-1 **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:py-1 **:[[cmdk-group-heading]]:text-[11.5px] **:[[cmdk-group-heading]]:font-semibold **:[[cmdk-group-heading]]:uppercase **:[[cmdk-group-heading]]:tracking-[0.12em] **:[[cmdk-group-heading]]:text-muted-foreground/50",
        className
      )}
      {...props}
    />
  )
}

function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  return (
    <CommandPrimitive.Separator
      data-slot="command-separator"
      className={cn("my-1 h-px bg-border/40", className)}
      {...props}
    />
  )
}

function CommandItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        /* cmdk renders data-selected on every item as "true" OR "false", so the
           bare `data-selected:` variant (an attribute-presence selector) would
           match every row — match =true explicitly. */
        "group/command-item relative flex cursor-default items-center gap-2 rounded-none px-2 py-1.5 text-[13px] text-foreground outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:bg-white/[0.06] data-[selected=true]:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
    </CommandPrimitive.Item>
  )
}

function CommandShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="command-shortcut"
      className={cn(
        "ml-auto inline-flex shrink-0 items-center rounded border border-white/[0.06] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11.5px] tracking-wider text-muted-foreground/70 group-data-[selected=true]/command-item:border-white/[0.08] group-data-[selected=true]/command-item:bg-white/[0.06] group-data-[selected=true]/command-item:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
}
