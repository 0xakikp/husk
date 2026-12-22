import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { isGlyphDevSandbox } from "../devProfile";
import { getPrefs } from "../settings/preferences";
import { pushClip } from "./store";

type ClipboardSignal = { changeCount: number | null; private: boolean };

/** Reads only pasteboard type names and the change counter, never contents.
 *  The Glyph Dev sandbox has its own clipboard, so it never consults the
 *  operator's real pasteboard. */
async function readSignal(): Promise<ClipboardSignal | null> {
  if (isGlyphDevSandbox()) return null;
  try { return await invoke<ClipboardSignal>("clipboard_signal"); } catch { return null; }
}

/** One poll. Exported for tests. `last` carries the previous change count. */
export async function pollClipboard(last: { changeCount: number | null }): Promise<void> {
  if (getPrefs().clipboardHistory === "off") return;
  const signal = await readSignal();
  if (signal?.changeCount != null) {
    if (signal.changeCount === last.changeCount) return;
    last.changeCount = signal.changeCount;
    // Password managers mark secrets as concealed or transient: never read them.
    if (signal.private) return;
  }
  const text = await readText();
  if (text) pushClip(text);
}

/** Poll the system clipboard and record new text into the history. */
export function useClipboardListener(): void {
  useEffect(() => {
    let alive = true;
    const last = { changeCount: null as number | null };
    const tick = async () => {
      try {
        if (alive) await pollClipboard(last);
      } catch {
        // clipboard unavailable / empty / non-text
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 1500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
}
