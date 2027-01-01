import { cloneElement, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import "./HomeParts.css";

export type HomeTone = "live" | "idle" | "ended" | "failed";
export type HomeIconGlyph = Parameters<typeof HugeiconsIcon>[0]["icon"];
/** A feature's identity hue (glyph.css, semantic colour), or "folder" for the
    neutral folder silver that folders and workspaces take; none is slate. */
export type HomeHue = "glyph" | "files" | "scm" | "connect" | "flow" | "notes" | "folder";

/** One icon metric for Home's lists and previews, in the hue of the feature
 *  the icon names (HomeParts.css). */
export const homeIcon = (glyph: HomeIconGlyph, hue?: HomeHue) => (
  <HugeiconsIcon icon={glyph} size={16} strokeWidth={1.6} className="glyph-home__icon" data-hue={hue} />
);

/**
 * A hint in the shared tooltip. The tooltip shows on hover and focus, and a
 * hidden copy stays the control's description, so screen readers always
 * hear it.
 */
export function Hint({ text, side = "top", children }: {
  text?: string;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactElement<{ "aria-describedby"?: string }>;
}) {
  const id = useId();
  if (!text) return children;
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>{cloneElement(children, { "aria-describedby": id })}</TooltipTrigger>
        <TooltipContent side={side} sideOffset={6}>{text}</TooltipContent>
      </Tooltip>
      <span id={id} hidden>{text}</span>
    </>
  );
}

export function Row({ icon, title, detail, hint, onClick, tone }: {
  icon: ReactNode; title: string; detail?: string; hint?: string; onClick: () => void; tone?: HomeTone;
}) {
  return (
    <li>
      <Hint text={hint}>
        <button type="button" className="glyph-home__row" onClick={onClick}>
          <span className="glyph-home__row-icon" aria-hidden="true">{icon}</span>
          <span className="glyph-home__row-title">{title}</span>
          {detail ? <span className="glyph-home__row-detail" data-tone={tone}>{detail}</span> : null}
        </button>
      </Hint>
    </li>
  );
}

export function Section({ title, count, children, empty, className, action }: {
  title: string; count: number; children: ReactNode; empty: ReactNode; className?: string;
  /** A tool beside the heading, such as the sidebar's folder picker. */
  action?: ReactNode;
}) {
  const id = useId();
  const heading = <h2 id={id} className="glyph-home__label">{title}</h2>;
  return (
    <section className={className ? `glyph-home__section ${className}` : "glyph-home__section"} aria-labelledby={id}>
      {action ? <div className="glyph-home__section-head">{heading}{action}</div> : heading}
      {count > 0 ? <ul className="glyph-home__rows">{children}</ul> : <p className="glyph-home__empty">{empty}</p>}
    </section>
  );
}

/** The native folder picker, once at a time, with its failure kept for the page to say. */
export function useFolderPicker(open: () => Promise<boolean>) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  const run = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailed(false);
    try { await open(); }
    catch { setFailed(true); }
    finally { running.current = false; setBusy(false); }
  };
  return { busy, failed, run };
}
