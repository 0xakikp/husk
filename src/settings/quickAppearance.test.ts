import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(async () => null) }));
vi.mock("../toast/store", () => ({ toast: vi.fn() }));
vi.mock("./settingsNavigation", () => ({ openSettingsTo: vi.fn() }));
vi.mock("../fs", () => ({ readDir: vi.fn(async () => []) }));

import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { toast } from "../toast/store";
import { setWindowPreview } from "./appearancePreview";
import { getPrefs, setPrefs } from "./preferences";
import {
  ICON_CHOICES,
  THEME_CHOICES,
  chooseWallpaperImage,
  cycleWallpaper,
  openAppearanceStudio,
  reportWallpaperCycle,
  setIconChoice,
  setThemeChoice,
  setWallpaperShown,
  themeChoiceOf,
  themePatch,
} from "./quickAppearance";
import { openSettingsTo } from "./settingsNavigation";
import { BUILT_IN_WALLPAPERS, builtInWallpaperPath } from "./wallpapers";

const original = structuredClone(getPrefs());

beforeEach(() => {
  vi.mocked(toast).mockReset();
  vi.mocked(openDialog).mockReset().mockResolvedValue(null);
  setWindowPreview(null);
  setPrefs({ theme: "dark", darkTheme: "carbon", interfaceIcons: "semantic", background: { ...original.background, path: "", dir: "", enabled: false } });
});
afterEach(() => {
  setWindowPreview(null);
  setPrefs({ theme: original.theme, darkTheme: original.darkTheme, interfaceIcons: original.interfaceIcons, background: original.background });
});

describe("quick icon changes", () => {
  it("offers Semantic and Monochrome with the Studio's wording and writes the same preference", () => {
    expect(ICON_CHOICES.map((choice) => [choice.value, choice.label])).toEqual([["semantic", "Semantic"], ["mono", "Monochrome"]]);
    setIconChoice("mono");
    expect(getPrefs().interfaceIcons).toBe("mono");
    setIconChoice("semantic");
    expect(getPrefs().interfaceIcons).toBe("semantic");
    // Theme and wallpaper are untouched by the icon choice.
    expect(getPrefs()).toMatchObject({ theme: "dark", darkTheme: "carbon" });
  });

  it("waits for the Appearance Studio while it previews unapplied changes", () => {
    setWindowPreview({ interfaceDensity: "compact" });
    setIconChoice("mono");
    expect(getPrefs().interfaceIcons).toBe("semantic");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: "Apply or cancel your Appearance Studio changes first." }));
  });

  it("is offered by both Quick Appearance sources as rows built from the same choices", () => {
    // The Command Center (App.tsx) and the terminal menu's Appearance submenu
    // map ICON_CHOICES and call setIconChoice: one wording, one preference.
    const commandCenter = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    expect(commandCenter).toMatch(/ICON_CHOICES\.map\(\(choice\) => \(\{[\s\S]*?label: `Icons: \$\{choice\.label\}`,[\s\S]*?group: "Appearance",[\s\S]*?run: \(\) => setIconChoice\(choice\.value\)/);
    const terminalMenu = readFileSync(new URL("../terminal/TerminalAppearanceMenu.tsx", import.meta.url), "utf8");
    expect(terminalMenu).toMatch(/ICON_CHOICES\.map\(\(choice\) => \([\s\S]*?role="menuitemradio"[\s\S]*?setIconChoice\(choice\.value\)/);
  });
});

describe("quick theme changes", () => {
  it("offers the four appearances and writes the same preferences as the Studio's cards", () => {
    expect(THEME_CHOICES.map((choice) => choice.label)).toEqual(["Carbon", "Graphite", "Pitch Black", "Light"]);
    expect(THEME_CHOICES.find((choice) => choice.value === "pitch-black")?.keywords).toContain("amoled");
    expect(themePatch("light")).toEqual({ theme: "light" });
    expect(themePatch("graphite")).toEqual({ theme: "dark", darkTheme: "graphite" });

    setThemeChoice("pitch-black");
    expect(getPrefs()).toMatchObject({ theme: "dark", darkTheme: "pitch-black" });
    expect(themeChoiceOf(getPrefs())).toBe("pitch-black");
    setThemeChoice("light");
    // Light keeps the dark theme chosen for later.
    expect(getPrefs()).toMatchObject({ theme: "light", darkTheme: "pitch-black" });
    expect(themeChoiceOf(getPrefs())).toBe("light");
  });

  it("waits for the Appearance Studio while it previews unapplied changes", () => {
    setWindowPreview({ theme: "light" });
    setThemeChoice("graphite");
    expect(getPrefs().darkTheme).toBe("carbon");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: "Apply or cancel your Appearance Studio changes first." }));
  });
});

describe("quick wallpaper changes", () => {
  it("does not switch an unchosen wallpaper on", () => {
    setWallpaperShown(true);
    expect(getPrefs().background.enabled).toBe(false);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Choose a wallpaper first" }));
  });

  it("shows and hides the chosen wallpaper without forgetting it", () => {
    const path = builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id);
    setPrefs({ background: { ...getPrefs().background, path, enabled: true, opacity: 40 } });
    setWallpaperShown(false);
    expect(getPrefs().background).toMatchObject({ path, enabled: false, opacity: 40 });
    setWallpaperShown(true);
    expect(getPrefs().background).toMatchObject({ path, enabled: true, opacity: 40 });
  });

  it("applies a picked image and keeps the current one when the picker is cancelled", async () => {
    await chooseWallpaperImage();
    expect(getPrefs().background.path).toBe("");
    vi.mocked(openDialog).mockResolvedValueOnce("/fixture/picked.webp");
    await chooseWallpaperImage();
    expect(getPrefs().background).toMatchObject({ path: "/fixture/picked.webp", enabled: true });
    const filters = vi.mocked(openDialog).mock.calls[1][0]?.filters?.[0]?.extensions;
    expect(filters).toEqual(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"]);
  });

  it("moves through the built-ins without a folder and explains an empty folder", async () => {
    await cycleWallpaper(1);
    expect(getPrefs().background).toMatchObject({ path: builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id), enabled: true });
    expect(toast).not.toHaveBeenCalled();

    setPrefs({ background: { ...getPrefs().background, dir: "/Users/someone/Pictures/Walls" } });
    reportWallpaperCycle(null);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "No images in the wallpaper folder" }));
    expect(vi.mocked(toast).mock.calls[0][0].message).toContain("“Walls”");
    expect(vi.mocked(toast).mock.calls[0][0].message).not.toContain("/Users/");
  });

  it("opens the Appearance Studio in Settings", () => {
    openAppearanceStudio();
    expect(openSettingsTo).toHaveBeenCalledWith("appearance");
  });
});
