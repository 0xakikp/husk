import type { ComponentProps, MouseEvent } from "react";
import { cn } from "../lib/utils";
import "./SearchDialog.css";

type SurfaceProps = ComponentProps<"div">;

const CONTROL = "input, textarea, select, button, summary, a, label, [role='option']";
/* Text worth selecting: an error to report, or wording to check before sending. */
const SELECTABLE = "[role='alert'], [data-selectable]";

/** The dialog is one surface. A press on its own padding, a heading or an icon
 *  leaves the search field and its caret alone; real controls and text someone
 *  may want to select behave normally. */
export function keepSearchFocus(event: MouseEvent<HTMLElement>) {
  if (event.button === 0 && event.target instanceof Element && !event.target.closest(`${CONTROL}, ${SELECTABLE}`)) event.preventDefault();
}

/** The dim behind a search dialog. It only paints: each dialog keeps its own
 *  outside-press dismissal. Give it the dialog's state so both leave together. */
export function SearchDialogBackdrop({ open, className, ...props }: SurfaceProps & { open: boolean }) {
  return <div aria-hidden="true" {...props} data-state={open ? "open" : "closed"} className={cn("search-dialog-backdrop", className)} />;
}

/** The search row. The input inside takes `search-dialog-input`, its icon
 *  `search-dialog-icon` and the Esc keycap `search-dialog-esc`. */
export function SearchDialogHeader({ className, ...props }: SurfaceProps) {
  return <div {...props} data-field="" className={cn("search-dialog-header", className)} />;
}

/** Everything between the search row and the footer. */
export function SearchDialogBody({ className, ...props }: SurfaceProps) {
  return <div {...props} className={cn("search-dialog-body glyph-scroll-region", className)} />;
}

/** Keys on the left, actions on the right. */
export function SearchDialogFooter({ className, ...props }: SurfaceProps) {
  return <div {...props} className={cn("search-dialog-footer", className)} />;
}
