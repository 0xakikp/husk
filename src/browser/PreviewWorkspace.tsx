import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { PersistentEditor } from "../shell/PersistentEditor";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { BrowserPanel, type OverlayRect, type SurfacePlacement } from "./BrowserPanel";
import { setSidePreviewShowing, type Preview, type PreviewSource } from "./previewStore";
import "./PreviewWorkspace.css";

/**
 * Where previews show: the active preview tab fills the workspace, one
 * preview can sit beside the terminal or editor, and the rest wait parked
 * (mounted, page kept, nothing drawn). Each preview's surface lives in a
 * stable host that moves between those places (PersistentEditor, as the
 * editor does), so moving a preview never reloads its page.
 */

export const SIDE_WIDTH_KEY = "huskv2.previews.sideWidth";
export const SIDE_MIN = 300;
/** The workspace beside a preview keeps at least this much. */
export const MAIN_MIN = 360;

export function clampSideWidth(width: number, row: number): number {
  const max = Math.max(SIDE_MIN, row - MAIN_MIN);
  return Math.round(Math.min(max, Math.max(SIDE_MIN, Number.isFinite(width) ? width : 480)));
}

/** A row too narrow for both shows the preview in its tab instead. */
export const sideFits = (row: number) => row >= SIDE_MIN + MAIN_MIN;

function readSideWidth(): number {
  try {
    const value = Number(localStorage.getItem(SIDE_WIDTH_KEY));
    return Number.isFinite(value) && value > 0 ? value : 480;
  } catch {
    return 480;
  }
}

/** Glyph's own menus, popovers and dialogs: a native page never draws over them. */
const OVERLAY = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"], [data-radix-popper-content-wrapper]';
/** Notices: those that ask for a decision (an offer with a button, such as
 *  "Preview this?") or report a warning or error are never hidden under a page. A plain
 *  confirmation may be, rather than blank the page for its few seconds. */
const NOTICE = ".toast-container .toast";

/** Where Glyph's own overlays are now, in CSS pixels. */
export function readOverlays(): OverlayRect[] {
  const rects: OverlayRect[] = [];
  const add = (element: HTMLElement) => {
    if (element.closest(".browser-panel, [aria-hidden='true'], [hidden], [inert]")) return;
    const box = element.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    if (getComputedStyle(element).visibility === "hidden") return;
    rects.push({ left: box.left, top: box.top, right: box.right, bottom: box.bottom });
  };
  document.querySelectorAll<HTMLElement>(OVERLAY).forEach(add);
  document.querySelectorAll<HTMLElement>(NOTICE).forEach((notice) => {
    if (notice.matches(".toast-error, .toast-warning, :focus-within") || notice.querySelector(".toast-actions button, .toast-count, button.toast-detail")) add(notice);
  });
  return rects;
}

const sameRects = (a: readonly OverlayRect[], b: readonly OverlayRect[]) =>
  a.length === b.length && a.every((rect, index) => rect.left === b[index].left && rect.top === b[index].top && rect.right === b[index].right && rect.bottom === b[index].bottom);

/** Open overlays, checked when the document gains or loses one and a few
 *  times a second while a page is shown. */
export function useOverlayRects(active: boolean): readonly OverlayRect[] {
  const [rects, setRects] = useState<readonly OverlayRect[]>([]);
  useEffect(() => {
    if (!active) {
      setRects((previous) => (previous.length ? [] : previous));
      return;
    }
    let frame = 0;
    const check = () => {
      frame = 0;
      const next = readOverlays();
      setRects((previous) => (sameRects(previous, next) ? previous : next));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(check); };
    check();
    // Menus and dialogs are usually added to <body>; others are found by the timer.
    const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
    observer?.observe(document.body, { childList: true });
    const timer = setInterval(schedule, 250);
    return () => {
      observer?.disconnect();
      clearInterval(timer);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [active]);
  return rects;
}

function useElement(ref: RefObject<HTMLElement | null>): HTMLElement | null {
  const [element, setElement] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (ref.current !== element) setElement(ref.current);
  });
  return element;
}

export function PreviewWorkspace({
  previews,
  activeId,
  tabSlotRef,
  sideSlotRef,
  parkingRef,
  occluded,
  focusMode = false,
  uiZoom = 1,
  onOpenPreview,
  onClosePreview,
  onSideShowing,
}: {
  previews: readonly Preview[];
  /** The preview whose tab is active, when the workspace shows one. */
  activeId: string | null;
  tabSlotRef: RefObject<HTMLDivElement | null>;
  /** An empty element beside the workspace's layers; the side column goes in it. */
  sideSlotRef: RefObject<HTMLDivElement | null>;
  parkingRef: RefObject<HTMLDivElement | null>;
  occluded: boolean;
  focusMode?: boolean;
  uiZoom?: number;
  onOpenPreview: (source: PreviewSource, options?: { quick?: boolean }) => void;
  onClosePreview: (id: string) => void;
  /** Told whether a preview stands beside the workspace now. */
  onSideShowing?: (showing: boolean) => void;
}) {
  const sideSlot = useElement(sideSlotRef);
  const sideHostRef = useRef<HTMLDivElement>(null);
  const [row, setRow] = useState(0);
  const [width, setWidth] = useState(readSideWidth);
  const side = previews.find((preview) => preview.presentation === "side") ?? null;
  const sideShowing = !!side && !focusMode && sideFits(row);
  const overlays = useOverlayRects(!occluded && (activeId !== null || sideShowing));

  const sideShowingRef = useRef(onSideShowing);
  sideShowingRef.current = onSideShowing;
  useEffect(() => {
    setSidePreviewShowing(sideShowing);
    sideShowingRef.current?.(sideShowing);
    return () => {
      setSidePreviewShowing(false);
      sideShowingRef.current?.(false);
    };
  }, [sideShowing]);

  // The row beside which the side column sits.
  useLayoutEffect(() => {
    const parent = sideSlot?.parentElement;
    if (!parent) return;
    const measure = () => setRow(parent.getBoundingClientRect().width);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(parent);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [sideSlot]);

  const shownWidth = clampSideWidth(width, row);
  const persistWidth = (value: number) => {
    try { localStorage.setItem(SIDE_WIDTH_KEY, String(Math.round(value))); } catch { /* geometry only */ }
  };

  const placementOf = (preview: Preview): SurfacePlacement => {
    if (preview.presentation === "side" && sideShowing) return "side";
    return preview.id === activeId ? "tab" : "parked";
  };

  return (
    <>
      {sideSlot && side && sideShowing ? createPortal(
        <div className="preview-side" style={{ width: shownWidth }}>
          <div
            className="preview-side-seam husk-resize-seam husk-resize-seam-vertical"
            role="separator"
            tabIndex={0}
            aria-label="Resize preview"
            aria-orientation="vertical"
            aria-valuemin={SIDE_MIN}
            aria-valuemax={Math.max(SIDE_MIN, row - MAIN_MIN)}
            aria-valuenow={shownWidth}
            title="Drag or use arrow keys to resize the preview"
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              // The preview is on the right: moving the seam left widens it.
              const next = event.key === "Home" ? Math.max(SIDE_MIN, row - MAIN_MIN) : event.key === "End" ? SIDE_MIN
                : clampSideWidth(shownWidth + (event.key === "ArrowLeft" ? 24 : -24), row);
              setWidth(next);
              persistWidth(next);
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              const seam = event.currentTarget;
              seam.setPointerCapture?.(event.pointerId);
              const startX = event.clientX;
              const start = shownWidth;
              let final = start;
              const move = (moved: PointerEvent) => {
                final = clampSideWidth(start - (moved.clientX - startX), row);
                setWidth(final);
              };
              const up = () => {
                seam.removeEventListener("pointermove", move);
                seam.removeEventListener("pointerup", up);
                seam.removeEventListener("pointercancel", up);
                persistWidth(final);
              };
              seam.addEventListener("pointermove", move);
              seam.addEventListener("pointerup", up);
              seam.addEventListener("pointercancel", up);
            }}
          ><span className="husk-resize-grip" aria-hidden="true" /></div>
          <div ref={sideHostRef} className="preview-side-host" />
        </div>,
        sideSlot,
      ) : null}
      {previews.map((preview) => {
        const placement = placementOf(preview);
        const target = placement === "tab" ? tabSlotRef : placement === "side" ? sideHostRef : parkingRef;
        return (
          <PersistentEditor key={preview.id} targetRef={target}>
            <ErrorBoundary>
              <BrowserPanel
                preview={preview}
                placement={placement}
                occluded={occluded}
                overlays={overlays}
                uiZoom={uiZoom}
                onOpenPreview={onOpenPreview}
                onClose={() => onClosePreview(preview.id)}
              />
            </ErrorBoundary>
          </PersistentEditor>
        );
      })}
    </>
  );
}
