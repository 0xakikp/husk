import { useLayoutEffect, useRef } from "react";
import { useToasts, dismissToast } from "./store";

type Box = Pick<DOMRect, "left" | "right" | "top" | "width" | "height">;

/** The stack's distance from the window's bottom edge: its usual 16px, or
 *  above every surface marked data-keep-clear (the composers) that lies in its
 *  column in the lower part of the window. A notification then never covers a
 *  message being written, its model chip or its Send button. */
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

/** The widest the stack is (App.css .toast-container), and its inset from the right. */
const STACK_WIDTH = 340;
const STACK_RIGHT = 16;

export function ToastContainer() {
  const toasts = useToasts();
  const regionRef = useRef<HTMLDivElement>(null);
  const shown = toasts.length > 0;
  useLayoutEffect(() => {
    const region = regionRef.current;
    if (!shown || !region) return;
    const place = () => {
      const right = window.innerWidth - STACK_RIGHT;
      const marked = [...document.querySelectorAll<HTMLElement>("[data-keep-clear]")].map((element) => element.getBoundingClientRect());
      region.style.setProperty("--toast-bottom", `${keepClearBottom({ left: right - STACK_WIDTH, right }, window.innerHeight, marked)}px`);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [shown, toasts]);
  // The region stays mounted (empty, zero-sized) so assistive technology is
  // already observing it when a toast arrives; errors interrupt as alerts.
  return (
    <div ref={regionRef} className="toast-container" role="region" aria-label="Notifications" aria-live="polite" aria-relevant="additions">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.variant}`} role={t.variant === "error" ? "alert" : "status"}>
          <div className="toast-body">
            <div className="toast-title">{t.title}</div>
            {t.message ? <div className="toast-msg">{t.message}</div> : null}
          </div>
          {t.action || t.actions?.length ? (
            <div className="toast-actions">
              {[...(t.action ? [t.action] : []), ...(t.actions || [])].map((action) => (
                <button
                  key={action.label}
                  type="button"
                  className="toast-action"
                  onClick={() => {
                    action.onClick();
                    dismissToast(t.id);
                  }}
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}
          <button
            type="button"
            className="toast-close"
            aria-label="Dismiss"
            onClick={() => dismissToast(t.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
