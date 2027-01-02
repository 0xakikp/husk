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
      className={cn("overflow-x-hidden overflow-y-auto outline-none", className)}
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
      className={className}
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
      className={className}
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
      /* Row geometry, hover and selection are the search dialog's. */
      className={cn(
        "search-dialog-row flex cursor-default items-center outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50",
        className
      )}
      {...props}
    >
      {children}
    </CommandPrimitive.Item>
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
}
