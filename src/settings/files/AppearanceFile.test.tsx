// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("../nativeConfig", () => ({ persistNativeConfigSection: vi.fn(), subscribeNativeConfigDocument: () => () => {} }));
vi.mock("../../fs", () => ({ readFileBase64: vi.fn(), readDir: vi.fn(async () => []) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(async () => null) }));
import { AppearanceFile } from "./AppearanceFile";
import { getPrefs, hydratePrefsFromNative, setPrefs } from "../preferences";
import { BUILT_IN_WALLPAPERS, builtInWallpaperPath } from "../wallpapers";
import { readFileBase64 } from "../../fs";
import { searchSettings } from "../settingsSearch";

const defaults = getPrefs();
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  hydratePrefsFromNative(defaults, []);
  vi.mocked(readFileBase64).mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const thumbnail = () => (host.querySelector(".appearance-wallpaper-status-preview") as HTMLElement).style.backgroundImage;
const preview = thumbnail;
const select = async (path: string, enabled = true) => {
  await act(async () => setPrefs({ background: { ...getPrefs().background, path, enabled } }));
};
const render = async () => { await act(async () => root.render(<AppearanceFile />)); };

it("does not read a local file for an empty or bundled wallpaper", async () => {
  await select(""); await render();
  expect(readFileBase64).not.toHaveBeenCalled(); expect(preview()).toBe("");
  await select(builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id));
  expect(readFileBase64).not.toHaveBeenCalled();
  expect(preview()).toContain(BUILT_IN_WALLPAPERS[0].src);
});

it("uses the selected local image for the wallpaper thumbnail, without a redundant live-look panel", async () => {
  vi.mocked(readFileBase64).mockResolvedValue("data:image/png;base64,Zmlyc3Q=");
  await select("/fixture/wallpaper.png"); await render();
  expect(readFileBase64).toHaveBeenCalledWith("/fixture/wallpaper.png");
  expect(preview()).toContain("data:image/png;base64,Zmlyc3Q=");
  expect(host.querySelector(".appearance-current-look")).toBeNull();
});

it("does not show an old image while another image is loading or after it resolves late", async () => {
  const resolve = new Map<string, (url: string) => void>();
  vi.mocked(readFileBase64).mockImplementation(path => new Promise(done => resolve.set(path, done)));
  await select("/fixture/first.png"); await render();
  await select("/fixture/second.png");
  expect(preview()).toBe(""); expect(thumbnail()).toBe("");
  await act(async () => resolve.get("/fixture/second.png")!("data:image/png;base64,c2Vjb25k"));
  await act(async () => resolve.get("/fixture/first.png")!("data:image/png;base64,Zmlyc3Q="));
  expect(preview()).toContain("c2Vjb25k"); expect(thumbnail()).toContain("c2Vjb25k");
  expect(preview()).not.toContain("Zmlyc3Q=");
});

it("clears a loaded local preview immediately when the selected path changes", async () => {
  vi.mocked(readFileBase64).mockResolvedValueOnce("data:image/png;base64,Zmlyc3Q=").mockImplementation(() => new Promise(() => {}));
  await select("/fixture/first.png"); await render();
  expect(preview()).toContain("Zmlyc3Q=");
  await select("/fixture/second.png");
  expect(preview()).toBe(""); expect(thumbnail()).toBe("");
});

it("shows a safe actionable read error and clears it when a new image succeeds", async () => {
  vi.mocked(readFileBase64).mockRejectedValueOnce(new Error("private fixture contents"));
  await select("/fixture/missing.png"); await render();
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Choose the image again");
  expect(host.textContent).not.toContain("private fixture contents"); expect(preview()).toBe("");
  vi.mocked(readFileBase64).mockResolvedValueOnce("data:image/png;base64,bmV3");
  await select("/fixture/new.png");
  expect(host.querySelector('[role="status"]')).toBeNull(); expect(preview()).toContain("bmV3");
});

it("ignores a rejected old request after switching to a bundled image or clearing the path", async () => {
  let reject!: (reason: Error) => void;
  vi.mocked(readFileBase64).mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
  await select("/fixture/old.png"); await render();
  await select(builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id));
  await act(async () => reject(new Error("old failure")));
  expect(host.querySelector('[role="status"]')).toBeNull();
  expect(preview()).toContain(BUILT_IN_WALLPAPERS[0].src);
  await select(""); expect(preview()).toBe("");
});

it("keeps the chosen thumbnail available while wallpaper rendering is disabled", async () => {
  vi.mocked(readFileBase64).mockResolvedValueOnce("data:image/png;base64,Zml4dHVyZQ==");
  await select("/fixture/off.png", false); await render();
  expect(thumbnail()).toContain("Zml4dHVyZQ==");
  expect(host.querySelector('[data-setting-key="appearance.Enabled"] [role="switch"]')?.getAttribute("aria-checked")).toBe("false");
});

it("does not update a removed preview when its read completes", async () => {
  let finish!: (url: string) => void;
  vi.mocked(readFileBase64).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await select("/fixture/pending.png"); await render();
  await act(async () => root.render(null));
  await act(async () => finish("data:image/png;base64,bGF0ZQ=="));
  expect(host.innerHTML).toBe("");
});

it("keeps the flat layout without presenting unsupported panel effect controls", async () => {
  await act(async () => setPrefs({ frostedGlass: true, panelGaps: 11, panelGapStyle: "dots", panelShadows: true, activePanelGlow: true, neonBorderGlow: true }));
  await render();
  expect(host.querySelector('.appearance-current-look')).toBeNull();
  expect(host.textContent).not.toMatch(/frosted panels|11px gaps/);
  expect(host.querySelector('[aria-label="Theme and color"]')).not.toBeNull();
  for (const label of ["Frosted glass", "Neon border glow", "Panel shadows", "Active panel glow", "Panel gaps", "Gap pattern"]) {
    expect(host.querySelector(`[data-setting-key="appearance.${label}"]`)).toBeNull();
  }
  expect(getPrefs()).toMatchObject({ frostedGlass: true, panelGaps: 11, panelGapStyle: "dots", panelShadows: true, activePanelGlow: true, neonBorderGlow: true });
});

it("keeps wallpaper, accent, animation, and AI customization controls available", async () => {
  await render();
  for (const label of ["Theme", "Accent", "Enabled", "Fit", "Opacity", "Blur", "Editor opacity", "Wallpaper folder", "Animations", "Dock", "AI opacity", "Conversation text", "Background blur", "Background dim", "Background style", "Background color", "Custom CSS"]) {
    expect(host.querySelector(`[data-setting-key="appearance.${label}"]`)).not.toBeNull();
  }
  const animation = host.querySelector<HTMLButtonElement>('[data-setting-key="appearance.Animations"] [role="switch"]')!;
  expect(animation.getAttribute("aria-checked")).toBe("true");
  await act(async () => animation.click());
  expect(getPrefs().animationsEnabled).toBe(false);
});

it("changes the real workspace theme and keeps optional controls in disclosures", async () => {
  await render();
  const theme = host.querySelector<HTMLSelectElement>('[data-setting-key="appearance.Theme"] select')!;
  await act(async () => { theme.value = "light"; theme.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(getPrefs().theme).toBe("light");
  for (const key of ["Fit", "Opacity", "Background blur", "Custom CSS"]) {
    expect(host.querySelector(`[data-setting-key="appearance.${key}"]`)?.closest("details")?.open).toBe(false);
  }
});

it("offers Carbon, Graphite, Pitch Black and Light without resetting personal appearance choices", async () => {
  await act(async () => setPrefs({ accentColor: "#7788aa", fontFamily: "fira", aiMiniOpacity: 55, background: { ...getPrefs().background, path: builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id), enabled: true } }));
  const original = structuredClone(getPrefs());
  await render();
  const theme = host.querySelector<HTMLSelectElement>('[data-setting-key="appearance.Theme"] select')!;
  expect(Array.from(theme.options, option => option.textContent)).toEqual(["Carbon", "Graphite", "Pitch Black", "Light"]);
  const choose = async (value: string) => act(async () => { theme.value = value; theme.dispatchEvent(new Event("change", { bubbles: true })); });
  await choose("pitch-black");
  expect(getPrefs()).toEqual({ ...original, theme: "dark", darkTheme: "pitch-black" });
  expect(theme.value).toBe("pitch-black");
  await choose("light");
  expect(getPrefs()).toEqual({ ...original, theme: "light", darkTheme: "pitch-black" });
  await choose("graphite");
  expect(getPrefs()).toEqual({ ...original, theme: "dark", darkTheme: "graphite" });
  await choose("carbon");
  expect(getPrefs()).toEqual({ ...original, theme: "dark", darkTheme: "carbon" });
  expect(theme.value).toBe("carbon");
});

it("shows four terminal previews only in Pitch Black and remembers the selected palette", async () => {
  await render();
  const palette = () => host.querySelector('[role="radiogroup"][aria-label="Terminal palette"]');
  expect(palette()).toBeNull();
  await act(async () => setPrefs({ theme: "dark", darkTheme: "pitch-black" }));
  expect(palette()?.querySelectorAll("code")).toHaveLength(4);
  await act(async () => palette()!.querySelector<HTMLInputElement>('[value="rose"]')!.click());
  expect(getPrefs().terminalTheme).toBe("rose");
  await act(async () => setPrefs({ theme: "light" }));
  expect(palette()).toBeNull();
  await act(async () => setPrefs({ theme: "dark", darkTheme: "graphite" }));
  expect(palette()).toBeNull();
  await act(async () => setPrefs({ darkTheme: "carbon" }));
  expect(palette()).toBeNull();
  await act(async () => setPrefs({ darkTheme: "pitch-black" }));
  expect(palette()?.querySelector<HTMLInputElement>("input:checked")?.value).toBe("rose");
});

it("exposes the optional Pitch Black preset separately from non-destructive theme selection", async () => {
  await render();
  const preset = Array.from(host.querySelectorAll<HTMLButtonElement>(".appearance-preset-apply")).find(button => button.textContent?.includes("Pitch Black"))!;
  expect(preset).toBeDefined();
  expect(preset.closest("details")?.open).toBe(false);
  await act(async () => preset.click());
  expect(getPrefs()).toMatchObject({ theme: "dark", darkTheme: "pitch-black", aiMiniOpacity: 100, background: { enabled: false } });
  expect(host.querySelector<HTMLSelectElement>('[data-setting-key="appearance.Theme"] select')?.value).toBe("pitch-black");
});

it("keeps daily controls visible and wallpaper in one collapsed optional section", async () => {
  await render();
  for (const key of ["Theme", "Accent", "Animations", "Dock", "Conversation text"]) {
    const row = host.querySelector(`[data-setting-key="appearance.${key}"]`)!;
    expect(row.closest("details")).toBeNull();
  }
  const wallpaper = host.querySelector<HTMLDetailsElement>(".appearance-wallpaper-options")!;
  expect(wallpaper.open).toBe(false);
  expect(wallpaper.querySelector(":scope > summary > span")?.textContent).toBe("Wallpaper");
  expect(wallpaper.querySelector(":scope > summary small")?.textContent).toBe("Off");
  expect(host.querySelectorAll(".appearance-wallpaper-options")).toHaveLength(1);
  for (const key of ["Enabled", "Opacity"]) {
    expect(host.querySelector(`[data-setting-key="appearance.${key}"]`)?.closest("details")).toBe(wallpaper);
  }
  expect(Array.from(wallpaper.querySelectorAll("button")).some(button => button.textContent?.includes("choose image"))).toBe(true);
  expect(host.querySelector(".appearance-wallpaper-gallery")?.closest("details")).toBe(host.querySelector(".appearance-wallpaper-advanced"));
});

it("groups AI background effects separately without hiding dock and text preferences", async () => {
  await render();
  const effects = host.querySelector<HTMLDetailsElement>(".appearance-composer-background")!;
  expect(effects.open).toBe(false);
  for (const key of ["AI opacity", "Background blur", "Background dim", "Background style", "Background color"]) {
    expect(host.querySelector(`[data-setting-key="appearance.${key}"]`)?.closest("details")).toBe(effects);
  }
  expect(host.querySelector('[data-setting-key="appearance.Editor opacity"]')?.textContent).toContain("dark theme");
  expect(host.querySelector('[data-setting-key="appearance.Background blur"]')?.textContent).toContain("Lower opacity");
  expect(host.querySelector('[data-setting-key="appearance.Background color"]')?.textContent).toContain("Solid in dark theme");
});

it("retains unique searchable targets inside nested wallpaper disclosures", async () => {
  await render();
  for (const [query, key] of [["wallpaper folder", "Wallpaper folder"], ["editor opacity", "Editor opacity"], ["background blur", "Background blur"]]) {
    const result = searchSettings(query).find(result => result.target === `appearance.${key}`)!;
    expect(result).toBeDefined();
    const rows = host.querySelectorAll<HTMLElement>(`[data-setting-key="${result.target}"]`);
    expect(rows).toHaveLength(1);
    const parents: HTMLDetailsElement[] = [];
    for (let parent = rows[0].parentElement; parent && parent !== host; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parents.push(parent);
    }
    expect(parents).toHaveLength(key === "Background blur" ? 1 : 2);
    expect(parents.every(parent => !parent.open)).toBe(true);
    // SettingsPage reveals every ancestor, not just the nearest disclosure.
    for (const parent of parents) parent.open = true;
    const control = rows[0].querySelector<HTMLElement>("input, select, textarea, button")!;
    control.focus();
    expect(document.activeElement).toBe(control);
    for (const parent of parents) parent.open = false;
  }
});

it("does not reset saved wallpaper or AI customizations when optional sections are opened", async () => {
  const path = builtInWallpaperPath(BUILT_IN_WALLPAPERS[0].id);
  await act(async () => setPrefs({
    background: { ...getPrefs().background, enabled: false, path, dir: "/fixture/wallpapers", opacity: 35, blur: 4, fit: "contain" },
    editorWallpaperOpacity: 20, aiMiniOpacity: 45, aiMiniBgBlur: 8, aiMiniBgDim: 30,
    aiComposerBgStyle: "gradient", aiComposerBgColor: "#123456", aiPanelDock: "left",
    aiFontSizeMode: "custom", aiMiniFontSize: 14,
  }));
  const saved = structuredClone(getPrefs());
  await render();
  for (const details of host.querySelectorAll("details")) {
    details.open = true;
    details.open = false;
  }
  expect(getPrefs()).toEqual(saved);
  expect(host.querySelector('[data-setting-key="appearance.Custom text size"]')?.closest("details")).toBeNull();
  const enabled = host.querySelector<HTMLButtonElement>('[data-setting-key="appearance.Enabled"] button')!;
  await act(async () => enabled.click());
  expect(getPrefs().background).toEqual({ ...saved.background, enabled: true });
  expect(host.querySelector(".appearance-wallpaper-options > summary small")?.textContent).toBe(BUILT_IN_WALLPAPERS[0].name);
  await act(async () => enabled.click());
  expect(getPrefs()).toEqual(saved);
});
