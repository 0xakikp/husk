import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { cn } from "@/lib/utils";
import "./PanelHeader.css";

export type PanelIcon = Parameters<typeof HugeiconsIcon>[0]["icon"];
/** A panel's identity hue (glyph.css, semantic colour), the one its rail
 *  destination shows; a panel without one is a slate utility. */
export type PanelHue = "glyph" | "files" | "scm" | "connect" | "flow" | "notes";

/** Shared header anatomy. Shell-specific styles can keep sidebar headers
 * quiet without changing the same component in standalone tool surfaces. */
export function PanelHeader({
  icon,
  title,
  context,
  status,
  actions,
  className,
  hue,
}: {
  icon: PanelIcon;
  title: ReactNode;
  context?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  className?: string;
  hue?: PanelHue;
}) {
  return (
    <div
      className={cn(
        "panel-header @container flex shrink-0 items-center gap-2 border-b border-border/40 bg-muted/20 px-2.5 py-[7px]",
        className,
      )}
    >
      <span className="panel-header-icon flex size-5 shrink-0 items-center justify-center" data-hue={hue}>
        <HugeiconsIcon icon={icon} size={16} strokeWidth={1.9} />
      </span>
      {/* Space priority: controls are always available. Context yields first,
          then the title can truncate rather than forcing action icons out of
          a resized sidebar. Views with many controls can also provide a
          compact title at their own container-query breakpoint. */}
      <span className="panel-header-title min-w-0 truncate text-foreground">{title}</span>
      {context ? (
        <span className="panel-header-context hidden min-w-0 truncate @[340px]:block">{context}</span>
      ) : null}
      {status || actions ? (
        <div className="panel-header-actions ml-auto flex shrink-0 items-center gap-1">
          {status}
          {actions}
        </div>
      ) : null}
    </div>
  );
}
