import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

const pixels = (value: string) => Number.parseFloat(value) || 0;

function inputLayout(input: HTMLTextAreaElement, panel?: HTMLElement | null) {
  const width = input.getBoundingClientRect().width;
  if (!panel || panel.clientHeight <= 0) return { width, panelHeight: 0, chromeHeight: 0 };
  const style = getComputedStyle(panel);
  const children = Array.from(panel.children).filter((child): child is HTMLElement => {
    if (!(child instanceof HTMLElement)) return false;
    const style = getComputedStyle(child);
    return style.display !== "none" && style.position !== "absolute" && style.position !== "fixed";
  });
  const contentHeight = children.reduce((height, child) => {
    const style = getComputedStyle(child);
    return height + child.getBoundingClientRect().height + pixels(style.marginTop) + pixels(style.marginBottom);
  }, 0);
  const transcriptHeight = panel.querySelector(".composer-messages")?.getBoundingClientRect().height ?? 0;
  const chromeHeight = contentHeight - transcriptHeight - input.getBoundingClientRect().height
    + pixels(style.paddingTop) + pixels(style.paddingBottom) + pixels(style.rowGap) * Math.max(0, children.length - 1);
  return { width, panelHeight: panel.clientHeight, chromeHeight };
}

function inputHeightLimit(input: HTMLTextAreaElement, maxHeight: number, layout: ReturnType<typeof inputLayout>) {
  if (!layout.panelHeight) return maxHeight;
  const style = getComputedStyle(input);
  const extra = style.boxSizing === "border-box" ? 0
    : pixels(style.paddingTop) + pixels(style.paddingBottom) + pixels(style.borderTopWidth) + pixels(style.borderBottomWidth);
  // Leave two lines of transcript visible when space permits. The textarea
  // retains its minimum usable height even if the panel itself is tiny.
  return Math.min(maxHeight, Math.max(pixels(style.minHeight) || 42, layout.panelHeight - layout.chromeHeight - 48 - extra));
}

/** Reflow a draft after width/font changes, ignoring height-only observer
 * notifications caused by our own writes. No animation or terminal resize. */
export function useComposerInputSize(
  inputRef: RefObject<HTMLTextAreaElement | null>,
  input: string,
  open: boolean,
  maxHeight: number,
  fontSize: number,
  panelRef?: RefObject<HTMLDivElement | null>,
) {
  const resize = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    /* Measure the content alone: the stylesheet's min-height (the CORE focus
       expansion, 51 → 76 px in Carbon) stays the floor and is never baked
       into the inline height. Restoring the previous height before setting
       the target lets a CSS height transition grow the field smoothly; with
       motion off the transition is zero and this is the old instant resize. */
    const previous = input.style.height;
    input.style.transition = "none";
    input.style.minHeight = "0px";
    input.style.height = "auto";
    const height = input.scrollHeight;
    input.style.minHeight = "";
    const limit = inputHeightLimit(input, maxHeight, inputLayout(input, panelRef?.current));
    const target = `${Math.min(height, limit)}px`;
    if (previous && previous !== "auto") {
      input.style.height = previous;
      void input.offsetHeight;
    }
    input.style.transition = "";
    input.style.height = target;
    input.style.overflowY = height > limit ? "auto" : "hidden";
  }, [inputRef, maxHeight, panelRef]);

  useLayoutEffect(resize, [resize, input, open, fontSize]);
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!open || !input) return;
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", resize);
      return () => window.removeEventListener("resize", resize);
    }
    let layout = inputLayout(input, panelRef?.current);
    const observer = new ResizeObserver(() => {
      const next = inputLayout(input, panelRef?.current);
      if (Math.abs(next.width - layout.width) < .5 && Math.abs(next.panelHeight - layout.panelHeight) < .5
        && Math.abs(next.chromeHeight - layout.chromeHeight) < .5) return;
      layout = next;
      resize();
    });
    observer.observe(input);
    const panel = panelRef?.current;
    if (panel) {
      observer.observe(panel);
      // A header wrapping or an approval/context row appearing changes the
      // available space even when the outer pane dimensions stay the same.
      for (const child of Array.from(panel.children)) observer.observe(child);
    }
    return () => observer.disconnect();
  }, [inputRef, open, panelRef, resize]);
}

/** Distance from the end, in pixels, beyond which "Latest response" is offered. */
export const LATEST_RESPONSE_DISTANCE = 120;

export function useComposerTranscript(
  scrollRef: RefObject<HTMLDivElement | null>,
  sessionId: string,
  revision: unknown,
  busy: boolean,
  status: string | null,
  open: boolean,
) {
  const follow = useRef(true);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const followLatest = useCallback(() => {
    follow.current = true;
    setAwayFromLatest(false);
    const transcript = scrollRef.current;
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  }, [scrollRef]);
  const onScroll = useCallback(() => {
    const transcript = scrollRef.current;
    if (!transcript) return;
    const distance = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight;
    follow.current = distance < 40;
    /* Offer "Latest response" only when the reader is genuinely away. A few
       lines short of the end, the floating control would cover the newest
       reply it points to. */
    setAwayFromLatest(distance > LATEST_RESPONSE_DISTANCE);
  }, [scrollRef]);

  useLayoutEffect(() => {
    followLatest();
    // Code blocks and fonts can lay out after the first frame of a reopened
    // conversation; follow once more so it opens at the end.
    const frame = requestAnimationFrame(() => { if (follow.current) followLatest(); });
    return () => cancelAnimationFrame(frame);
  }, [followLatest, sessionId]);
  useLayoutEffect(() => {
    if (follow.current) followLatest();
  }, [followLatest, revision, busy, status, open]);
  useLayoutEffect(() => {
    const transcript = scrollRef.current;
    if (!open || !transcript || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      // Growing the draft or resizing the window should keep a following
      // reader at the end, but never move someone inspecting older output.
      if (follow.current) followLatest();
    });
    observer.observe(transcript);
    return () => observer.disconnect();
  }, [followLatest, open, scrollRef]);
  return { awayFromLatest, followLatest, onScroll };
}

export function shouldFoldComposerProse(text: string, full: boolean, streaming: boolean): boolean {
  return !full && !streaming && (text.length > 1_400 || text.split("\n").length > 14);
}

export function revealComposerOption(option: HTMLElement | null) {
  const list = option?.parentElement;
  if (!option || !list) return;
  if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
  else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) {
    list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
  }
}
