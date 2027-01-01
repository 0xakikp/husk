// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Prefs } from "../preferences";
const stage = vi.hoisted(() => ({ prefs: null as Prefs | null, padding: "" }));
vi.mock("../nativeConfig", () => ({ persistNativeConfigSection: vi.fn(), subscribeNativeConfigDocument: () => () => {} }));
vi.mock("../../fs", () => ({ readFileBase64: vi.fn(), readDir: vi.fn(async () => []) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(async () => null), confirm: vi.fn(async () => true) }));
// The stage's xterm is covered by StudioTerminal.test; here we record exactly
// what the Studio asks it to render.
vi.mock("../studio/StudioTerminal", () => ({
  StudioTerminal: ({ prefs, padding }: { prefs: Prefs; padding: string }) => { stage.prefs = prefs; stage.padding = padding; return <div data-studio-terminal />; },
}));
import { AppearanceFile } from "./AppearanceFile";
import * as preferences from "../preferences";
import { getPrefs, hydratePrefsFromNative, setPrefs, validatePreferences } from "../preferences";
import { getEffectivePrefs, hasWindowPreview } from "../appearancePreview";
import { useSettingsDraftState } from "../settingsDrafts";
import { BUILT_IN_WALLPAPERS, builtInWallpaperPath } from "../wallpapers";
import { clearWallpaperImages } from "../wallpaperImage";
import { readFileBase64 } from "../../fs";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { searchSettings } from "../settingsSearch";
import { terminalOptionsFor } from "../../terminal/terminalOptions";

const defaults = getPrefs();
let root: Root, host: HTMLDivElement;
let drafts: readonly { label: string }[] = [];
function DraftProbe() { drafts = useSettingsDraftState(); return null; }
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  hydratePrefsFromNative(defaults, []);
  vi.mocked(readFileBase64).mockReset();
  clearWallpaperImages();
  vi.mocked(openDialog).mockReset().mockResolvedValue(null);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });
const render = async () => { await act(async () => root.render(<><AppearanceFile /><DraftProbe /></>)); };
const row = (key: string) => host.querySelector<HTMLElement>(`[data-setting-key="appearance.${key}"]`)!;
const radio = (key: string, label: string) => [...row(key).querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(node => node.textContent === label)!;
const actionButton = (label: string) => [...host.querySelectorAll<HTMLButtonElement>(".studio-actions button")].find(node => node.textContent === label)!;
const press = async (node: HTMLElement) => { await act(async () => node.click()); };
const slide = async (key: string, value: number) => {
  const input = row(key).querySelector<HTMLInputElement>('input[type="range"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const localCard = () => host.querySelector<HTMLElement>(".studio-wallpapers .cfg-wallpaper-card:last-child")!;
const localPreview = () => localCard().querySelector<HTMLImageElement>("img.cfg-wallpaper-preview");
const selectWallpaper = async (path: string, enabled = true) => {
  await act(async () => setPrefs({ background: { ...getPrefs().background, path, enabled } }));
};

it("previews a theme on the window without saving, and Cancel restores the saved appearance", async () => {
  await act(async () => setPrefs({ theme: "dark", darkTheme: "graphite" }));
  const saved = structuredClone(getPrefs());
  await render();
  await press(radio("Theme", "Carbon"));
  expect(getPrefs()).toEqual(saved);
  expect(getEffectivePrefs()).toMatchObject({ theme: "dark", darkTheme: "carbon" });
  expect(radio("Theme", "Carbon").getAttribute("aria-checked")).toBe("true");
  expect(host.querySelector(".studio-head [role=status]")?.textContent).toContain("Previewing theme");
  expect(drafts.map(draft => draft.label)).toEqual(["Appearance Studio"]);
  await press(actionButton("Cancel"));
  expect(getPrefs()).toEqual(saved);
  expect(hasWindowPreview()).toBe(false);
  expect(getEffectivePrefs()).toBe(getPrefs());
  expect(drafts).toEqual([]);
  expect(radio("Theme", "Graphite").getAttribute("aria-checked")).toBe("true");
  // Cancel disables itself; focus moves to the Studio heading, not <body>.
  await act(async () => { await new Promise(resolve => requestAnimationFrame(() => resolve(null))); });
  expect(document.activeElement).toBe(host.querySelector(".studio-head h2"));
});

it("applies every Studio change in one preference write and keeps personal choices", async () => {
  await act(async () => setPrefs({ accentColor: "#7788aa", fontFamily: "fira", aiMiniOpacity: 55 }));
  const original = structuredClone(getPrefs());
  await render();
  const write = vi.spyOn(preferences, "setPrefs");
  await press(radio("Theme", "Pitch Black"));
  await slide("Letter spacing", 1.5);
  await press(radio("Density", "Compact"));
  expect(write).not.toHaveBeenCalled();
  await press(actionButton("Apply"));
  expect(write).toHaveBeenCalledTimes(1);
  // Only values that differ from what is saved: theme was already dark.
  expect(write).toHaveBeenCalledWith({ darkTheme: "pitch-black", terminalLetterSpacing: 1.5, interfaceDensity: "compact" });
  expect(getPrefs()).toEqual({ ...original, theme: "dark", darkTheme: "pitch-black", terminalLetterSpacing: 1.5, interfaceDensity: "compact" });
  expect(hasWindowPreview()).toBe(false);
  expect(host.querySelector(".studio-head [role=status]")?.textContent).toBe("Applied and saved.");
  expect(actionButton("Apply").disabled).toBe(true);
});

it("switches all four themes from the keyboard without resetting accent, fonts or wallpaper", async () => {
  await act(async () => setPrefs({ accentColor: "#7788aa", fontFamily: "fira", background: { ...getPrefs().background, path: builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id), enabled: true } }));
  const original = structuredClone(getPrefs());
  await render();
  expect([...row("Theme").querySelectorAll('[role="radio"]')].map(node => node.textContent)).toEqual(["Carbon", "Graphite", "Pitch Black", "Light"]);
  const key = async (name: string) => {
    const checked = row("Theme").querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')!;
    await act(async () => checked.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })));
    const focused = document.activeElement?.textContent;
    await press(actionButton("Apply"));
    return focused;
  };
  await press(radio("Theme", "Carbon")); await press(actionButton("Apply"));
  expect(await key("ArrowRight")).toBe("Graphite");
  expect(getPrefs()).toEqual({ ...original, theme: "dark", darkTheme: "graphite" });
  expect(await key("ArrowRight")).toBe("Pitch Black");
  expect(getPrefs()).toEqual({ ...original, theme: "dark", darkTheme: "pitch-black" });
  expect(await key("ArrowRight")).toBe("Light");
  expect(getPrefs()).toEqual({ ...original, theme: "light", darkTheme: "pitch-black" });
  expect(await key("ArrowRight")).toBe("Carbon");
  expect(getPrefs()).toEqual({ ...original, theme: "dark", darkTheme: "carbon" });
});

it("previews terminal typography, padding and cursor on the stage only", async () => {
  const saved = structuredClone(getPrefs());
  await render();
  await slide("Terminal size", 17);
  await slide("Line height", 1.4);
  await press(radio("Terminal padding", "Custom"));
  await slide("Side padding", 8);
  await press(radio("Cursor shape", "Underline"));
  await press(radio("Cursor colour", "Custom"));
  expect(stage.prefs).toMatchObject({ terminalFontSize: 17, terminalLineHeight: 1.4, terminalPaddingMode: "custom", terminalPadding: 8, terminalCursorStyle: "underline", terminalCursorColor: saved.accentColor });
  expect(stage.padding).toBe("14px 8px 10px");
  expect(getPrefs()).toEqual(saved);
  // Terminal-only keys never reach the window preview.
  expect(getEffectivePrefs()).toBe(getPrefs());
});

it("offers the icon preference beside density, previews it on the window and saves it only on Apply", async () => {
  const saved = structuredClone(getPrefs());
  await render();
  const interfaceRows = [...row("Density").parentElement!.querySelectorAll<HTMLElement>("[data-setting-key]")].map(node => node.dataset.settingKey);
  expect(interfaceRows).toEqual(["appearance.Interface font", "appearance.Density", "appearance.Icons", "appearance.Animations"]);
  expect([...row("Icons").querySelectorAll('[role="radio"]')].map(node => node.textContent)).toEqual(["Semantic", "Monochrome"]);
  expect(radio("Icons", "Semantic").getAttribute("aria-checked")).toBe("true");
  await press(radio("Icons", "Monochrome"));
  // The window preview carries it (windowChrome sets data-icons from it); nothing is saved yet.
  expect(getEffectivePrefs().interfaceIcons).toBe("mono");
  expect(getPrefs()).toEqual(saved);
  expect(host.querySelector(".studio-head [role=status]")?.textContent).toContain("Previewing icons");
  const write = vi.spyOn(preferences, "setPrefs");
  await press(actionButton("Apply"));
  expect(write).toHaveBeenCalledWith({ interfaceIcons: "mono" });
  expect(getPrefs()).toEqual({ ...saved, interfaceIcons: "mono" });
  expect(searchSettings("monochrome icons")).toEqual(expect.arrayContaining([expect.objectContaining({ area: "appearance", target: "appearance.Icons" })]));
});

it("keeps interface typography independent of terminal and editor text", async () => {
  await render();
  const before = terminalOptionsFor(getPrefs());
  await press(radio("Interface font", "Inter"));
  expect(getEffectivePrefs().interfaceFont).toBe("inter");
  expect(terminalOptionsFor(stage.prefs!)).toEqual(before);
  await press(actionButton("Apply"));
  expect(getPrefs().interfaceFont).toBe("inter");
  expect(terminalOptionsFor(getPrefs())).toEqual(before);
});

it("resets Studio settings to defaults as a reversible draft and keeps the chosen wallpaper file", async () => {
  const path = builtInWallpaperPath(BUILT_IN_WALLPAPERS[1].id);
  await act(async () => setPrefs({ theme: "light", accentColor: "#123456", terminalFontSize: 18, interfaceDensity: "compact", background: { ...getPrefs().background, path, enabled: true, opacity: 40 }, aiMiniOpacity: 60 }));
  const saved = structuredClone(getPrefs());
  await render();
  await press(actionButton("Reset to defaults"));
  expect(getPrefs()).toEqual(saved);
  const fresh = validatePreferences({});
  expect(stage.prefs).toMatchObject({ theme: fresh.theme, darkTheme: fresh.darkTheme, accentColor: fresh.accentColor, terminalFontSize: fresh.terminalFontSize, interfaceDensity: "comfortable" });
  expect(stage.prefs!.background).toEqual({ ...fresh.background, path, dir: saved.background.dir });
  await press(actionButton("Apply"));
  expect(getPrefs()).toMatchObject({ theme: fresh.theme, darkTheme: fresh.darkTheme, terminalFontSize: fresh.terminalFontSize, interfaceDensity: "comfortable", aiMiniOpacity: 60 });
  expect(getPrefs().background.path).toBe(path);
});

it("clears the window preview when the Studio is closed without applying", async () => {
  await render();
  await press(radio("Theme", "Light"));
  expect(hasWindowPreview()).toBe(true);
  await act(async () => root.render(<DraftProbe />));
  expect(hasWindowPreview()).toBe(false);
  expect(drafts).toEqual([]);
});

it("offers the ANSI palette in Pitch Black only and drafts the choice", async () => {
  await render();
  const option = (value: string) => row("Terminal palette").querySelector<HTMLInputElement>(`input[value="${value}"]`)!;
  expect(option("rose").disabled).toBe(true);
  expect(row("Terminal palette").textContent).toContain("Available with Pitch Black");
  await press(radio("Theme", "Pitch Black"));
  expect(option("rose").disabled).toBe(false);
  await act(async () => option("rose").click());
  expect(stage.prefs!.terminalTheme).toBe("rose");
  expect(getPrefs().terminalTheme).toBe(defaults.terminalTheme);
  await press(actionButton("Apply"));
  expect(getPrefs()).toMatchObject({ darkTheme: "pitch-black", terminalTheme: "rose" });
});

it("does not read a local file for an empty or bundled wallpaper", async () => {
  await selectWallpaper(""); await render();
  expect(readFileBase64).not.toHaveBeenCalled(); expect(localPreview()).toBeNull();
  await selectWallpaper(builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id));
  expect(readFileBase64).not.toHaveBeenCalled();
  expect(host.querySelector(".studio-wallpapers .cfg-wallpaper-card.is-selected")?.textContent).toContain(BUILT_IN_WALLPAPERS[0].name);
});

it("previews a chosen local image by name only and ignores late or failed old reads", async () => {
  const resolve = new Map<string, (url: string) => void>();
  vi.mocked(readFileBase64).mockImplementation(path => new Promise(done => resolve.set(path, done)));
  await selectWallpaper("/fixture/first.png"); await render();
  await selectWallpaper("/fixture/second.png");
  await act(async () => resolve.get("/fixture/second.png")!("data:image/png;base64,c2Vjb25k"));
  await act(async () => resolve.get("/fixture/first.png")!("data:image/png;base64,Zmlyc3Q="));
  expect(localPreview()?.getAttribute("src")).toContain("c2Vjb25k");
  expect(localPreview()?.getAttribute("src")).not.toContain("Zmlyc3Q=");
  expect(host.textContent).toContain("second.png");
  expect(host.textContent).not.toContain("/fixture/");
});

it("shows a safe actionable read error without file contents", async () => {
  vi.mocked(readFileBase64).mockRejectedValueOnce(new Error("private fixture contents"));
  await selectWallpaper("/fixture/missing.png"); await render();
  await act(async () => {});
  expect(host.textContent).toContain("Cannot be shown — choose again");
  expect(localCard().title).toBe("Glyph could not read “missing.png”. Choose it again, or pick another wallpaper.");
  expect(host.textContent).not.toContain("private fixture contents");
  expect(localCard().title).not.toContain("private fixture contents");
});

it("drafts a picked image and wallpaper effects until Apply", async () => {
  vi.mocked(openDialog).mockResolvedValueOnce("/fixture/picked.png");
  vi.mocked(readFileBase64).mockResolvedValue("data:image/png;base64,cGlja2Vk");
  const saved = structuredClone(getPrefs());
  await render();
  await press(host.querySelector<HTMLButtonElement>(".studio-wallpapers .cfg-wallpaper-card:last-child")!);
  await slide("Wallpaper blur", 6);
  await press(radio("Wallpaper fit", "Fit"));
  expect(getPrefs()).toEqual(saved);
  expect(getEffectivePrefs().background).toMatchObject({ enabled: true, path: "/fixture/picked.png", blur: 6, fit: "contain" });
  await press(actionButton("Apply"));
  expect(getPrefs().background).toMatchObject({ enabled: true, path: "/fixture/picked.png", blur: 6, fit: "contain" });
});

it("keeps the flat layout without presenting unsupported panel effect controls", async () => {
  await act(async () => setPrefs({ frostedGlass: true, panelGaps: 11, panelGapStyle: "dots", panelShadows: true, activePanelGlow: true, neonBorderGlow: true }));
  await render();
  expect(host.textContent).not.toMatch(/frosted panels|11px gaps/);
  for (const label of ["Frosted glass", "Neon border glow", "Panel shadows", "Active panel glow", "Panel gaps", "Gap pattern"]) {
    expect(host.querySelector(`[data-setting-key="appearance.${label}"]`)).toBeNull();
  }
  expect(getPrefs()).toMatchObject({ frostedGlass: true, panelGaps: 11, panelGapStyle: "dots", panelShadows: true, activePanelGlow: true, neonBorderGlow: true });
});

it("keeps every appearance control available and gives each search target exactly one row", async () => {
  await render();
  const targets = searchSettings("appearance").map(result => result.target).filter(Boolean) as string[];
  expect(targets.length).toBeGreaterThanOrEqual(20);
  for (const target of targets) expect(host.querySelectorAll(`[data-setting-key="${target}"]`), target).toHaveLength(1);
  for (const key of ["Theme", "Accent", "Interface font", "Density", "Animations", "Terminal font", "Terminal size", "Line height", "Letter spacing", "Bold text", "Terminal padding", "Cursor shape", "Cursor blink", "Cursor colour", "Wallpaper", "Wallpaper opacity", "Wallpaper blur", "Wallpaper fit", "Editor opacity", "Dock", "Conversation text", "AI opacity", "AI blur", "Background dim", "Background style", "Background color", "Wallpaper folder", "Custom CSS"]) {
    expect(row(key), key).not.toBeNull();
  }
});

it("keeps Ask Glyph, folder and Custom CSS controls immediate while effects stay in disclosures", async () => {
  await render();
  const effects = host.querySelector<HTMLDetailsElement>(".appearance-composer-background")!;
  expect(effects.open).toBe(false);
  for (const key of ["AI opacity", "AI blur", "Background dim", "Background style", "Background color"]) expect(row(key).closest("details")).toBe(effects);
  for (const key of ["Theme", "Accent", "Animations", "Dock", "Conversation text", "Wallpaper"]) expect(row(key).closest("details")).toBeNull();
  expect(row("Wallpaper folder").closest("details")?.open).toBe(false);
  expect(row("Custom CSS").closest("details")?.open).toBe(false);
  await press(radio("Dock", "Left"));
  expect(getPrefs().aiPanelDock).toBe("left");
});

it("disables presets while the Studio has a draft and applies Pitch Black when clean", async () => {
  await render();
  const preset = () => [...host.querySelectorAll<HTMLButtonElement>(".appearance-preset-apply")].find(button => button.textContent?.includes("Pitch Black"))!;
  expect(preset().closest("details")?.open).toBe(false);
  await press(radio("Theme", "Light"));
  expect(preset().disabled).toBe(true);
  expect(host.querySelector(".appearance-preset-options")?.textContent).toContain("Apply or cancel your Studio changes");
  await press(actionButton("Cancel"));
  await press(preset());
  expect(getPrefs()).toMatchObject({ theme: "dark", darkTheme: "pitch-black", aiMiniOpacity: 100, background: { enabled: false } });
  expect(radio("Theme", "Pitch Black").getAttribute("aria-checked")).toBe("true");
});

it("does not change saved wallpaper or AI customizations when sections are opened", async () => {
  await act(async () => setPrefs({
    background: { ...getPrefs().background, enabled: false, path: builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id), dir: "/fixture/wallpapers", opacity: 35, blur: 4, fit: "contain" },
    editorWallpaperOpacity: 20, aiMiniOpacity: 45, aiMiniBgBlur: 8, aiMiniBgDim: 30,
    aiComposerBgStyle: "gradient", aiComposerBgColor: "#123456", aiPanelDock: "left",
    aiFontSizeMode: "custom", aiMiniFontSize: 14,
  }));
  const saved = structuredClone(getPrefs());
  await render();
  for (const details of host.querySelectorAll("details")) { details.open = true; details.open = false; }
  expect(getPrefs()).toEqual(saved);
  expect(host.querySelector(".appearance-wallpaper-options > summary small")?.textContent).toBe("wallpapers");
  expect(row("Custom text size").closest("details")).toBeNull();
});

it("keeps the wallpaper cards as toggle buttons in one labelled group", async () => {
  await selectWallpaper(builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id)); await render();
  const gallery = host.querySelector<HTMLElement>(".studio-wallpapers")!;
  expect(gallery.getAttribute("role")).toBe("group");
  expect(gallery.getAttribute("aria-label")).toBe("Wallpapers");
  const cards = [...gallery.querySelectorAll<HTMLButtonElement>(".cfg-wallpaper-card")];
  expect(cards.length).toBe(BUILT_IN_WALLPAPERS.length + 1);
  // No role overrides the native button, so aria-pressed is announced as a toggle.
  for (const card of cards) {
    expect(card.tagName).toBe("BUTTON");
    expect(card.hasAttribute("role")).toBe(false);
    expect(card.hasAttribute("aria-pressed")).toBe(true);
  }
  expect(cards.filter((card) => card.getAttribute("aria-pressed") === "true").map((card) => card.textContent)).toEqual([expect.stringContaining(BUILT_IN_WALLPAPERS[0].name)]);
});
