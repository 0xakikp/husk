import { useCallback, useState } from "react";
import { clearClips } from "./store";

/** One confirmation for every "clear clipboard history" control (Settings,
 *  the ⌘⇧V panel, the toolbar dropdown): clearing deletes the encrypted file
 *  and any older plaintext copy, so it is never a single click. */
export const CLEAR_CLIPBOARD_QUESTION =
  "Clear clipboard history from this launch and from disk? This cannot be undone. Your system clipboard is not changed.";

export function useClearClipboardConfirm(onCleared?: () => void) {
  const [confirming, setConfirming] = useState(false);
  const ask = useCallback(() => setConfirming(true), []);
  const cancel = useCallback(() => setConfirming(false), []);
  const confirm = useCallback(() => {
    setConfirming(false);
    void clearClips().then(() => onCleared?.());
  }, [onCleared]);
  return { confirming, ask, cancel, confirm };
}
