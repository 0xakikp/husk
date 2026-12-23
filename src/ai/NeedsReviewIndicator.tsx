import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { createPortal } from "react-dom";
import { getPendingEdits, subscribePendingEdits } from "./pendingEdits";
import { getPendingMcpActions, subscribePendingMcpActions } from "./pendingActions";
import { useSessionReviewQueue } from "./reviewQueue";
import { collectReviewItems, type TerminalReviewItem } from "./reviewIndicatorItems";
import { revealReviewItem } from "./reviewNavigation";
import { getPendingTerminalRuns, queueReviewReveal, subscribePendingTerminalRuns, takeQueuedReveal } from "./pendingTerminalRuns";
import { getSession } from "./sessionStore";
import "./NeedsReviewIndicator.css";

type Props = {
  sessionId: string;
  composerRef: RefObject<HTMLDivElement | null>;
  terminalItems?: readonly TerminalReviewItem[];
  /** Switch this composer to another conversation (explicit navigation). */
  onOpenSession?: (sessionId: string) => void;
};

export function NeedsReviewIndicator(props: Props) {
  return <SessionNeedsReviewIndicator key={props.sessionId} {...props} />;
}

function SessionNeedsReviewIndicator({ sessionId, composerRef, terminalItems = [], onOpenSession }: Props) {
  const edits = useSessionReviewQueue(getPendingEdits, subscribePendingEdits, sessionId);
  const integrations = useSessionReviewQueue(getPendingMcpActions, subscribePendingMcpActions, sessionId);
  const items = collectReviewItems(sessionId, edits, integrations, terminalItems);
  /* Approvals waiting in other conversations: listed by conversation so they
     are found, opened in their own conversation, and never approved here. */
  const allEdits = useSessionReviewQueue(getPendingEdits, subscribePendingEdits);
  const allIntegrations = useSessionReviewQueue(getPendingMcpActions, subscribePendingMcpActions);
  const allRuns = useSyncExternalStore(subscribePendingTerminalRuns, getPendingTerminalRuns);
  const otherIds = onOpenSession ? [...new Set([
    ...allEdits.map((item) => item.sessionId), ...allIntegrations.map((item) => item.sessionId), ...allRuns.map((item) => item.sessionId),
  ].filter((id): id is string => !!id && id !== sessionId))] : [];
  const elsewhere = otherIds.map((id) => ({ id, items: collectReviewItems(id, allEdits, allIntegrations, allRuns) })).filter((group) => group.items.length);
  const elsewhereCount = elsewhere.reduce((sum, group) => sum + group.items.length, 0);

  useEffect(() => {
    const queued = takeQueuedReveal(sessionId);
    if (!queued) return;
    const item = items.find((candidate) => candidate.id === queued.id && candidate.kind === queued.kind);
    const frame = requestAnimationFrame(() => { if (item && composerRef.current) revealReviewItem(composerRef.current, sessionId, item); });
    return () => cancelAnimationFrame(frame);
  // Runs once for the conversation this indicator was mounted for.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const id = useId();
  const [position, setPosition] = useState({ left: 8, top: 8 });

  useLayoutEffect(() => {
    if (!open || (!items.length && !elsewhereCount)) return;
    const anchor = trigger.current?.getBoundingClientRect();
    const size = popover.current?.getBoundingClientRect();
    if (!anchor || !size) return;
    const below = anchor.bottom + 6;
    setPosition({
      left: Math.max(8, Math.min(anchor.right - size.width, window.innerWidth - size.width - 8)),
      top: Math.max(8, Math.min(below + size.height <= window.innerHeight - 8 ? below : anchor.top - size.height - 6, window.innerHeight - size.height - 8)),
    });
    popover.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [open, items.length, elsewhereCount]);

  useEffect(() => { if (!items.length && !elsewhereCount) setOpen(false); }, [items.length, elsewhereCount]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!popover.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus();
    };
    const resize = () => setOpen(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  if (!items.length && !elsewhereCount) return null;
  return <>
    <button ref={trigger} type="button" className="needs-review-trigger" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={items.length ? `Needs you: ${items.length} pending review${items.length === 1 ? "" : "s"}${elsewhereCount ? `, ${elsewhereCount} in other conversations` : ""}` : `${elsewhereCount} pending review${elsewhereCount === 1 ? "" : "s"} in other conversations`} title="Needs you · review pending actions" data-elsewhere={!items.length || undefined} onClick={() => setOpen((value) => !value)}>{items.length ? `Review · ${items.length}` : `Elsewhere · ${elsewhereCount}`}</button>
    {open && createPortal(<div ref={popover} id={id} role="dialog" aria-label="Needs you" className="needs-review-popover" style={position} onMouseDown={(event) => event.stopPropagation()} onKeyDown={(event) => {
      if (event.key === "Escape") return;
      event.stopPropagation();
      const buttons = [...(popover.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault(); buttons[(index + (event.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length]?.focus();
      } else if (event.key === "Tab" && ((event.shiftKey && index === 0) || (!event.shiftKey && index === buttons.length - 1))) {
        event.preventDefault(); setOpen(false); trigger.current?.focus();
      }
    }}>
      <div className="needs-review-heading">Needs you <span>{items.length + elsewhereCount}</span></div>
      <p>Open an item to inspect its existing approval card. Nothing runs here.</p>
      {items.length ? <ul>{items.map((item) => <li key={`${item.kind}:${item.id}`}><button type="button" className="needs-review-item" onClick={() => {
        setOpen(false);
        if (composerRef.current) revealReviewItem(composerRef.current, sessionId, item);
      }}>
        <span className="needs-review-label">{item.label}<span aria-hidden="true">↗</span></span>
        <span className="needs-review-target">{item.target}</span>
        {item.detail && <code>{item.detail}</code>}
      </button></li>)}</ul> : null}
      {elsewhere.length ? <>
        <div className="needs-review-subheading">In other conversations</div>
        <ul>{elsewhere.map((group) => <li key={group.id}><button type="button" className="needs-review-item" onClick={() => {
          setOpen(false);
          const first = group.items[0];
          queueReviewReveal({ sessionId: group.id, id: first.id, kind: first.kind });
          onOpenSession?.(group.id);
        }}>
          <span className="needs-review-label">{getSession(group.id).name}<span aria-hidden="true">→</span></span>
          <span className="needs-review-target">{group.items.length} waiting · {group.items.map((item) => item.label).join(", ")}</span>
        </button></li>)}</ul>
      </> : null}
    </div>, document.body)}
  </>;
}
