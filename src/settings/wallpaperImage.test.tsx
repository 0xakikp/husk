// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../fs", () => ({ readFileBase64: vi.fn(), readDir: vi.fn(async () => []) }));
vi.mock("../toast/store", () => ({ toast: vi.fn() }));
vi.mock("./settingsNavigation", () => ({ openSettingsTo: vi.fn() }));

import { readFileBase64 } from "../fs";
import { toast } from "../toast/store";
import { openSettingsTo } from "./settingsNavigation";
import { BUILT_IN_WALLPAPERS, builtInWallpaperPath } from "./wallpapers";
import {
  WALLPAPER_MAX_BYTES,
  classifyWallpaperError,
  clearWallpaperImages,
  describeWallpaperProblem,
  getWallpaperStatus,
  loadWallpaperImage,
  peekWallpaperImage,
  useWallpaperLayer,
  wallpaperFailure,
} from "./wallpaperImage";

beforeEach(() => {
  clearWallpaperImages();
  vi.mocked(readFileBase64).mockReset();
  vi.mocked(toast).mockReset();
});

describe("classifying wallpaper failures", () => {
  it.each([
    ["No such file or directory (os error 2)", "missing"],
    ["Permission denied (os error 13)", "permission"],
    ["Operation not permitted (os error 1)", "blocked"],
    ["File is too large: 60000000 bytes, limit 52428800", "too-large"],
    ["Path must be absolute", "unreadable"],
  ])("maps %s to %s", (message, problem) => {
    expect(classifyWallpaperError(message)).toBe(problem);
  });

  it("describes each problem by file name only", () => {
    const text = describeWallpaperProblem("missing", "/Users/someone/Pictures/beach.png");
    expect(text).toBe("“beach.png” is no longer at its saved location. Choose it again, or pick another wallpaper.");
    expect(describeWallpaperProblem("too-large", "/x/big.png")).toContain("50 MB");
    expect(describeWallpaperProblem("unsupported", "/x/photo.heic")).toContain("PNG, JPEG, WebP, GIF, BMP or AVIF");
  });
});

describe("loading wallpaper images", () => {
  it("resolves built-in art from the bundle without reading a file", async () => {
    const wallpaper = BUILT_IN_WALLPAPERS[1];
    await expect(loadWallpaperImage(builtInWallpaperPath(wallpaper.id))).resolves.toBe(wallpaper.src);
    expect(peekWallpaperImage(builtInWallpaperPath(wallpaper.id))).toBe(wallpaper.thumb);
    expect(readFileBase64).not.toHaveBeenCalled();
  });

  it("refuses a file type Glyph cannot show before reading it", async () => {
    await expect(loadWallpaperImage("/fixture/photo.heic")).rejects.toMatchObject({ problem: "unsupported" });
    expect(readFileBase64).not.toHaveBeenCalled();
  });

  it("reads a local image once with the size limit and shares the result", async () => {
    vi.mocked(readFileBase64).mockResolvedValue("data:image/png;base64,AAAA");
    const [first, second] = await Promise.all([loadWallpaperImage("/fixture/a.png"), loadWallpaperImage("/fixture/a.png")]);
    expect(first).toBe("data:image/png;base64,AAAA");
    expect(second).toBe(first);
    await loadWallpaperImage("/fixture/a.png");
    expect(readFileBase64).toHaveBeenCalledTimes(1);
    expect(readFileBase64).toHaveBeenCalledWith("/fixture/a.png", WALLPAPER_MAX_BYTES);
    expect(peekWallpaperImage("/fixture/a.png")).toBe(first);
  });

  it("keeps only the two most recent images and retries a failed read", async () => {
    vi.mocked(readFileBase64).mockImplementation(async (path) => `data:image/png;base64,${btoa(path)}`);
    await loadWallpaperImage("/fixture/1.png");
    await loadWallpaperImage("/fixture/2.png");
    await loadWallpaperImage("/fixture/3.png");
    expect(peekWallpaperImage("/fixture/1.png")).toBeNull();
    expect(peekWallpaperImage("/fixture/3.png")).not.toBeNull();

    vi.mocked(readFileBase64).mockRejectedValueOnce("No such file or directory (os error 2)");
    await expect(loadWallpaperImage("/fixture/gone.png")).rejects.toMatchObject({ problem: "missing" });
    await expect(loadWallpaperImage("/fixture/gone.png")).resolves.toContain("base64");
  });
});

describe("the wallpaper layer", () => {
  let root: Root;
  let host: HTMLDivElement;
  let layer: ReturnType<typeof useWallpaperLayer> | null = null;
  function Probe({ path, enabled = true }: { path: string; enabled?: boolean }) {
    layer = useWallpaperLayer({ enabled, path });
    return null;
  }
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    layer = null;
  });

  it("shows a readable image and reports nothing", async () => {
    vi.mocked(readFileBase64).mockResolvedValue("data:image/webp;base64,AAAA");
    await act(async () => root.render(<Probe path="/fixture/ok.webp" />));
    expect(layer?.src).toBe("data:image/webp;base64,AAAA");
    act(() => layer?.onLoad());
    expect(getWallpaperStatus()).toEqual({ path: "/fixture/ok.webp", state: "ready" });
    expect(toast).not.toHaveBeenCalled();
  });

  it("reports a missing file once, in words, with a way to Appearance", async () => {
    vi.mocked(readFileBase64).mockRejectedValue("No such file or directory (os error 2)");
    await act(async () => root.render(<Probe path="/fixture/missing.png" />));
    expect(layer?.src).toBeNull();
    expect(toast).toHaveBeenCalledTimes(1);
    const notice = vi.mocked(toast).mock.calls[0][0];
    expect(notice).toMatchObject({ title: "Wallpaper could not be shown", variant: "error" });
    expect(notice.message).toContain("“missing.png” is no longer at its saved location");
    expect(notice.message).not.toContain("/fixture/");
    notice.action?.onClick();
    expect(openSettingsTo).toHaveBeenCalledWith("appearance", "appearance.Wallpaper");
    expect(wallpaperFailure(getWallpaperStatus(), "/fixture/missing.png")).toBe(notice.message);

    // Re-rendering, or returning to the same broken file, does not repeat it.
    await act(async () => root.render(<Probe path="/fixture/missing.png" enabled={false} />));
    await act(async () => root.render(<Probe path="/fixture/missing.png" />));
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("reports an image the webview cannot decode", async () => {
    vi.mocked(readFileBase64).mockResolvedValue("data:image/png;base64,broken");
    await act(async () => root.render(<Probe path="/fixture/damaged.png" />));
    expect(layer?.src).toContain("broken");
    await act(async () => layer?.onError());
    expect(layer?.src).toBeNull();
    expect(vi.mocked(toast).mock.calls[0][0].message).toContain("“damaged.png” could not be decoded");
    // The bad read is not kept, so choosing the file again reads it again.
    expect(peekWallpaperImage("/fixture/damaged.png")).toBeNull();
  });

  it("clears its status when the wallpaper is off", async () => {
    await act(async () => root.render(<Probe path="" />));
    expect(layer?.src).toBeNull();
    expect(getWallpaperStatus()).toBeNull();
    expect(readFileBase64).not.toHaveBeenCalled();
  });
});
