import { useEffect, useState } from "react";

export const COMPACT_WORKSPACE_QUERY = "(max-width: 860px)";

/** CSS viewport units also follow native webview zoom. No resize polling. */
export function useCompactWorkspace(): boolean {
  const [compact, setCompact] = useState(() => window.matchMedia(COMPACT_WORKSPACE_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(COMPACT_WORKSPACE_QUERY);
    const update = () => setCompact(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return compact;
}
