import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { toast } from "../toast/store";
import { hasWindowPreview } from "./appearancePreview";
import { getPrefs, setPrefs, type DarkTheme, type InterfaceIcons, type Prefs } from "./preferences";
import { openSettingsTo } from "./settingsNavigation";
import { WALLPAPER_EXTENSIONS, applyWallpaper, randomWallpaper, stepWallpaper } from "./wallpapers";

/**
 * Everyday appearance changes outside Settings: the terminal menu's
 * Appearance submenu and the Command Center. Each one writes the same
 * preferences the Appearance Studio applies, through the same setters, so
 * there is one appearance configuration and it applies live; open terminals
 * keep running and only restyle.
 */

export type ThemeChoice = DarkTheme | "light";

export const THEME_CHOICES: readonly { value: ThemeChoice; label: string; keywords: string }[] = [
  { value: "carbon", label: "Carbon", keywords: "dark default" },
  { value: "graphite", label: "Graphite", keywords: "dark grey gray" },
  { value: "pitch-black", label: "Pitch Black", keywords: "dark black amoled oled" },
  { value: "light", label: "Light", keywords: "bright day" },
];

export function themeChoiceOf(prefs: Pick<Prefs, "theme" | "darkTheme">): ThemeChoice {
  return prefs.theme === "light" ? "light" : prefs.darkTheme;
}

/** The preference change for a theme card, menu item or command. */
export function themePatch(choice: ThemeChoice): Pick<Partial<Prefs>, "theme" | "darkTheme"> {
  return choice === "light" ? { theme: "light" } : { theme: "dark", darkTheme: choice };
}

export const STUDIO_PREVIEW_NOTICE = "Apply or cancel your Appearance Studio changes first.";

/** While the Studio previews an unapplied draft, a quick change would be
 *  hidden behind that preview, so it waits, as appearance presets do. */
export function quickAppearanceBlocked(): boolean {
  if (!hasWindowPreview()) return false;
  toast({
    title: "Appearance Studio has unapplied changes",
    message: STUDIO_PREVIEW_NOTICE,
    variant: "info",
    duration: 4000,
    action: { label: "Open Studio", onClick: () => openAppearanceStudio() },
  });
  return true;
}

export function setThemeChoice(choice: ThemeChoice): void {
  if (quickAppearanceBlocked()) return;
  const patch = themePatch(choice);
  const prefs = getPrefs();
  if (prefs.theme === patch.theme && (patch.theme === "light" || prefs.darkTheme === patch.darkTheme)) return;
  setPrefs(patch);
}

/** Icon colour, worded the same in the Studio, the Command Center and the
 *  terminal menu: Semantic (each feature's hue) or Monochrome (one slate). */
export const ICON_CHOICES: readonly { value: InterfaceIcons; label: string; keywords: string }[] = [
  { value: "semantic", label: "Semantic", keywords: "colour color hue coloured colored default" },
  { value: "mono", label: "Monochrome", keywords: "mono slate neutral grey gray plain" },
];

export function setIconChoice(choice: InterfaceIcons): void {
  if (quickAppearanceBlocked()) return;
  if (getPrefs().interfaceIcons === choice) return;
  setPrefs({ interfaceIcons: choice });
}

export function selectWallpaper(path: string): void {
  if (quickAppearanceBlocked()) return;
  applyWallpaper(path);
}

export function setWallpaperShown(enabled: boolean): void {
  if (quickAppearanceBlocked()) return;
  const background = getPrefs().background;
  if (enabled && !background.path) {
    toast({ title: "Choose a wallpaper first", message: "Pick one of Glyph’s wallpapers or an image of your own.", variant: "info", duration: 3500 });
    return;
  }
  setPrefs({ background: { ...background, enabled } });
}

/** The system image picker; the chosen image becomes the wallpaper. */
export async function chooseWallpaperImage(): Promise<void> {
  if (quickAppearanceBlocked()) return;
  const selected = await openDialog({ multiple: false, filters: [{ name: "Images", extensions: [...WALLPAPER_EXTENSIONS] }] });
  if (typeof selected === "string" && selected) applyWallpaper(selected);
}

export function openAppearanceStudio(): void {
  openSettingsTo("appearance");
}

/** Switching is silent when it works, so only an empty set speaks. */
export function reportWallpaperCycle(name: string | null): void {
  if (name) return;
  const dir = getPrefs().background.dir;
  const folder = dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;
  toast({
    title: "No images in the wallpaper folder",
    message: `Add PNG, JPEG or WebP images to “${folder}”, or clear the folder in Appearance to move through Glyph’s wallpapers.`,
    variant: "info",
    duration: 5000,
    action: { label: "Appearance", onClick: () => openSettingsTo("appearance", "appearance.Wallpaper folder") },
  });
}

export async function cycleWallpaper(step: 1 | -1): Promise<void> {
  if (quickAppearanceBlocked()) return;
  reportWallpaperCycle(await stepWallpaper(step));
}

export async function shuffleWallpaper(): Promise<void> {
  if (quickAppearanceBlocked()) return;
  reportWallpaperCycle(await randomWallpaper());
}
