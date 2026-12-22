import React, { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "@xterm/xterm/css/xterm.css";
import "../../src/styles/fonts.css";
import "virtual:reference.css";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { validatePreferences } from "../../src/settings/preferences";
import { buildTermOptions } from "virtual:production-terminal";

export let profile: "core" | "legacy" | "reference";
let options: import("@xterm/xterm").ITerminalOptions;
export async function configure() {
  profile = await invoke("profile");
  const prefs = validatePreferences(await invoke("appearance"));
  options = profile === "legacy" ? legacyOptions : buildTermOptions(prefs);
  if (profile !== "legacy") await getCurrentWebview().setZoom(prefs.zoomLevel);
  document.documentElement.dataset.profile = profile;
  await Promise.all(
    ["normal", "bold"].map((weight) =>
      document.fonts.load(
        `${weight} ${options.fontSize}px ${options.fontFamily}`,
      ),
    ),
  );
}

const legacyOptions = {
  fontFamily: "JetBrains Mono, monospace",
  fontSize: 14,
  lineHeight: 1.4,
  cursorBlink: true,
  scrollback: 15000,
  theme: {
    background: "#101213",
    foreground: "#e2e7e6",
    cyan: "#91c9eb",
    green: "#9cd8b4",
    yellow: "#edc58e",
    cursor: "#bbe4cd",
    selectionBackground: "#415554",
  },
};

type Run = {
  marker: import("@xterm/xterm").IMarker;
  sequence: number;
  exit?: number;
};
export function RunOutline({ pane }: { pane: number }) {
  const [, update] = useState(0);
  useEffect(() => {
    const refresh = () => update((v) => v + 1);
    window.addEventListener("glyph-outline", refresh);
    return () => window.removeEventListener("glyph-outline", refresh);
  }, []);
  const shell = shells.get(pane);
  const retained =
    shell?.runs
      .filter((r) => !r.marker.isDisposed)
      .slice(-6)
      .reverse() ?? [];
  return (
    <>
      <h3>Recent commands</h3>
      {!retained.length && <p>No retained command markers.</p>}
      {retained.map((run) => (
        <button
          key={run.sequence}
          data-run={run.sequence}
          onClick={() => {
            if (shell && !run.marker.isDisposed) {
              shell.term.scrollToLine(run.marker.line);
              shell.term.focus();
            }
          }}
        >
          Run {run.sequence}
          <span>
            {run.exit === undefined ? "No result" : "Exit " + run.exit}
          </span>
        </button>
      ))}
    </>
  );
}
export const shells = new Map<
  number,
  {
    term: Terminal;
    id: number;
    fit: () => void;
    input: (s: string) => void;
    runs: Run[];
  }
>();
export const cleanup = () =>
  Promise.all(
    [...shells.values()].map((s) =>
      invoke("pty_kill", { id: s.id }).catch(() => {}),
    ),
  );

export function Shell({
  index,
  visible,
  focused,
  compact,
  focus,
}: {
  index: number;
  visible: boolean;
  focused: boolean;
  compact: boolean;
  focus: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState("Starting local shell…");
  useEffect(() => {
    const el = box.current!;
    let disposed = false,
      id: number | undefined,
      pending = 0;
    const close: Array<() => void> = [];
    const term = new Terminal(options);
    const addon = new FitAddon();
    term.loadAddon(addon);
    term.open(el);
    // For navigation only. Shell markers are not authorization or Task evidence.
    const runs: Run[] = [];
    let sequence = 0,
      current: Run | undefined;
    let refresh = 0;
    const changed = () => {
      if (disposed || refresh) return;
      refresh = requestAnimationFrame(() => {
        refresh = 0;
        window.dispatchEvent(new Event("glyph-outline"));
      });
    };
    const listener = term.parser.registerOscHandler(133, (data) => {
      if (term.buffer.active.type !== "normal") return false;
      if (data === "C") {
        const marker = term.registerMarker();
        if (marker) {
          current = { marker, sequence: ++sequence };
          marker.onDispose(changed);
          runs.push(current);
          if (runs.length > 40) runs.shift()?.marker.dispose();
          changed();
        }
      } else if (current && /^D;\d{1,3}$/.test(data)) {
        current.exit = Number(data.slice(2));
        current = undefined;
        changed();
      }
      return false;
    });
    close.push(() => {
      listener.dispose();
      cancelAnimationFrame(refresh);
    });
    const fail = (e: unknown) => {
      if (!disposed) setNotice(String(e));
    };
    const fit = () => {
      if (disposed || !el.clientWidth || !el.clientHeight) return;
      addon.fit();
    };
    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(fit);
    });
    resize.observe(el);
    // Background WebKit windows may suspend animation frames. Recheck on
    // window resize/focus, without continuously polling hidden panes.
    let settle = 0;
    const refit = () => {
      clearTimeout(settle);
      settle = window.setTimeout(fit, 100);
    };
    window.addEventListener("resize", refit);
    window.addEventListener("focus", refit);
    close.push(() => {
      window.removeEventListener("resize", refit);
      window.removeEventListener("focus", refit);
      clearTimeout(settle);
    });
    let writes = Promise.resolve();
    const input = (data: string) => {
      writes = writes
        .then(() => invoke<void>("pty_write", { id, data }))
        .catch(fail);
    };
    const bind = async () => {
      if (disposed) return;
      fit();
      id = await invoke<number>("pty_spawn", {
        cols: term.cols,
        rows: term.rows,
        cwd: null,
      });
      if (disposed) {
        await invoke("pty_kill", { id });
        return;
      }
      const watch = async <T,>(type: string, fn: (data: T) => void) => {
        const stop = await listen<T>("pty://" + type + "/" + id, (e) => {
          if (!disposed) fn(e.payload);
        });
        if (disposed) stop();
        else close.push(stop);
      };
      await watch<{ bytes: number[]; sequence: number }>(
        "data",
        ({ bytes, sequence }) => {
          term.write(Uint8Array.from(bytes), () => {
            if (!disposed)
              void invoke("pty_ack_output", { id, sequence }).catch(fail);
          });
        },
      );
      await watch("exit", () => setNotice("Shell closed · open a new tab"));
      if (disposed) return;
      await invoke("pty_attach", { id });
      if (disposed) return;
      term.onData(input);
      let resizing = Promise.resolve();
      term.onResize(({ cols, rows }) => {
        resizing = resizing
          .then(() => invoke<void>("pty_resize", { id, cols, rows }))
          .catch(fail);
      });
      await invoke("pty_resize", { id, cols: term.cols, rows: term.rows });
      if (disposed) return;
      shells.set(index, { term, id, fit, input, runs });
      setNotice("");
    };
    void bind().catch(fail);
    return () => {
      disposed = true;
      cancelAnimationFrame(pending);
      resize.disconnect();
      close.forEach((stop) => stop());
      shells.delete(index);
      term.dispose();
      if (id !== undefined) void invoke("pty_kill", { id }).catch(() => {});
    };
  }, [index]);
  useEffect(() => {
    const shell = shells.get(index);
    if (!shell || !visible) return;
    if (profile === "legacy")
      shell.term.options.lineHeight = compact ? 1.18 : 1.4;
    shell.fit();
    if (focused) shell.term.focus();
  }, [compact, visible, focused, index, notice]);
  return (
    <div
      className={profile === "reference" ? "shell terminal-host-wrap" : "shell"}
      style={{ background: options.theme?.background }}
      onMouseDown={focus}
    >
      <div
        ref={box}
        className={profile === "reference" ? "terminal-host" : "xbox"}
      />
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
