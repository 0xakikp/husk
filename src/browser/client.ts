import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * The main window's side of the native previews (src-tauri/src/browser.rs).
 * Every command takes a preview label the native side created; it refuses any
 * other webview. Pages never call these: previews have no app permissions.
 */

/** Logical-px rect of the placeholder div the native webview should cover. */
export type BrowserRect = { x: number; y: number; width: number; height: number };

/** What opened, as the native side checked and shows it. */
export type OpenedPreview = {
  url: string;
  local: { name: string; folder: string } | null;
  /** A `user:password@` part was removed before loading. */
  removedCredentials: boolean;
};

export type NavState = {
  url: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  /** False where history state is not available (buttons stay enabled). */
  known: boolean;
};

export type ConsoleLevel = "log" | "info" | "warn" | "error" | "debug";
export type ConsoleEntry = { level: ConsoleLevel; text: string; at: number };
export type ConsoleDrain = { entries: ConsoleEntry[]; dropped: number };

export type BlockedReason =
  | "popup"
  | "download"
  | "scheme"
  | "glyph"
  | "leaves-local"
  | "needs-local"
  | "outside-folder"
  | "hidden-file";

export type BlockedNotice = { label: string; reason: BlockedReason; url: string; name: string | null };

export type BrowserAction = "back" | "forward" | "reload" | "stop";

export const browserCreate = (label: string, url: string, r: BrowserRect) =>
  invoke<OpenedPreview>("browser_create", { label, url, x: r.x, y: r.y, width: r.width, height: r.height });

export const browserNavigate = (label: string, url: string) =>
  invoke<OpenedPreview>("browser_navigate", { label, url });

export const browserGo = (label: string, action: BrowserAction) =>
  invoke<void>("browser_go", { label, action });

export const browserState = (label: string) => invoke<NavState>("browser_state", { label });

export const browserConsole = (label: string) => invoke<ConsoleDrain>("browser_console", { label });

export const browserSetBounds = (label: string, r: BrowserRect) =>
  invoke<void>("browser_set_bounds", { label, x: r.x, y: r.y, width: r.width, height: r.height });

export const browserSetZoom = (label: string, zoom: number) => invoke<void>("browser_set_zoom", { label, zoom });

export const browserSetVisible = (label: string, visible: boolean) =>
  invoke<void>("browser_set_visible", { label, visible });

export const browserClose = (label: string) => invoke<void>("browser_close", { label });

export const browserCloseAll = () => invoke<void>("browser_close_all");

/** Check a chosen file before a local preview opens it. */
export const browserLocalCheck = (path: string) => invoke<OpenedPreview>("browser_local_check", { path });

export const browserDetach = (label: string, title: string, width: number, height: number) =>
  invoke<string>("browser_detach", { label, title, width, height });

export const browserRestore = (label: string) => invoke<void>("browser_restore", { label });

export const browserFocusWindow = (label: string) => invoke<void>("browser_focus_window", { label });

export const browserResizeWindow = (label: string, width: number, height: number) =>
  invoke<void>("browser_resize_window", { label, width, height });

export type BrowserLoadPhase = "started" | "finished";

/** Native main-frame load events: the toolbar reflects actual page
 * transitions rather than guessing from an address-bar submission. */
export const onBrowserLoad = (cb: (label: string, url: string, phase: BrowserLoadPhase) => void) =>
  listen<{ label: string; url: string; phase: BrowserLoadPhase }>("browser://load", (e) =>
    cb(e.payload.label, e.payload.url, e.payload.phase),
  );

/** The page's title, cleaned natively to one line of at most 200 characters. */
export const onBrowserTitle = (cb: (label: string, title: string) => void) =>
  listen<{ label: string; title: string }>("browser://title", (e) => cb(e.payload.label, e.payload.title));

/** A popup, download or navigation the native side refused. */
export const onBrowserBlocked = (cb: (notice: BlockedNotice) => void) =>
  listen<BlockedNotice>("browser://blocked", (e) => cb(e.payload));

/** A detached preview's window was closed: the preview is back in Glyph. */
export const onBrowserRestored = (cb: (label: string) => void) =>
  listen<{ label: string }>("browser://restored", (e) => cb(e.payload.label));
