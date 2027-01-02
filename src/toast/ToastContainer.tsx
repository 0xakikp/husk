import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Alert02Icon, AlertCircleIcon, ArrowDown01Icon, Cancel01Icon, ComputerTerminal02Icon, InformationCircleIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useToasts, dismissToast, type Toast } from "./store";

type Box = Pick<DOMRect, "left" | "right" | "top" | "width" | "height">;

/** Lift the stack only for surfaces in its column in the lower part of the window. */
export function keepClearBottom(column: { left: number; right: number }, viewportHeight: number, marked: readonly Box[], base = 16, gap = 8): number {
  let bottom = base;
  for (const box of marked) {
    if (box.width < 2 || box.height < 2) continue;
    if (box.right <= column.left || box.left >= column.right) continue;
    if (box.top < viewportHeight * 0.35) continue;
    bottom = Math.max(bottom, Math.round(viewportHeight - box.top + gap));
  }
  return bottom;
}

/** Store insertion order is chronological. Put each group where its newest item arrived. */
function stacks(toasts: readonly Toast[]) {
  const groups = new Map<string, Toast[]>();
  for (let i = toasts.length - 1; i >= 0; i--) {
    const toast = toasts[i];
    const groupable = toast.group && (toast.variant === "info" || toast.variant === "success");
    const key = groupable ? `group:${toast.group}` : `single:${toast.id}`;
    const group = groups.get(key);
    if (group) group.push(toast);
    else groups.set(key, [toast]);
  }
  return groups;
}

/** The store and its buttons disappear immediately. Only their paint leaves
 *  over the next few frames. Native child windows ignore this inert image. */
function fadeRemovedCard(element: HTMLElement) {
  const region = element.closest(".toast-container");
  if (!region || !element.animate || document.documentElement.dataset.motion === "off"
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { x, y, width, height } = element.getBoundingClientRect();
  if (!width || !height) return;
  const copy = element.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.classList.add("toast-leaving");
  copy.removeAttribute("data-toast-id");
  for (const child of copy.querySelectorAll("[id]")) child.removeAttribute("id");
  Object.assign(copy.style, { left: x + "px", top: y + "px", width: width + "px", height: height + "px" });
  queueMicrotask(() => {
    if (element.isConnected || !region.isConnected) return;
    region.appendChild(copy);
    const motion = getComputedStyle(copy);
    const ms = parseFloat(motion.getPropertyValue("--glyph-press")) || 100;
    const exit = copy.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(2px)" }], {
      duration: ms, easing: motion.getPropertyValue("--glyph-ease").trim() || "ease-out",
    });
    exit.finished.then(() => copy.remove(), () => copy.remove());
  });
}

function Notification({ item, groupControl }: { item: Toast; groupControl?: ReactNode }) {
  const [showDetail, setShowDetail] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = card.current;
    return () => { if (element) fadeRemovedCard(element); };
  }, []);
  const messageId = useId();
  const actions = [...(item.action ? [item.action] : []), ...(item.actions ?? [])];
  const icon = item.icon === "terminal" ? ComputerTerminal02Icon
    : item.variant === "success" ? Tick02Icon : item.variant === "info" ? InformationCircleIcon : item.variant === "error" ? AlertCircleIcon : Alert02Icon;
  return <div ref={card} className={`toast toast-${item.variant}`} data-toast-id={item.id} role="group" aria-label={item.title}>
    <span className="toast-icon" aria-hidden="true"><HugeiconsIcon icon={icon} size={17} strokeWidth={1.7} /></span>
    <div className="toast-content">
      <div className="toast-body">
        <span className="toast-title">{item.title}</span>
        {item.detail && (item.message ? <button type="button" className="toast-detail" title={item.message}
          aria-label={`${item.detail}, notification details`} aria-expanded={showDetail} aria-controls={messageId}
          onClick={() => setShowDetail(!showDetail)}>{item.detail}</button> : <span className="toast-detail">{item.detail}</span>)}
      </div>
      {actions.length > 0 && <div className="toast-actions">
        {actions.map((action, i) => <button key={i} type="button" className="toast-action" onClick={() => {
          action.onClick();
          dismissToast(item.id);
        }}>{action.label}</button>)}
      </div>}
      {item.message && <div className="toast-msg" id={messageId} hidden={Boolean(item.detail) && !showDetail}>{item.message}</div>}
    </div>
    {groupControl}
    <button type="button" className="toast-close" aria-label={`Dismiss ${item.title}`} onClick={() => dismissToast(item.id)}>
      <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.8} aria-hidden="true" />
    </button>
  </div>;
}

function ToastStack({ items }: { items: Toast[] }) {
  const [opened, setOpened] = useState(false);
  const [focusedId, setFocusedId] = useState<string>();
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  // A new related item must never take Undo away from a keyboard user working
  // on its predecessor. Once the list has opened, leave the disclosure to them.
  const focusMovedToHistory = items.slice(1).some(item => item.id === focusedId);
  useLayoutEffect(() => {
    if (focusMovedToHistory) setOpened(true);
    if (items.length === 1) setOpened(false);
  }, [focusMovedToHistory, items.length]);
  const expanded = items.length > 1 && (opened || focusMovedToHistory);
  return <div className="toast-stack" id={id} data-stacked={items.length > 1 && !expanded || undefined}
    onFocusCapture={event => setFocusedId(event.target.closest<HTMLElement>("[data-toast-id]")?.dataset.toastId)}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedId(undefined); }}
    onKeyDown={event => {
      if (expanded && event.key === "Escape") {
        event.stopPropagation();
        toggle.current?.focus();
        setOpened(false);
      }
    }}>
    {(expanded ? items : items.slice(0, 1)).map((item, index) => <Notification key={item.id} item={item}
      groupControl={index === 0 && items.length > 1 ? <button ref={toggle} type="button" className="toast-count"
        aria-controls={id} aria-expanded={expanded} aria-label={`${expanded ? "Collapse" : "Expand"} ${items.length} related notifications`}
        onClick={() => { toggle.current?.focus(); setOpened(!expanded); }}>
        +{items.length - 1}<HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={1.8} aria-hidden="true" />
      </button> : undefined} />)}
  </div>;
}

function announcement(item: Toast) {
  const actions = [item.action, ...(item.actions ?? [])].map(action => action?.label).filter(Boolean);
  const kind = item.variant === "error" ? "Error" : item.variant === "warning" ? "Warning" : "";
  return [kind, item.title, item.message || item.detail, ...actions].filter((text): text is string => Boolean(text))
    .map(text => /[.!?…]$/.test(text) ? text : text + ".").join(" ");
}

const KEEP_CLEAR = "[data-keep-clear], .terminal-status, .workspace-status";

export function ToastContainer() {
  const toasts = useToasts();
  const regionRef = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const shown = toasts.length > 0;
  useLayoutEffect(() => {
    const region = regionRef.current;
    if (!shown || !region) return;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    function place() {
      if (!region) return;
      const list = region.querySelector<HTMLElement>(".toast-list");
      if (!list) return;
      list.toggleAttribute("data-overflow", list.scrollHeight > list.clientHeight + 1);
      const column = list.getBoundingClientRect();
      const right = window.innerWidth - 16;
      const surfaces = document.querySelectorAll<HTMLElement>(KEEP_CLEAR);
      const boxes: DOMRect[] = [];
      surfaces.forEach(element => {
        observer?.observe(element);
        if (!element.closest('[hidden], [inert]') && getComputedStyle(element).visibility !== "hidden") boxes.push(element.getBoundingClientRect());
      });
      const bottom = keepClearBottom(column.width ? column : { left: right - 420, right }, window.innerHeight, boxes);
      region.style.setProperty("--toast-bottom", `${bottom}px`);
    }
    place();
    const list = region.querySelector(".toast-list");
    if (list) observer?.observe(list);
    // Opening a dock or changing sides resizes the terminal area. Its new
    // geometry also finds newly mounted composers without observing terminal output.
    document.querySelectorAll(".precision-workspace, .precision-content, .precision-surface-row, .workspace-primary-view").forEach(el => observer?.observe(el));
    window.addEventListener("resize", place);
    return () => { observer?.disconnect(); window.removeEventListener("resize", place); };
  }, [shown]);

  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    // Never onto another notification's action: an Undo that expires under the
    // finger must not turn the same key press into a different operation.
    const next = regionRef.current?.querySelector<HTMLElement>(".toast-count, .toast-close");
    (next || (returnTo.current?.isConnected ? returnTo.current : null))?.focus();
  }, [toasts]);

  return <>
    {/* Each ID has one stable announcement node for its entire lifetime. A
        disclosure can reveal old visual cards without sending them to AT again. */}
    <div className="sr-only" role="status" aria-live="polite" aria-relevant="additions" aria-atomic="false">
      {toasts.filter(t => t.variant !== "error").map(t => <div key={t.id}>{announcement(t)}</div>)}
    </div>
    <div className="sr-only" role="alert" aria-relevant="additions" aria-atomic="false">
      {toasts.filter(t => t.variant === "error").map(t => <div key={t.id}>{announcement(t)}</div>)}
    </div>
    <div ref={regionRef} className="toast-container" role="region" aria-label="Notifications"
      onFocusCapture={event => {
        if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget)) returnTo.current = event.relatedTarget;
        focused.current = event.target;
      }}
      onBlurCapture={event => {
        if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget)) focused.current = null;
      }}>
      {shown && <div className="toast-list glyph-scroll-region">
        {Array.from(stacks(toasts), ([key, items]) => <ToastStack key={key} items={items} />)}
      </div>}
    </div>
  </>;
}
