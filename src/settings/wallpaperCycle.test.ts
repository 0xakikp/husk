import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../fs", () => ({ readDir: vi.fn(async () => []) }));

import { readDir } from "../fs";
import { getPrefs, setPrefs } from "./preferences";
import { BUILT_IN_WALLPAPERS, builtInWallpaperPath, isWallpaperImage, randomWallpaper, stepWallpaper, wallpaperCycle } from "./wallpapers";

const originalBackground = { ...getPrefs().background };
const builtIns = BUILT_IN_WALLPAPERS.map((wallpaper) => builtInWallpaperPath(wallpaper.id));

beforeEach(() => {
  vi.mocked(readDir).mockReset().mockResolvedValue([]);
  setPrefs({ background: { ...originalBackground, dir: "", path: "", enabled: false } });
});
afterEach(() => {
  setPrefs({ background: { ...originalBackground } });
});

describe("moving between wallpapers", () => {
  it("moves through Glyph's wallpapers when no folder is set", async () => {
    expect(await wallpaperCycle()).toEqual({ paths: builtIns, source: "built-in" });
    expect(await stepWallpaper(1)).toBe(BUILT_IN_WALLPAPERS[0].name);
    expect(getPrefs().background).toMatchObject({ path: builtIns[0], enabled: true });
    expect(await stepWallpaper(-1)).toBe(BUILT_IN_WALLPAPERS[BUILT_IN_WALLPAPERS.length - 1].name);
    expect(await stepWallpaper(1)).toBe(BUILT_IN_WALLPAPERS[0].name);
    expect(readDir).not.toHaveBeenCalled();
  });

  it("never picks the current wallpaper at random while others exist", async () => {
    setPrefs({ background: { ...getPrefs().background, path: builtIns[2], enabled: true } });
    for (let i = 0; i < 12; i += 1) {
      const before = getPrefs().background.path;
      await randomWallpaper();
      expect(getPrefs().background.path).not.toBe(before);
    }
  });

  it("keeps a set folder as the source, in natural order", async () => {
    vi.mocked(readDir).mockResolvedValue([
      { name: "wall10.jpg", path: "/walls/wall10.jpg", is_dir: false },
      { name: "wall2.webp", path: "/walls/wall2.webp", is_dir: false },
      { name: "notes.txt", path: "/walls/notes.txt", is_dir: false },
      { name: "nested", path: "/walls/nested", is_dir: true },
    ]);
    setPrefs({ background: { ...getPrefs().background, dir: "/walls" } });
    expect(await wallpaperCycle()).toEqual({ paths: ["/walls/wall2.webp", "/walls/wall10.jpg"], source: "folder" });
    expect(await stepWallpaper(1)).toBe("wall2.webp");
    expect(await stepWallpaper(1)).toBe("wall10.jpg");
  });

  it("reports an empty folder instead of silently switching to the built-ins", async () => {
    setPrefs({ background: { ...getPrefs().background, dir: "/empty", path: builtIns[1], enabled: true } });
    expect(await stepWallpaper(1)).toBeNull();
    expect(await randomWallpaper()).toBeNull();
    expect(getPrefs().background.path).toBe(builtIns[1]);
  });

  it("accepts the image types the picker offers and nothing else", () => {
    for (const name of ["a.png", "b.JPG", "c.jpeg", "d.webp", "e.gif", "f.bmp", "g.avif"]) expect(isWallpaperImage(name), name).toBe(true);
    for (const name of ["a.heic", "b.svg", "c.tiff", "png", "d.png.txt"]) expect(isWallpaperImage(name), name).toBe(false);
  });
});
