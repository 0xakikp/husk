// @vitest-environment happy-dom
import { act, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(async () => null) }));
vi.mock("../toast/store", () => ({ toast: vi.fn() }));
vi.mock("../settings/settingsNavigation", () => ({ openSettingsTo: vi.fn() }));
vi.mock("../fs", () => ({ readDir: vi.fn(async () => []), readFileBase64: vi.fn() }));

import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { setWindowPreview } from "../settings/appearancePreview";
import { getPrefs, setPrefs } from "../settings/preferences";
import { openSettingsTo } from "../settings/settingsNavigation";
import { BUILT_IN_WALLPAPERS, builtInWallpaperPath } from "../settings/wallpapers";
import { AppearanceMenuTrigger, AppearanceSubmenu } from "./TerminalAppearanceMenu";

const original = structuredClone(getPrefs());
let root: Root;
let host: HTMLDivElement;
const onDone = vi.fn();
const onBack = vi.fn();

function Harness({ focusFirst = false }: { focusFirst?: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ focusFirst: boolean } | null>(focusFirst ? { focusFirst: true } : null);
  return (
    <>
      <div className="ectx-menu" role="menu" aria-label="Terminal">
        <AppearanceMenuTrigger open={open !== null} triggerRef={trigger} onOpen={(first) => setOpen({ focusFirst: first })} onToggle={() => setOpen(open ? null : { focusFirst: false })} />
      </div>
      {open ? <AppearanceSubmenu triggerRef={trigger} focusFirst={open.focusFirst} onBack={() => { onBack(); setOpen(null); }} onDone={onDone} /> : null}
    </>
  );
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  onDone.mockReset();
  onBack.mockReset();
  vi.mocked(openDialog).mockReset().mockResolvedValue(null);
  setWindowPreview(null);
  setPrefs({ theme: "dark", darkTheme: "carbon", interfaceIcons: "semantic", background: { ...original.background, path: "", dir: "", enabled: false } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  setWindowPreview(null);
  setPrefs({ theme: original.theme, darkTheme: original.darkTheme, interfaceIcons: original.interfaceIcons, background: original.background });
});

const submenu = () => document.querySelector<HTMLElement>('[role="menu"][aria-label="Appearance"]');
const item = (name: string) => [...submenu()!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes(name))!;
const trigger = () => host.querySelector<HTMLButtonElement>("[data-submenu-trigger]")!;
const press = async (node: HTMLElement) => { await act(async () => { node.click(); }); };
const key = async (target: HTMLElement, key: string) => {
  await act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
};

it("opens from its parent item and marks the current theme", async () => {
  await act(async () => root.render(<Harness />));
  expect(trigger().getAttribute("aria-haspopup")).toBe("menu");
  expect(trigger().getAttribute("aria-expanded")).toBe("false");
  await press(trigger());
  expect(trigger().getAttribute("aria-expanded")).toBe("true");
  const themes = [...submenu()!.querySelectorAll('[role="group"][aria-labelledby$="-theme"] [role="menuitemradio"]')];
  expect(submenu()!.textContent).not.toContain("Graphite");
  expect(themes.map((node) => [node.textContent, node.getAttribute("aria-checked")])).toEqual([
    ["Carbon", "true"], ["Pitch Black", "false"], ["Light", "false"],
  ]);
  expect(submenu()!.textContent).toContain("Open Appearance Studio…");
});

it("switches theme at once and closes the menu", async () => {
  await act(async () => root.render(<Harness />));
  await press(trigger());
  await press(item("Pitch Black"));
  expect(getPrefs()).toMatchObject({ theme: "dark", darkTheme: "pitch-black" });
  expect(onDone).toHaveBeenCalledWith(false);
});

it("offers Icons after Theme with the Studio's wording, marks the current choice and applies the other at once", async () => {
  await act(async () => root.render(<Harness />));
  await press(trigger());
  const group = submenu()!.querySelector<HTMLElement>('[role="group"][aria-labelledby$="-icons"]')!;
  expect(group.querySelector(".husk-context-menu-label")?.textContent).toBe("Icons");
  const choices = [...group.querySelectorAll('[role="menuitemradio"]')];
  expect(choices.map((node) => [node.textContent, node.getAttribute("aria-checked")])).toEqual([["Semantic", "true"], ["Monochrome", "false"]]);
  // Theme keeps its place first; Icons follow it, before Wallpaper.
  const labels = [...submenu()!.querySelectorAll(".husk-context-menu-label")].map((node) => node.textContent);
  expect(labels).toEqual(["Theme", "Icons", "Wallpaper"]);
  await press(item("Monochrome"));
  expect(getPrefs().interfaceIcons).toBe("mono");
  expect(getPrefs()).toMatchObject({ theme: "dark", darkTheme: "carbon" });
  expect(onDone).toHaveBeenCalledWith(false);
});

it("lists the built-in wallpapers with thumbnails and applies one", async () => {
  await act(async () => root.render(<Harness />));
  await press(trigger());
  const wallpaper = BUILT_IN_WALLPAPERS[2];
  const row = item(wallpaper.name);
  expect(row.getAttribute("role")).toBe("menuitemradio");
  expect(row.querySelector<HTMLElement>(".ectx-thumb")?.style.backgroundImage).toContain(wallpaper.thumb);
  await press(row);
  expect(getPrefs().background).toMatchObject({ path: builtInWallpaperPath(wallpaper.id), enabled: true });
});

it("offers Show wallpaper only once a wallpaper is chosen, and toggles it", async () => {
  await act(async () => root.render(<Harness />));
  await press(trigger());
  expect(item("Show wallpaper").disabled).toBe(true);
  await act(async () => setPrefs({ background: { ...getPrefs().background, path: "/fixture/mine.png", enabled: true } }));
  expect(item("Show wallpaper").disabled).toBe(false);
  expect(item("Show wallpaper").getAttribute("aria-checked")).toBe("true");
  // The chosen local image is listed by name, never by path.
  expect(item("mine.png").getAttribute("aria-checked")).toBe("true");
  expect(submenu()!.textContent).not.toContain("/fixture/");
  await press(item("Show wallpaper"));
  expect(getPrefs().background).toMatchObject({ path: "/fixture/mine.png", enabled: false });
});

it("moves into the submenu from the keyboard and back with ArrowLeft or Escape", async () => {
  await act(async () => root.render(<Harness />));
  trigger().focus();
  await key(trigger(), "ArrowRight");
  expect(document.activeElement?.textContent).toBe("Carbon");
  await key(document.activeElement as HTMLElement, "ArrowDown");
  expect(document.activeElement?.textContent).toBe("Pitch Black");
  await key(document.activeElement as HTMLElement, "ArrowLeft");
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(submenu()).toBeNull();

  await key(trigger(), "Enter");
  await key(document.activeElement as HTMLElement, "Escape");
  expect(onBack).toHaveBeenCalledTimes(2);
  expect(onDone).not.toHaveBeenCalled();
});

it("closes the whole menu with Tab", async () => {
  await act(async () => root.render(<Harness focusFirst />));
  await key(document.activeElement as HTMLElement, "Tab");
  expect(onDone).toHaveBeenCalledTimes(1);
});

it("holds appearance changes while the Appearance Studio previews a draft", async () => {
  setWindowPreview({ theme: "light" });
  await act(async () => root.render(<Harness />));
  await press(trigger());
  expect(submenu()!.textContent).toContain("Apply or cancel your Appearance Studio changes first.");
  for (const name of ["Pitch Black", "Monochrome", "Next wallpaper", "Choose image…"]) expect(item(name).disabled, name).toBe(true);
  expect(item("Open Appearance Studio…").disabled).toBe(false);
  await press(item("Open Appearance Studio…"));
  expect(openSettingsTo).toHaveBeenCalledWith("appearance");
  expect(onDone).toHaveBeenCalledWith(true);
});

it("opens the image picker after closing the menu", async () => {
  await act(async () => root.render(<Harness />));
  await press(trigger());
  await press(item("Choose image…"));
  expect(onDone).toHaveBeenCalledWith(false);
  expect(openDialog).toHaveBeenCalledTimes(1);
});
