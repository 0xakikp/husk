import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Bug01Icon,
  Cancel01Icon,
  ComputerIcon,
  LayoutTwoColumnIcon,
  LinkSquare01Icon,
  PictureInPictureOnIcon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { homeDir } from "../fs";
import { serverForAddress, serverName, useAllPorts } from "../terminal/portStore";
import {
  browserConsole,
  browserFocusWindow,
  browserLocalCheck,
  browserResizeWindow,
  browserState,
  onBrowserBlocked,
  onBrowserLoad,
  onBrowserRestored,
  onBrowserTitle,
  type BlockedNotice,
  type BrowserRect,
  type ConsoleEntry,
  type OpenedPreview,
} from "./client";
import {
  addressForField,
  addressKind,
  externalTarget,
  fileUrlPath,
  localFileUrl,
  looksLocalPath,
  typedAddress,
} from "./address";
import { blockedNoticeText, isQuietRefusal } from "./notices";
import { PreviewNative, errorText, type NativeWant } from "./previewNative";
import { keysBelongElsewhere, previewShortcut, withShortcut } from "./previewShortcuts";
import {
  notePreviewPage,
  onPreviewAttention,
  openPreview,
  setPresentation,
  setViewport,
  type Preview,
  type PreviewSource,
  type ViewportPreset,
} from "./previewStore";
import { PreviewStart } from "./PreviewStart";
import { PRESETS, PRESET_ORDER, clampSize, fitViewport, presetViewport, viewportLabel, viewportSize } from "./viewport";
import "./BrowserPanel.css";

export type SurfacePlacement = "tab" | "side" | "parked";
export type OverlayRect = { left: number; top: number; right: number; bottom: number };

/** Pages are never shown under Glyph's own menus and dialogs: a native page
 *  draws above the interface, so it hides while one overlaps it. */
export function overlapsAny(frame: OverlayRect | null, overlays: readonly OverlayRect[]): boolean {
  if (!frame) return false;
  return overlays.some((rect) => rect.left < frame.right && rect.right > frame.left && rect.top < frame.bottom && rect.bottom > frame.top);
}

const CONSOLE_LIMIT = 500;

/** A console line: the page's own, or Glyph's note of something it refused. */
type PanelEntry = ConsoleEntry & { glyph?: boolean };
/** A navigation that never committed, after this long, did not reach its server. */
const NO_ANSWER_MS = 900;

type Pending = { url: string; at: number; committed: boolean };

function sourceAddress(source: PreviewSource): string | null {
  if (source.kind === "web") return source.url;
  if (source.kind === "local") return localFileUrl(source.path);
  return null;
}

function hostOf(value: string): string {
  try {
    return new URL(value).host || value;
  } catch {
    return value;
  }
}

/** The display URL the native side reports, compared without a lone `/`. */
const sameAddress = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.replace(/\/$/, "") === b.replace(/\/$/, "");

/**
 * One preview: CORE chrome over a native page.
 *
 * The page is a native child webview with no access to Glyph (browser.rs);
 * this component owns the chrome, the start page, notices and errors, and
 * tells the native side where the page goes. It stays mounted while its tab
 * is in the background, beside the workspace or in its own window, so moving
 * it never reloads the page.
 */
export function BrowserPanel({
  preview,
  placement,
  occluded,
  overlays = [],
  uiZoom = 1,
  onOpenPreview,
  onClose,
}: {
  preview: Preview;
  placement: SurfacePlacement;
  /** A Glyph surface covers the workspace (Command Center, Welcome, …). */
  occluded: boolean;
  /** Open menus and dialogs, in Glyph's CSS pixels. */
  overlays?: readonly OverlayRect[];
  /** Glyph's own zoom (⌘+ / ⌘−): CSS pixels to native points. */
  uiZoom?: number;
  onOpenPreview: (source: PreviewSource, options?: { quick?: boolean }) => void;
  onClose: () => void;
}) {
  const id = preview.id;
  const surfaceRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const address = sourceAddress(preview.source);
  const mode = preview.source.kind === "start" ? null : preview.source.kind;
  const inWindow = preview.presentation === "window";

  const [url, setUrl] = useState<string | null>(address);
  const [input, setInput] = useState(addressForField(address));
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState({ back: false, forward: false, known: false });
  const [failure, setFailure] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [unreachable, setUnreachable] = useState<string | null>(null);
  const [notice, setNotice] = useState<BlockedNotice | null>(null);
  const [credentialsRemoved, setCredentialsRemoved] = useState(false);
  const [local, setLocal] = useState<OpenedPreview["local"]>(null);
  const [created, setCreated] = useState(false);
  const [viewportOpen, setViewportOpen] = useState(preview.viewport.preset !== "fill");
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [entries, setEntries] = useState<PanelEntry[]>([]);
  const [dropped, setDropped] = useState(0);
  const [area, setArea] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;

  const accept = useCallback((opened: OpenedPreview) => {
    setUrl(opened.url);
    if (!editingRef.current) setInput(addressForField(opened.url));
    setCredentialsRemoved(opened.removedCredentials);
    setLocal(opened.local);
    setCreated(true);
    setFailure(null);
    pendingRef.current = { url: opened.url, at: Date.now(), committed: false };
    setLoading(true);
    notePreviewPage(id, { url: opened.url });
  }, [id]);

  /* Diagnostics: what Glyph refused or could not do, listed with the page's
     own messages (and, unlike them, never counted as the page's errors). */
  const diagnose = useCallback((text: string, level: ConsoleEntry["level"] = "warn") => {
    setEntries((previous) => [...previous, { level, text, at: Date.now(), glyph: true }].slice(-CONSOLE_LIMIT));
  }, []);

  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  const diagnoseRef = useRef(diagnose);
  diagnoseRef.current = diagnose;
  const [native] = useState(() => new PreviewNative(id, {
    opened: (opened) => acceptRef.current(opened),
    failed: (message, page) => {
      pendingRef.current = null;
      setLoading(false);
      diagnoseRef.current(message);
      // With a page still open, the refusal is a notice above it; with none,
      // the page area explains.
      if (page) setRefusal(message);
      else setFailure(message);
    },
  }));
  useEffect(() => () => { void native.dispose(); }, [native]);

  // A new address from outside (a tab reopened, a server chosen): show it.
  useEffect(() => {
    setUrl(address);
    if (!editingRef.current) setInput(addressForField(address));
    setFailure(null);
    setRefusal(null);
    setUnreachable(null);
    setNotice(null);
    // Only a requested address resets the field, not the page reporting where it went.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview.sourceVersion]);

  // Native events carry a label; only this preview's page counts.
  useEffect(() => {
    const listeners = [
      onBrowserLoad((label, next, phase) => {
        // A local preview starts from about:blank before its file loads.
        if (!native.owns(label) || next === "about:blank") return;
        setUrl(next);
        if (!editingRef.current) setInput(addressForField(next));
        setUnreachable(null);
        if (pendingRef.current) pendingRef.current.committed = true;
        setLoading(phase === "started");
        notePreviewPage(id, { url: next });
      }),
      onBrowserTitle((label, title) => {
        if (native.owns(label) && title) notePreviewPage(id, { title });
      }),
      onBrowserBlocked((next) => {
        if (!native.owns(next.label)) return;
        // A refused navigation is explained by its notice, not as a failure.
        pendingRef.current = null;
        const quiet = isQuietRefusal(next);
        diagnose(blockedNoticeText(next), quiet ? "info" : "warn");
        if (quiet) return;
        setNotice(next);
      }),
      onBrowserRestored((label) => {
        if (!native.owns(label)) return;
        native.restoredByWindow();
        setPresentation(id, "tab");
      }),
    ];
    return () => {
      void Promise.all(listeners).then((unlisten) => unlisten.forEach((stop) => stop()));
    };
  }, [diagnose, id, native]);

  // The page area, measured while it can be seen.
  const shown = placement !== "parked";
  const measure = useCallback(() => {
    const element = areaRef.current;
    if (!element) return;
    const bounds = element.getBoundingClientRect();
    const next = bounds.width < 2 || bounds.height < 2 ? null : { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
    setArea((previous) => (
      previous && next && previous.x === next.x && previous.y === next.y && previous.width === next.width && previous.height === next.height
        ? previous
        : next
    ));
  }, []);
  useLayoutEffect(() => {
    if (!shown) return;
    measure();
    // Position can change without a resize (a neighbouring panel moves), so
    // compare while shown; native code is called only when something changed.
    const timer = setInterval(measure, 150);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (areaRef.current) observer?.observe(areaRef.current);
    window.addEventListener("resize", measure);
    return () => {
      clearInterval(timer);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, shown, consoleOpen, viewportOpen]);

  const frame = useMemo(() => (area ? fitViewport(area, preview.viewport, uiZoom) : null), [area, preview.viewport, uiZoom]);
  const frameRect: OverlayRect | null = area && frame
    ? { left: area.x + frame.x, top: area.y + frame.y, right: area.x + frame.x + frame.width, bottom: area.y + frame.y + frame.height }
    : null;
  const covered = overlapsAny(frameRect, overlays);
  const pageVisible = shown && !inWindow && !occluded && !covered && !!address && !failure && !unreachable && !!frame;
  const nativeRect: BrowserRect | null = area && frame
    ? { x: (area.x + frame.x) * uiZoom, y: (area.y + frame.y) * uiZoom, width: frame.width * uiZoom, height: frame.height * uiZoom }
    : null;
  const size = viewportSize(preview.viewport);

  const want: NativeWant = {
    address,
    mode,
    version: preview.sourceVersion,
    visible: pageVisible,
    rect: nativeRect,
    zoom: frame?.zoom ?? 1,
    window: inWindow
      ? { title: preview.title, width: size?.width ?? Math.round(area?.width ?? 1024), height: size?.height ?? Math.round(area?.height ?? 768) }
      : null,
  };
  const wantKey = JSON.stringify(want);
  useEffect(() => {
    void native.sync(JSON.parse(wantKey) as NativeWant);
  }, [native, wantKey]);

  // A chosen size resizes a preview's own window; its page stays at 100%.
  const windowSize = inWindow && size ? `${size.width}x${size.height}` : "";
  useEffect(() => {
    const label = native.label;
    if (!windowSize || !label || !native.detached) return;
    const [width, height] = windowSize.split("x").map(Number);
    void browserResizeWindow(label, width, height).catch(() => undefined);
  }, [native, windowSize, created]);

  // History, loading and single-page-app address changes, while the page is
  // in view or in its own window.
  const polling = created && !!address && (pageVisible || inWindow);
  useEffect(() => {
    if (!polling) return;
    let stopped = false;
    const poll = async () => {
      const label = native.label;
      if (!label) return;
      try {
        const state = await browserState(label);
        if (stopped || native.label !== label) return;
        setHistory({ back: state.canGoBack, forward: state.canGoForward, known: state.known });
        if (state.known) setLoading(state.loading);
        if (state.url && /^(https?|file):/.test(state.url)) {
          setUrl(state.url);
          if (!editingRef.current) setInput(addressForField(state.url));
          notePreviewPage(id, { url: state.url });
        }
        const pending = pendingRef.current;
        if (pending && !pending.committed && state.known && !state.loading && Date.now() - pending.at > NO_ANSWER_MS) {
          pendingRef.current = null;
          if (!sameAddress(state.url, pending.url)) {
            setUnreachable(pending.url);
            diagnose(`Nothing loaded from ${hostOf(pending.url)}: no answer, a name that did not resolve, or a refused or insecure connection.`);
          }
        } else if (pending && (pending.committed || sameAddress(state.url, pending.url)) && !state.loading) {
          pendingRef.current = null;
        }
      } catch {
        /* the page closed under the poll; the next create owns it */
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [diagnose, id, native, polling]);

  // Console output, read while the page is in view. Kept in this window's
  // memory only: never stored, and never sent anywhere.
  useEffect(() => {
    if (!polling) return;
    let stopped = false;
    const drain = async () => {
      const label = native.label;
      if (!label) return;
      try {
        const next = await browserConsole(label);
        if (stopped || native.label !== label || (!next.entries.length && !next.dropped)) return;
        setEntries((previous) => [...previous, ...next.entries].slice(-CONSOLE_LIMIT));
        setDropped((previous) => previous + next.dropped);
      } catch {
        /* nothing to read */
      }
    };
    void drain();
    const timer = setInterval(() => void drain(), 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [native, polling]);

  const navigate = useCallback(async (text: string) => {
    const value = text.trim();
    if (!value) return;
    setEditing(false);
    setNotice(null);
    setFailure(null);
    setRefusal(null);
    setUnreachable(null);
    if (looksLocalPath(value)) {
      let path = /^file:/i.test(value) ? fileUrlPath(value) : value;
      if (path && (path === "~" || path.startsWith("~/"))) {
        const home = await homeDir().catch(() => "");
        path = home ? `${home.replace(/\/+$/, "")}${path.slice(1)}` : null;
      }
      if (!path) {
        setRefusal("That file address is not valid.");
        return;
      }
      try {
        const opened = await browserLocalCheck(path);
        const checked = fileUrlPath(opened.url);
        if (checked) openPreview({ kind: "local", path: checked }, { into: id });
      } catch (error) {
        setRefusal(errorText(error));
      }
      return;
    }
    openPreview({ kind: "web", url: typedAddress(value) }, { into: id });
  }, [id]);

  const go = useCallback((action: "back" | "forward" | "reload" | "stop") => {
    if (action === "reload" && (failure || unreachable)) {
      setFailure(null);
      setUnreachable(null);
      void native.retry();
      return;
    }
    if (!native.label) return;
    if (action === "stop") setLoading(false);
    else {
      setUnreachable(null);
      pendingRef.current = action === "reload" && url ? { url, at: Date.now(), committed: false } : null;
      setLoading(true);
    }
    void native.go(action);
  }, [failure, native, unreachable, url]);

  const retry = useCallback(() => {
    setFailure(null);
    setUnreachable(null);
    void native.retry();
  }, [native]);

  /** Only http and https addresses, without credentials, reach the system. */
  const openExternal = useCallback(async (target: string | null = url) => {
    const external = externalTarget(target);
    if (!external) {
      setRefusal("Only web addresses open in the system browser.");
      return;
    }
    try {
      await openUrl(external);
    } catch (error) {
      setRefusal(errorText(error));
    }
  }, [url]);

  const pickFile = useCallback(async () => {
    try {
      const chosen = await openFileDialog({
        multiple: false,
        directory: false,
        title: "Choose a page to preview",
        filters: [{ name: "Web pages and images", extensions: ["html", "htm", "xhtml", "svg", "png", "jpg", "jpeg", "gif", "webp", "avif", "pdf", "txt"] }],
      });
      if (typeof chosen === "string") await navigate(chosen);
    } catch (error) {
      setRefusal(errorText(error));
    }
  }, [navigate]);

  // Keyboard shortcuts, for the preview that has the workspace's attention.
  useEffect(() => {
    if (placement === "parked") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const surface = surfaceRef.current;
      const inside = !!surface && event.target instanceof Node && surface.contains(event.target);
      if (placement === "side" && !inside) return;
      if (keysBelongElsewhere(event.target, surface)) return;
      const shortcut = previewShortcut(event);
      if (!shortcut) return;
      // In the address field, ⌘[ and ⌘] belong to the text.
      if ((shortcut === "back" || shortcut === "forward") && event.target === inputRef.current) return;
      event.preventDefault();
      if (shortcut === "location") {
        inputRef.current?.focus();
        inputRef.current?.select();
      } else if (shortcut === "reload") go("reload");
      else if (shortcut === "stop") go("stop");
      else go(shortcut);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, placement]);

  // Chosen from its tab while beside the workspace: take the keyboard.
  useEffect(() => onPreviewAttention((target) => {
    if (target !== id) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }), [id]);

  const detected = useAllPorts();
  const kind = addressKind(url);
  const server = kind.kind === "local-server" ? serverForAddress(url ?? "", detected) : null;
  const badge = kind.kind === "local-server" ? (server ? serverName(server.command) ?? "Local server" : "Local server")
    : kind.kind === "file" ? "Local file" : null;
  const phase = !address ? "start" : failure || unreachable ? "error" : !created ? "connecting" : loading ? "loading" : "ready";
  /* What a refused window or link can open as a preview of its own: a web
     address (a blocked window, or a link that would take a local preview
     onto the web), or a file inside this local preview's folder (never one
     outside it). Only a click opens it. */
  const popupPath = notice?.reason === "popup" ? fileUrlPath(notice.url) : null;
  // The folder this local preview may read: its chosen file's, as checked natively
  // (the folder Glyph shows may be written with ~).
  const scope = preview.source.kind === "local" ? preview.source.path.replace(/\/[^/]*$/, "") : null;
  const popupTarget: PreviewSource | null = !notice || (notice.reason !== "popup" && notice.reason !== "leaves-local") ? null
    : /^https?:/.test(notice.url) ? { kind: "web", url: notice.url }
      : popupPath && scope && popupPath.startsWith(`${scope}/`) ? { kind: "local", path: popupPath }
        : null;
  const errors = entries.filter((entry) => !entry.glyph && entry.level === "error").length;
  const warnings = entries.filter((entry) => !entry.glyph && entry.level === "warn").length;
  const noticeText = notice ? blockedNoticeText(notice) : null;
  const unreachableText = unreachable
    ? `Nothing loaded from ${hostOf(unreachable)}. The server may not be running, the name may not resolve, or the connection was refused or not secure.`
    : null;

  const choosePreset = (preset: ViewportPreset) => {
    setViewport(id, presetViewport(preset, preset === "custom" ? (size ?? { width: preview.viewport.width, height: preview.viewport.height }) : preview.viewport));
  };

  return (
    <div ref={surfaceRef} className="browser-panel" data-placement={placement} data-preview-id={id}>
      <header className="browser-chrome">
        <div className="browser-nav-group" role="group" aria-label="Navigation">
          <button type="button" className="browser-icon-button" title={withShortcut("Back", "back")} aria-label="Back"
            disabled={!created || (history.known && !history.back)} onClick={() => go("back")}>
            <HugeiconsIcon icon={ArrowLeft01Icon} size={14} strokeWidth={1.75} />
          </button>
          <button type="button" className="browser-icon-button" title={withShortcut("Forward", "forward")} aria-label="Forward"
            disabled={!created || (history.known && !history.forward)} onClick={() => go("forward")}>
            <HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={1.75} />
          </button>
          {loading && phase === "loading" ? (
            <button type="button" className="browser-icon-button is-loading" title={withShortcut("Stop loading", "stop")} aria-label="Stop loading" onClick={() => go("stop")}>
              <HugeiconsIcon icon={Cancel01Icon} size={13} strokeWidth={1.75} />
            </button>
          ) : (
            <button type="button" className="browser-icon-button" title={withShortcut("Reload", "reload")} aria-label="Reload" disabled={!address} onClick={() => go("reload")}>
              <HugeiconsIcon icon={RefreshIcon} size={13} strokeWidth={1.75} />
            </button>
          )}
        </div>
        <form className="browser-location" data-field="" role="search" onSubmit={(event) => { event.preventDefault(); void navigate(input); }}>
          <span className={`browser-location-dot is-${phase}`} aria-hidden="true" />
          {badge ? <span className="browser-location-badge" title={server ? `Started by ${server.command}` : badge}>{badge}</span> : null}
          <input
            ref={inputRef}
            value={input}
            onChange={(event) => { setInput(event.target.value); setEditing(true); }}
            onFocus={(event) => {
              if (url && !editingRef.current) setInput(kind.kind === "file" ? addressForField(url) : url);
              const field = event.currentTarget;
              requestAnimationFrame(() => field.select());
            }}
            onBlur={() => { if (!editingRef.current) setInput(addressForField(url)); }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                setEditing(false);
                setInput(addressForField(url));
                event.currentTarget.blur();
              }
            }}
            placeholder="Enter an address, such as localhost:5173"
            aria-label="Address"
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
          />
        </form>
        <div className="browser-action-group" role="group" aria-label="Preview">
          <button type="button" className="browser-icon-button" aria-label="Viewport size" aria-pressed={viewportOpen}
            title={size ? `Viewport size: ${viewportLabel(preview.viewport)}` : "Viewport size"} onClick={() => setViewportOpen((open) => !open)}>
            <HugeiconsIcon icon={ComputerIcon} size={14} strokeWidth={1.75} />
            {size ? <span className="browser-button-note">{size.width}</span> : null}
          </button>
          <button type="button" className="browser-icon-button" aria-label="Console" aria-pressed={consoleOpen}
            title={errors ? `Console: ${errors} ${errors === 1 ? "error" : "errors"}` : "Console"} onClick={() => setConsoleOpen((open) => !open)}>
            <HugeiconsIcon icon={Bug01Icon} size={14} strokeWidth={1.75} />
            {errors ? <span className="browser-button-count" data-level="error">{errors > 99 ? "99+" : errors}</span> : null}
          </button>
          <button type="button" className="browser-icon-button" aria-label={preview.presentation === "side" ? "Back to its tab" : "Show beside the workspace"}
            aria-pressed={preview.presentation === "side"}
            title={preview.presentation === "side" ? "Back to its tab" : "Show beside the terminal or editor"}
            onClick={() => setPresentation(id, preview.presentation === "side" ? "tab" : "side")}>
            <HugeiconsIcon icon={LayoutTwoColumnIcon} size={14} strokeWidth={1.75} />
          </button>
          <button type="button" className="browser-icon-button" aria-label={inWindow ? "Return to its tab" : "Open in its own window"}
            aria-pressed={inWindow} disabled={!address}
            title={inWindow ? "Return to its tab" : "Open in its own window"}
            onClick={() => setPresentation(id, inWindow ? "tab" : "window")}>
            <HugeiconsIcon icon={PictureInPictureOnIcon} size={14} strokeWidth={1.75} />
          </button>
          <button type="button" className="browser-icon-button" aria-label="Open in system browser" title="Open in system browser"
            disabled={!externalTarget(url)} onClick={() => void openExternal()}>
            <HugeiconsIcon icon={LinkSquare01Icon} size={13} strokeWidth={1.75} />
          </button>
          {placement === "side" ? (
            <button type="button" className="browser-icon-button is-close" aria-label={`Close ${preview.title}`} title="Close preview" onClick={onClose}>
              <HugeiconsIcon icon={Cancel01Icon} size={13} strokeWidth={1.75} />
            </button>
          ) : null}
        </div>
        <span className={`browser-load-indicator is-${phase}`} aria-hidden="true" />
      </header>

      {viewportOpen ? (
        <div className="browser-viewport-bar" role="group" aria-label="Viewport size">
          <div className="browser-segmented" role="radiogroup" aria-label="Viewport presets">
            {PRESET_ORDER.map((preset) => (
              <button key={preset} type="button" role="radio" aria-checked={preview.viewport.preset === preset}
                onClick={() => choosePreset(preset)}>
                {preset === "fill" ? "Fill" : preset === "custom" ? "Custom" : PRESETS[preset].label}
              </button>
            ))}
          </div>
          {preview.viewport.preset === "custom" ? <CustomSize viewport={preview.viewport} onChange={(width, height) => setViewport(id, { preset: "custom", ...clampSize(width, height) })} /> : null}
          <span className="browser-viewport-note">
            {size
              ? `${frame?.cropped
                ? `${size.width} × ${size.height} does not fit here even at ${Math.round(frame.zoom * 100)}%, so the page lays out smaller than that`
                : `${size.width} × ${size.height}${frame?.scaled ? `, shown at ${Math.round(frame.zoom * 100)}%` : ""}`}. Viewport size only: the user agent, touch and pixel ratio stay this Mac’s.`
              : "The page fills the preview."}
          </span>
        </div>
      ) : null}

      {noticeText && !failure ? (
        <div className="browser-alert" role="status">
          <span>{notice?.reason === "popup" ? "Blocked window" : notice?.reason === "download" ? "No download" : "Blocked"}</span>
          <p>{noticeText}</p>
          {notice?.reason === "popup" && /^https?:/.test(notice.url) && mode === "web" ? <button type="button" onClick={() => void navigate(notice.url)}>open here</button> : null}
          {popupTarget ? (
            <button type="button" onClick={() => {
              onOpenPreview(popupTarget);
              setNotice(null);
            }}>open as new preview</button>
          ) : null}
          {notice && externalTarget(notice.url) && (notice.reason === "popup" || notice.reason === "download") ? <button type="button" onClick={() => void openExternal(notice.url)}>open in system browser ↗</button> : null}
          <button type="button" onClick={() => setNotice(null)}>dismiss</button>
        </div>
      ) : null}

      {refusal && !failure ? (
        <div className="browser-alert" role="alert">
          <span>Not opened</span>
          <p>{refusal}</p>
          <button type="button" onClick={() => setRefusal(null)}>dismiss</button>
        </div>
      ) : null}

      {credentialsRemoved && !failure && !noticeText && !refusal ? (
        <div className="browser-alert" role="status">
          <span>Address</span>
          <p>Glyph removed the user name and password from that address. Previews never load, show or keep them.</p>
          <button type="button" onClick={() => setCredentialsRemoved(false)}>dismiss</button>
        </div>
      ) : null}

      {local && !failure ? (
        <div className="browser-scope" role="note">
          <span>Local file</span>
          <p>Reads only the files in {local.folder}. Links that leave that folder are blocked.</p>
        </div>
      ) : null}

      <div ref={areaRef} className="browser-viewport" data-sized={size ? "" : undefined}>
        {frame && size && !inWindow && address && !failure && !unreachable ? (
          <div className="browser-frame" aria-hidden="true" style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }} />
        ) : null}
        {!address ? <PreviewStart onOpen={(source) => openPreview(source, { into: id })} onPickFile={() => void pickFile()} /> : null}
        {address && !created && !failure && !inWindow ? <div className="browser-placeholder" aria-live="polite"><span /><p>Opening preview…</p></div> : null}
        {inWindow && !failure ? (
          <div className="browser-window-note" role="status">
            <p>{preview.title} is showing in its own window.</p>
            <div>
              <button type="button" onClick={() => { if (native.label) void browserFocusWindow(native.label).catch(() => undefined); }}>Show window</button>
              <button type="button" onClick={() => setPresentation(id, "tab")}>Return to tab</button>
            </div>
          </div>
        ) : null}
        {failure || unreachableText ? (
          <div className="browser-error" role="alert">
            <span>{failure ? "Preview needs attention" : "Page did not load"}</span>
            <p>{failure ?? unreachableText}</p>
            <div>
              <button type="button" onClick={retry}>Try again</button>
              {externalTarget(unreachable ?? url) ? <button type="button" onClick={() => void openExternal(unreachable ?? url)}>Open in system browser ↗</button> : null}
            </div>
          </div>
        ) : null}
        {covered && pageVisible === false && shown && !inWindow && address && !failure && !unreachable ? (
          <div className="browser-placeholder" aria-hidden="true"><p>The page is hidden while a Glyph menu, dialog or notice is over it.</p></div>
        ) : null}
      </div>

      {consoleOpen ? (
        <section className="browser-console" aria-label="Console">
          <header>
            <span>Console</span>
            <span className="browser-console-counts">{errors} {errors === 1 ? "error" : "errors"} · {warnings} {warnings === 1 ? "warning" : "warnings"}{dropped ? ` · ${dropped} not kept` : ""}</span>
            <button type="button" onClick={() => { setEntries([]); setDropped(0); }}>clear</button>
          </header>
          <p className="browser-console-note">The page’s own messages, and what Glyph refused. They stay in this window and are never sent anywhere.</p>
          <ol>
            {entries.length ? entries.map((entry, index) => (
              <li key={`${entry.at}-${index}`} data-level={entry.level} data-source={entry.glyph ? "glyph" : "page"}>
                <span className="browser-console-level">{entry.glyph ? "glyph" : entry.level}</span>
                <span className="browser-console-text">{entry.text}</span>
              </li>
            )) : <li className="browser-console-empty">No messages yet.</li>}
          </ol>
        </section>
      ) : null}
    </div>
  );
}

/** Width and height a person types; applied on Enter or leaving the field.
 *  Enter is handled on each field: a form of two text fields and no submit
 *  button is never submitted by Enter. */
function CustomSize({ viewport, onChange }: { viewport: { width: number; height: number }; onChange: (width: number, height: number) => void }) {
  const [width, setWidth] = useState(String(viewport.width));
  const [height, setHeight] = useState(String(viewport.height));
  useEffect(() => { setWidth(String(viewport.width)); setHeight(String(viewport.height)); }, [viewport.width, viewport.height]);
  const apply = () => onChange(Number(width), Number(height));
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    apply();
  };
  return (
    <form className="browser-custom-size" onSubmit={(event) => { event.preventDefault(); apply(); }}>
      <label><span className="sr-only">Width</span><input inputMode="numeric" aria-label="Viewport width" value={width} onChange={(event) => setWidth(event.target.value.replace(/[^\d]/g, ""))} onKeyDown={onKeyDown} onBlur={apply} /></label>
      <span aria-hidden="true">×</span>
      <label><span className="sr-only">Height</span><input inputMode="numeric" aria-label="Viewport height" value={height} onChange={(event) => setHeight(event.target.value.replace(/[^\d]/g, ""))} onKeyDown={onKeyDown} onBlur={apply} /></label>
    </form>
  );
}
