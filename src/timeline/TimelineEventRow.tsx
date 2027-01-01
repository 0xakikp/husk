import { useEffect, useId, useMemo, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { cn } from "../lib/utils";
import { timelinePresentation } from "./presentation";
import type { TimelineEvent } from "./store";

/* Event marks (glyph.css, semantic colour): an outcome takes its status
   colour beside its shape, ✓ or ✕; every other kind is the Timeline's slate. */
const glyphs: Record<string, { glyph: string; tone?: "success" | "danger"; hue?: "glyph" | "scm" }> = {
  command: { glyph: "✓", tone: "success" },
  command_failed: { glyph: "✕", tone: "danger" },
  ai: { glyph: "✦", hue: "glyph" },
  git: { glyph: "⌥", hue: "scm" },
  file: { glyph: "✎" },
};

export function TimelineEventRow({ event, expanded, onExpand, selecting, selectable, selected, onSelect }: {
  event: TimelineEvent;
  expanded: boolean;
  onExpand: () => void;
  selecting: boolean;
  selectable: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const detailsId = useId();
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied" | "error">("idle");
  const detail = useMemo(() => timelinePresentation(event), [event]);
  const { glyph, tone, hue } = glyphs[event.event_type] ?? { glyph: "·" };
  const date = new Date(event.ts * 1_000);
  useEffect(() => {
    if (copyState !== "copied") return;
    const timer = setTimeout(() => setCopyState("idle"), 2_000);
    return () => clearTimeout(timer);
  }, [copyState]);

  return (
    <div className={cn("timeline-event min-w-0 border border-transparent", expanded && "my-1")} data-expanded={expanded || undefined} data-selected={selected || undefined}>
      <div className="flex min-w-0 items-center">
        {selecting ? (
          <input type="checkbox" aria-label={`Select ${detail.summary}`} checked={selected} disabled={!selectable} onChange={onSelect}
            title={selectable ? "Include in workflow draft" : "Only safe, successful, complete commands can be selected"}
            className="timeline-event-check size-3 shrink-0 accent-primary disabled:opacity-30" />
        ) : null}
        <button type="button" aria-expanded={expanded} aria-controls={detailsId} onClick={onExpand}
          className="timeline-event-toggle flex min-w-0 flex-1 items-baseline text-left">
          <time dateTime={date.toISOString()} className="timeline-event-time">
            {date.toLocaleTimeString(undefined, { hour12: false, hour: "2-digit", minute: "2-digit" })}
          </time>
          <span aria-hidden="true" className="timeline-event-mark" data-tone={tone} data-hue={hue}>{glyph}</span>
          <span className="timeline-event-summary min-w-0 flex-1 truncate">{detail.summary}</span>
          <span aria-hidden="true" className="timeline-event-chevron">{expanded ? "⌄" : "›"}</span>
        </button>
      </div>
      {expanded ? (
        <div id={detailsId} className="timeline-event-details space-y-2">
          <div className="text-[11px] leading-relaxed text-muted-foreground">{date.toLocaleString()}</div>
          <pre className="m-0 select-text whitespace-pre-wrap break-words rounded border border-border/50 bg-background/35 p-2 font-mono text-[12px] leading-relaxed text-foreground [overflow-wrap:anywhere]">{detail.command?.command ?? detail.summary}</pre>
          {detail.fields.length > 0 ? <dl className="space-y-1">
            {detail.fields.map(({ label, value }) => <div key={label} className="flex min-w-0 gap-2">
              <dt className="w-14 shrink-0 text-muted-foreground">{label}</dt>
              <dd className="m-0 min-w-0 select-text text-foreground/80 [overflow-wrap:anywhere]">{value}</dd>
            </div>)}
          </dl> : null}
          {detail.copy ? <button type="button" disabled={copyState === "copying"} onClick={async () => {
            if (!detail.copy) return;
            setCopyState("copying");
            try { await writeText(detail.copy.value); setCopyState("copied"); }
            catch { setCopyState("error"); }
          }} className="timeline-action">
            {copyState === "copied" ? "Copied" : copyState === "copying" ? "Copying…" : detail.copy.label}
          </button> : null}
          <div aria-live="polite" className="sr-only">{copyState === "copied" ? "Copied to clipboard" : ""}</div>
          {copyState === "error" ? <p role="alert" className="m-0 text-destructive">Could not copy. Try again.</p> : null}
          <p className="m-0 text-[11px] leading-relaxed text-muted-foreground">{detail.note}</p>
        </div>
      ) : null}
    </div>
  );
}
