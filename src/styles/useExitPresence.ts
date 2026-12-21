import { useLayoutEffect, useState } from "react";
import { motionEnabled } from "./motion";

/** Keep only the visual shell alive during its exit; interaction follows `open`.
 * A timer also guarantees cleanup when CSS is unavailable or interrupted. */
export function useExitPresence(open: boolean): boolean {
  const [present, setPresent] = useState(open);
  const animate = motionEnabled();
  useLayoutEffect(() => {
    if (open || !animate) { setPresent(open); return; }
    if (!present) return;
    const timer = window.setTimeout(() => setPresent(false), 120);
    return () => window.clearTimeout(timer);
  }, [open, animate, present]);
  return open || (animate && present);
}
