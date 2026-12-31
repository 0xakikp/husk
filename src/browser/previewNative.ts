import {
  browserClose,
  browserCloseAll,
  browserCreate,
  browserDetach,
  browserGo,
  browserNavigate,
  browserRestore,
  browserSetBounds,
  browserSetVisible,
  browserSetZoom,
  type BrowserAction,
  type BrowserRect,
  type OpenedPreview,
} from "./client";

/**
 * One preview's native page, kept in step with what the interface wants.
 *
 * The React surface says what it wants (an address, shown or hidden, where,
 * at what page zoom, in its own window or not) and this object makes the
 * native side match, one command at a time, so a slow create can never race a
 * close or a navigation. Every page gets a label of its own: a page that
 * failed to open, or opened after its preview was closed, is closed and its
 * label is never used again, so a late answer cannot touch a newer page.
 *
 * Nothing native exists until the preview has an address and is shown (or
 * moved into a window): a restored or background preview loads nothing.
 */

export type NativeMode = "web" | "local";

export type NativeWant = {
  /** What to load; null shows the start page and loads nothing. */
  address: string | null;
  mode: NativeMode | null;
  /** Bumped when someone asks for an address, so the same text loads again. */
  version: number;
  visible: boolean;
  /** Where the page goes in the main window, in logical pixels. */
  rect: BrowserRect | null;
  /** WebKit page zoom; 1 is actual size. */
  zoom: number;
  /** In a window of its own when set. */
  window: { title: string; width: number; height: number } | null;
};

export type NativeEvents = {
  /** A create or a navigation was accepted; the address as the native side shows it. */
  opened: (opened: OpenedPreview) => void;
  /** The native side refused or could not do it; nothing changed. `page`
   *  says whether a page is still open, showing what it showed before. */
  failed: (message: string, page: boolean) => void;
  detached?: (slot: string) => void;
};

/** Where a page waits before it is placed: one point, top left. */
const PARKED: BrowserRect = { x: 0, y: 0, width: 1, height: 1 };

let generation = 0;

/** A label the native side accepts (`husk-browser-<id>-<n>`), never reused. */
export function nextPreviewLabel(id: string): string {
  generation = generation >= 999_999 ? 1 : generation + 1;
  return `husk-browser-${id}-${generation}`;
}

let fresh: Promise<void> | null = null;

/** Close pages an earlier copy of the interface left behind (a reload in
 *  development, or a crash), once, before the first page opens. */
export function closeStalePreviews(): Promise<void> {
  fresh ??= browserCloseAll().catch(() => undefined);
  return fresh;
}

/** Tests only. */
export function resetPreviewNativeForTests(): void {
  fresh = null;
  generation = 0;
}

export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error:\s*/i, "") || "The preview could not do that.";
}

const rectKey = (rect: BrowserRect | null) =>
  rect ? `${Math.round(rect.x)}:${Math.round(rect.y)}:${Math.round(rect.width)}:${Math.round(rect.height)}` : "";

export class PreviewNative {
  /** The open page's label, once the native side has created it. */
  label: string | null = null;
  private pending: string | null = null;
  private mode: NativeMode | null = null;
  private version = -1;
  /** The version whose create failed: not retried until asked again. */
  private failedVersion: number | null = null;
  private shown: boolean | null = null;
  private placed = "";
  private zoom = 1;
  private slot: string | null = null;
  private want: NativeWant | null = null;
  private queue: Promise<void> = Promise.resolve();
  private scheduled = false;
  private disposed = false;

  constructor(private readonly id: string, private readonly events: NativeEvents) {}

  /** Events from the native side carry a label: only this page's count. */
  owns(label: string): boolean {
    return label === this.label || label === this.pending;
  }

  get detached(): string | null {
    return this.slot;
  }

  sync(want: NativeWant): Promise<void> {
    this.want = want;
    return this.schedule();
  }

  /** Load the wanted address again, after a failure. */
  retry(): Promise<void> {
    this.failedVersion = null;
    this.version = -1;
    return this.schedule();
  }

  /** Back, forward, reload or stop, for the page that is open now. */
  go(action: BrowserAction): Promise<void> {
    return this.enqueue(async () => {
      if (!this.label || this.disposed) return;
      try {
        await browserGo(this.label, action);
      } catch (error) {
        this.events.failed(errorText(error), true);
      }
    });
  }

  /** The native side put the page back in the main window (its window was
   *  closed): it is hidden there until placed again. */
  restoredByWindow(): void {
    this.slot = null;
    this.shown = false;
    this.placed = "";
    // Until the interface says where it goes, it stays out of any window.
    if (this.want) this.want = { ...this.want, window: null, visible: false };
    void this.schedule();
  }

  dispose(): Promise<void> {
    this.disposed = true;
    return this.enqueue(() => this.close());
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return this.queue;
  }

  private schedule(): Promise<void> {
    if (this.scheduled) return this.queue;
    this.scheduled = true;
    return this.enqueue(async () => {
      this.scheduled = false;
      await this.reconcile();
    });
  }

  private async close(): Promise<void> {
    const label = this.label;
    this.label = null;
    this.mode = null;
    this.version = -1;
    this.shown = null;
    this.placed = "";
    this.zoom = 1;
    this.slot = null;
    // Closing also destroys a window of its own.
    if (label) await browserClose(label).catch(() => undefined);
  }

  private async reconcile(): Promise<void> {
    const want = this.want;
    if (this.disposed || !want) return;
    if (!want.address || !want.mode) {
      // Back to the start page: nothing native stays open.
      if (this.label) await this.close();
      return;
    }
    if (this.label && this.mode !== want.mode) await this.close();

    if (!this.label) {
      if (!want.visible && !want.window) return;
      if (this.failedVersion === want.version) return;
      await closeStalePreviews();
      if (this.disposed) return;
      const label = nextPreviewLabel(this.id);
      this.pending = label;
      const rect = want.visible && want.rect ? want.rect : PARKED;
      try {
        const opened = await browserCreate(label, want.address, rect);
        if (this.disposed) {
          await browserClose(label).catch(() => undefined);
          return;
        }
        this.label = label;
        this.mode = want.mode;
        this.version = want.version;
        this.failedVersion = null;
        this.shown = true;
        this.placed = rect === PARKED ? "" : rectKey(rect);
        this.zoom = 1;
        this.events.opened(opened);
      } catch (error) {
        // A label is never reused: a late create under it cannot be mistaken
        // for a newer page.
        await browserClose(label).catch(() => undefined);
        this.failedVersion = want.version;
        this.events.failed(errorText(error), false);
        return;
      } finally {
        this.pending = null;
      }
    } else if (this.version !== want.version) {
      this.version = want.version;
      try {
        this.events.opened(await browserNavigate(this.label, want.address));
      } catch (error) {
        this.events.failed(errorText(error), true);
      }
    }

    const label = this.label;
    if (!label || this.disposed) return;
    if (want.window && !this.slot) {
      try {
        this.slot = await browserDetach(label, want.window.title, want.window.width, want.window.height);
        this.events.detached?.(this.slot);
      } catch (error) {
        this.events.failed(errorText(error), true);
      }
    } else if (!want.window && this.slot) {
      try {
        await browserRestore(label);
      } catch (error) {
        this.events.failed(errorText(error), true);
      }
      this.slot = null;
      this.shown = false;
      this.placed = "";
    }
    if (this.slot) return; // its own window places and sizes it

    if (!want.visible) {
      if (this.shown !== false) {
        await browserSetVisible(label, false).catch(() => undefined);
        this.shown = false;
      }
      return;
    }
    const key = rectKey(want.rect);
    if (want.rect && key !== this.placed) {
      try {
        await browserSetBounds(label, want.rect);
        this.placed = key;
      } catch {
        this.placed = ""; // a later sync places it again
      }
    }
    const zoom = Number.isFinite(want.zoom) && want.zoom > 0 ? want.zoom : 1;
    // Exact: the frame and the zoom together set the page's width.
    if (zoom !== this.zoom) {
      try {
        await browserSetZoom(label, zoom);
        this.zoom = zoom;
      } catch {
        /* the page keeps its zoom; a later sync tries again */
      }
    }
    if (this.shown !== true && this.placed) {
      try {
        await browserSetVisible(label, true);
        this.shown = true;
      } catch (error) {
        this.events.failed(errorText(error), true);
      }
    }
  }
}
