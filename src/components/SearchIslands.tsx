import type { ComponentPropsWithoutRef, MouseEvent } from "react";
import { cn } from "../lib/utils";
import "./SearchIslands.css";

type SurfaceProps = ComponentPropsWithoutRef<"div">;

export function SearchIslandField({ className, ...props }: SurfaceProps) {
  return <div {...props} data-field="" className={cn("search-islands-field", className)} />;
}

export function SearchIslandResults({ className, ...props }: SurfaceProps) {
  return <div {...props} className={cn("search-islands-results glyph-scroll-region", className)} />;
}

/** The transparent gap belongs to the dialog. Clicking it leaves the active
 *  input (and its caret) alone, while clicks on real controls behave normally. */
export function keepSearchGapFocus(event: MouseEvent<HTMLElement>) {
  if (event.button === 0 && event.target === event.currentTarget) event.preventDefault();
}
