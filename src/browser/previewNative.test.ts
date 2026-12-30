import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";

const native = vi.hoisted(() => ({
  create: vi.fn(), close: vi.fn(), closeAll: vi.fn(), navigate: vi.fn(), go: vi.fn(), bounds: vi.fn(),
  visible: vi.fn(), zoom: vi.fn(), detach: vi.fn(), restore: vi.fn(),
}));
vi.mock("./client", () => ({
  browserCreate: native.create,
  browserClose: native.close,
  browserCloseAll: native.closeAll,
  browserNavigate: native.navigate,
  browserGo: native.go,
  browserSetBounds: native.bounds,
  browserSetVisible: native.visible,
  browserSetZoom: native.zoom,
  browserDetach: native.detach,
  browserRestore: native.restore,
}));

import { PreviewNative, closeStalePreviews, nextPreviewLabel, resetPreviewNativeForTests, type NativeEvents, type NativeWant } from "./previewNative";

const opened = (url: string) => ({ url, local: null, removedCredentials: false });
const rect = { x: 10, y: 20, width: 400, height: 300 };
const want = (overrides: Partial<NativeWant> = {}): NativeWant => ({
  address: "http://localhost:5173/", mode: "web", version: 0, visible: true, rect, zoom: 1, window: null, ...overrides,
});

let events: { opened: Mock<NativeEvents["opened"]>; failed: Mock<NativeEvents["failed"]> };

beforeEach(() => {
  resetPreviewNativeForTests();
  for (const fn of Object.values(native)) fn.mockReset();
  native.create.mockImplementation(async (_label: string, url: string) => opened(url));
  native.navigate.mockImplementation(async (_label: string, url: string) => opened(url));
  for (const fn of [native.close, native.closeAll, native.go, native.bounds, native.visible, native.zoom, native.restore]) fn.mockResolvedValue(undefined);
  native.detach.mockResolvedValue("husk-preview-window-1");
  events = { opened: vi.fn<NativeEvents["opened"]>(), failed: vi.fn<NativeEvents["failed"]>() };
});

describe("labels", () => {
  it("are what the native side accepts and are never reused", () => {
    const first = nextPreviewLabel("abc123");
    const second = nextPreviewLabel("abc123");
    expect(first).toMatch(/^husk-browser-abc123-\d{1,6}$/);
    expect(second).not.toBe(first);
  });

  it("closes pages an earlier interface left behind, once, before the first page", async () => {
    await Promise.all([closeStalePreviews(), closeStalePreviews()]);
    expect(native.closeAll).toHaveBeenCalledTimes(1);
    const page = new PreviewNative("a1", events);
    await page.sync(want());
    expect(native.closeAll.mock.invocationCallOrder[0]).toBeLessThan(native.create.mock.invocationCallOrder[0]);
  });
});

describe("a preview's native page", () => {
  it("does not exist without an address, or while the preview is not shown", async () => {
    const page = new PreviewNative("a1", events);
    await page.sync(want({ address: null, mode: null }));
    await page.sync(want({ visible: false }));
    expect(native.create).not.toHaveBeenCalled();
    await page.sync(want());
    expect(native.create).toHaveBeenCalledTimes(1);
    expect(native.create).toHaveBeenCalledWith(page.label, "http://localhost:5173/", rect);
    expect(events.opened).toHaveBeenCalledWith(opened("http://localhost:5173/"));
  });

  it("closes a create that finishes after the preview closed, and never reuses its label", async () => {
    let finish!: (value: unknown) => void;
    native.create.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const page = new PreviewNative("a1", events);
    const syncing = page.sync(want());
    await vi.waitFor(() => expect(native.create).toHaveBeenCalled());
    const label = native.create.mock.calls[0][0] as string;
    expect(page.owns(label)).toBe(true);
    const closing = page.dispose();
    finish(opened("http://localhost:5173/"));
    await syncing;
    await closing;
    expect(native.close).toHaveBeenCalledWith(label);
    expect(page.label).toBeNull();
    expect(events.opened).not.toHaveBeenCalled();
  });

  it("closes a failed create's label and does not retry the same request until asked", async () => {
    native.create.mockRejectedValueOnce(new Error("Glyph previews http and https addresses."));
    const page = new PreviewNative("a1", events);
    await page.sync(want());
    const failedLabel = native.create.mock.calls[0][0] as string;
    expect(native.close).toHaveBeenCalledWith(failedLabel);
    expect(events.failed).toHaveBeenCalledWith("Glyph previews http and https addresses.", false);
    await page.sync(want({ rect: { ...rect, width: 401 } }));
    expect(native.create).toHaveBeenCalledTimes(1);
    await page.retry();
    expect(native.create).toHaveBeenCalledTimes(2);
    expect(native.create.mock.calls[1][0]).not.toBe(failedLabel);
  });

  it("navigates only when a new address is asked for, and recreates for a different mode", async () => {
    const page = new PreviewNative("a1", events);
    await page.sync(want());
    await page.sync(want({ rect: { ...rect, x: 11 } }));
    expect(native.navigate).not.toHaveBeenCalled();
    await page.sync(want({ address: "http://localhost:3000/", version: 1 }));
    expect(native.navigate).toHaveBeenCalledWith(page.label, "http://localhost:3000/");
    const webLabel = page.label;
    await page.sync(want({ address: "file:///site/index.html", mode: "local", version: 2 }));
    expect(native.close).toHaveBeenCalledWith(webLabel);
    expect(page.label).not.toBe(webLabel);
    expect(native.create).toHaveBeenLastCalledWith(page.label, "file:///site/index.html", rect);
  });

  it("reports a refused navigation with the page still open", async () => {
    native.navigate.mockRejectedValueOnce(new Error("Local files open in a local preview of their own."));
    const page = new PreviewNative("a1", events);
    await page.sync(want());
    await page.sync(want({ address: "file:///x.html", version: 1 }));
    expect(events.failed).toHaveBeenCalledWith("Local files open in a local preview of their own.", true);
  });

  it("hides and shows, places and zooms only when something changed", async () => {
    const page = new PreviewNative("a1", events);
    await page.sync(want());
    native.bounds.mockClear();
    await page.sync(want());
    expect(native.bounds).not.toHaveBeenCalled();
    await page.sync(want({ visible: false }));
    expect(native.visible).toHaveBeenLastCalledWith(page.label, false);
    await page.sync(want({ visible: false }));
    expect(native.visible).toHaveBeenCalledTimes(1);
    await page.sync(want({ rect: { ...rect, width: 600 }, zoom: 0.5 }));
    expect(native.bounds).toHaveBeenCalledWith(page.label, { ...rect, width: 600 });
    expect(native.zoom).toHaveBeenCalledWith(page.label, 0.5);
    expect(native.visible).toHaveBeenLastCalledWith(page.label, true);
  });

  it("moves into a window of its own and back, and leaves sizing there to the window", async () => {
    const page = new PreviewNative("a1", events);
    await page.sync(want({ visible: false, window: { title: "Docs", width: 1024, height: 768 } }));
    // Created parked, then detached: never placed in the main window.
    expect(native.create).toHaveBeenCalledWith(page.label, "http://localhost:5173/", { x: 0, y: 0, width: 1, height: 1 });
    expect(native.detach).toHaveBeenCalledWith(page.label, "Docs", 1024, 768);
    expect(page.detached).toBe("husk-preview-window-1");
    native.bounds.mockClear();
    await page.sync(want({ visible: true, window: { title: "Docs", width: 1024, height: 768 }, rect: { ...rect, width: 700 } }));
    expect(native.bounds).not.toHaveBeenCalled();
    await page.sync(want());
    expect(native.restore).toHaveBeenCalledWith(page.label);
    expect(page.detached).toBeNull();
    expect(native.bounds).toHaveBeenCalledWith(page.label, rect);
    expect(native.visible).toHaveBeenLastCalledWith(page.label, true);
  });

  it("does not reopen a window the person closed while the interface still asks for one", async () => {
    const page = new PreviewNative("a1", events);
    await page.sync(want({ window: { title: "Docs", width: 800, height: 600 } }));
    expect(native.detach).toHaveBeenCalledTimes(1);
    page.restoredByWindow();
    await vi.waitFor(() => expect(page.detached).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(native.detach).toHaveBeenCalledTimes(1);
  });

  it("acts on back, forward, reload and stop only for the page that is open", async () => {
    const page = new PreviewNative("a1", events);
    await page.go("back");
    expect(native.go).not.toHaveBeenCalled();
    await page.sync(want());
    await page.go("stop");
    expect(native.go).toHaveBeenCalledWith(page.label, "stop");
  });

  it("closes its page, and a window of its own with it, when the preview closes", async () => {
    const page = new PreviewNative("a1", events);
    await page.sync(want());
    const label = page.label;
    await page.dispose();
    expect(native.close).toHaveBeenCalledWith(label);
    await page.sync(want({ version: 5 }));
    expect(native.create).toHaveBeenCalledTimes(1);
  });

  it("closes its page when the preview goes back to the start page", async () => {
    const page = new PreviewNative("a1", events);
    await page.sync(want());
    const label = page.label;
    await page.sync(want({ address: null, mode: null }));
    expect(native.close).toHaveBeenCalledWith(label);
    expect(page.label).toBeNull();
  });
});
