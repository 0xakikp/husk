// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  create: vi.fn(), close: vi.fn(), bounds: vi.fn(), visible: vi.fn(), openUrl: vi.fn(),
}));
vi.mock("./client", () => ({
  browserCreate: native.create,
  browserClose: native.close,
  browserSetBounds: native.bounds,
  browserSetVisible: native.visible,
  browserNavigate: vi.fn(), browserGo: vi.fn(),
  onBrowserLoad: vi.fn(async () => () => {}),
  onBrowserBlocked: vi.fn(async () => () => {}),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: native.openUrl }));
vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));

import { BrowserPanel, isBrowserLocationShortcut } from "./BrowserPanel";

let host: HTMLDivElement;
let root: Root;
let frames: FrameRequestCallback[];
let rectWidth = 500;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  native.create.mockReset(); native.close.mockReset(); native.bounds.mockReset(); native.visible.mockReset(); native.openUrl.mockReset();
  localStorage.setItem("husk.browser.url", "http://localhost:5173/");
  native.close.mockResolvedValue(undefined);
  native.bounds.mockResolvedValue(undefined);
  native.visible.mockResolvedValue(undefined);
  rectWidth = 500;
  frames = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({
    x: 10, y: 20, width: rectWidth, height: 300,
    top: 20, left: 10, right: 10 + rectWidth, bottom: 320, toJSON: () => ({}),
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  localStorage.clear();
  vi.restoreAllMocks();
});

async function flushFrame() {
  await act(async () => { frames.shift()?.(0); await Promise.resolve(); });
}

it("closes a late native create after its panel has been removed without closing the replacement", async () => {
  let finishFirst!: () => void;
  native.create.mockImplementationOnce(() => new Promise<void>((resolve) => { finishFirst = resolve; }));
  native.create.mockResolvedValue(undefined);
  await act(async () => root.render(<BrowserPanel visible onClose={() => {}} />));
  await flushFrame();
  const firstLabel = native.create.mock.calls[0][0] as string;

  await act(async () => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(<BrowserPanel visible onClose={() => {}} />));
  await flushFrame();
  const secondLabel = native.create.mock.calls[1][0] as string;
  expect(secondLabel).not.toBe(firstLabel);

  await act(async () => { finishFirst(); await Promise.resolve(); });
  expect(native.close).toHaveBeenCalledWith(firstLabel);
  expect(native.close).not.toHaveBeenCalledWith(secondLabel);
});

it("does not schedule another animation frame every time a zero-sized panel is checked", async () => {
  rectWidth = 0;
  await act(async () => root.render(<BrowserPanel visible={false} onClose={() => {}} />));
  await flushFrame();
  expect(frames).toHaveLength(0);
  expect(native.create).not.toHaveBeenCalled();
});

describe("opening with no address", () => {
  it("shows a local start state and creates no native page, so nothing contacts the network", async () => {
    localStorage.clear();
    await act(async () => root.render(<BrowserPanel visible onClose={() => {}} />));
    await flushFrame();
    expect(native.create).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Nothing loads until you do");
  });

  it("never reopens a stored address that is not http or https", async () => {
    for (const stored of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "not an address"]) {
      localStorage.setItem("husk.browser.url", stored);
      await act(async () => root.render(<BrowserPanel key={stored} visible onClose={() => {}} />));
      await flushFrame();
      expect(native.create, stored).not.toHaveBeenCalled();
    }
  });

  it("reopens a stored web address without credentials or secret-looking query values", async () => {
    localStorage.setItem("husk.browser.url", "http://user:pw@localhost:8888/lab?token=fixture-not-a-real-token&tab=1");
    native.create.mockResolvedValue({ url: "http://localhost:8888/lab?tab=1", local: null, removedCredentials: false });
    await act(async () => root.render(<BrowserPanel visible onClose={() => {}} />));
    await flushFrame();
    expect(native.create.mock.calls[0][1]).toBe("http://localhost:8888/lab?tab=1");
  });
});

describe("open in system browser", () => {
  it("hands only http and https addresses to the system", async () => {
    native.create.mockResolvedValue({ url: "http://localhost:5173/", local: null, removedCredentials: false });
    await act(async () => root.render(<BrowserPanel visible onClose={() => {}} />));
    await flushFrame();
    const button = host.querySelector<HTMLButtonElement>('button[aria-label="Open in system browser"]')!;
    await act(async () => { button.click(); await Promise.resolve(); });
    expect(native.openUrl).toHaveBeenCalledWith("http://localhost:5173/");
  });

  it("checks the address again at the moment it is handed over", async () => {
    native.create.mockResolvedValue({ url: "https://user:pw@example.com/x", local: null, removedCredentials: false });
    await act(async () => root.render(<BrowserPanel visible onClose={() => {}} />));
    await flushFrame();
    const button = host.querySelector<HTMLButtonElement>('button[aria-label="Open in system browser"]')!;
    await act(async () => { button.click(); await Promise.resolve(); });
    expect(native.openUrl).toHaveBeenCalledWith("https://example.com/x");
  });
});

describe("address-bar shortcut", () => {
  const ev = (over: Partial<KeyboardEvent> & { target?: EventTarget | null } = {}) =>
    ({ key: "l", code: "KeyL", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, target: null, ...over }) as KeyboardEvent;
  it("uses ⌘L on macOS and leaves Ctrl+L to the shell", () => {
    expect(isBrowserLocationShortcut(ev({ metaKey: true }), true)).toBe(true);
    expect(isBrowserLocationShortcut(ev({ ctrlKey: true }), true)).toBe(false);
  });
  it("never claims ⌘⇧L (Ask Glyph) or Alt variants", () => {
    expect(isBrowserLocationShortcut(ev({ metaKey: true, shiftKey: true, key: "L" }), true)).toBe(false);
    expect(isBrowserLocationShortcut(ev({ ctrlKey: true, shiftKey: true, key: "L" }), false)).toBe(false);
    expect(isBrowserLocationShortcut(ev({ metaKey: true, altKey: true }), true)).toBe(false);
  });
  it("uses Ctrl+L elsewhere, except from a focused terminal", () => {
    const xterm = document.createElement("div"); xterm.className = "xterm";
    const textarea = document.createElement("textarea"); xterm.append(textarea); document.body.append(xterm);
    expect(isBrowserLocationShortcut(ev({ ctrlKey: true }), false)).toBe(true);
    expect(isBrowserLocationShortcut(ev({ ctrlKey: true, target: textarea }), false)).toBe(false);
    xterm.remove();
  });
});
