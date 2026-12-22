import { useLayoutEffect, useRef } from "react";

/** Keep custom (non-Radix) menus reachable even near a window edge. */
export function useMenuPosition(anchor: { x: number; y: number } | null) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!anchor || !menu) return;
    const place = () => {
      menu.style.maxHeight = "calc(100dvh - 16px)";
      menu.style.maxWidth = "calc(100vw - 16px)";
      menu.style.overflowY = "auto";
      menu.style.left = Math.max(8, Math.min(anchor.x, window.innerWidth - menu.offsetWidth - 8)) + "px";
      menu.style.top = Math.max(8, Math.min(anchor.y, window.innerHeight - menu.offsetHeight - 8)) + "px";
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(menu);
    window.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [anchor]);
  return ref;
}
