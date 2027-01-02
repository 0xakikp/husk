// @vitest-environment happy-dom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Prefs } from "./preferences";
const fixture = vi.hoisted(() => ({ prefs: {} as Prefs }));
vi.mock("./preferences", () => ({ usePrefs: () => fixture.prefs, getPrefs: () => fixture.prefs, subscribePrefs: () => () => {} }));
import { applyWindowChrome, useWindowChrome } from "./windowChrome";
import { fontStack } from "../styles/fonts";
let root: Root, host: HTMLDivElement;
let reduced = false;
let listeners: Set<() => void>;
let media: MediaQueryList;
function Chrome() { useWindowChrome(); return null; }
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  fixture.prefs = { theme: "dark", darkTheme: "carbon", fontFamily: "jetbrains", accentColor: "#11c700", panelGaps: 8, activePanelGlow: true, customCSS: ".fixture { color: red; }", animationsEnabled: true } as Prefs;
  reduced = false;
  listeners = new Set();
  media = {
    get matches() { return reduced; },
    addEventListener: vi.fn((_type, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type, listener: () => void) => listeners.delete(listener)),
    addListener: vi.fn((listener: () => void) => listeners.add(listener)),
    removeListener: vi.fn((listener: () => void) => listeners.delete(listener)),
  } as unknown as MediaQueryList;
  vi.spyOn(window, "matchMedia").mockReturnValue(media);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  expect(listeners.size).toBe(0);
  host.remove();
  document.getElementById("husk-custom-css")?.remove();
  delete document.documentElement.dataset.motion;
  delete document.documentElement.dataset.darkTheme;
  delete document.documentElement.dataset.glyph;
  delete document.documentElement.dataset.icons;
  delete document.documentElement.dataset.density;
});

it("names Monochrome icons in data-icons on <html>, the way density is named, and removes it for Semantic", async () => {
  fixture.prefs = { ...fixture.prefs, interfaceDensity: "compact", interfaceIcons: "semantic" };
  applyWindowChrome(fixture.prefs);
  expect(document.documentElement.dataset.density).toBe("compact");
  expect(document.documentElement.hasAttribute("data-icons")).toBe(false);
  fixture.prefs = { ...fixture.prefs, interfaceIcons: "mono" };
  applyWindowChrome(fixture.prefs);
  expect(document.documentElement.dataset.icons).toBe("mono");
  // Live: the hook follows the preference without a restart, both ways.
  await act(async () => root.render(<Chrome />));
  fixture.prefs = { ...fixture.prefs, interfaceIcons: "semantic" };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.hasAttribute("data-icons")).toBe(false);
  fixture.prefs = { ...fixture.prefs, interfaceIcons: "mono" };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.dataset.icons).toBe("mono");
  // Theme and density are untouched by the icon choice.
  expect(document.documentElement.dataset.glyph).toBe("carbon");
  expect(document.documentElement.dataset.density).toBe("compact");
});

it("names the appearance in data-glyph so every theme gets the CORE treatment, keeping personal accent and terminal font", async () => {
  fixture.prefs = { ...fixture.prefs, darkTheme: "pitch-black" };
  applyWindowChrome(fixture.prefs);
  expect(document.documentElement.dataset.glyph).toBe("pitch-black");
  await act(async () => root.render(<Chrome />));
  fixture.prefs = { ...fixture.prefs, darkTheme: "carbon" };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.dataset.darkTheme).toBe("carbon");
  expect(document.documentElement.dataset.glyph).toBe("carbon");
  expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#11c700");
  expect(document.documentElement.style.getPropertyValue("--font-mono")).toBe(fontStack(fixture.prefs.fontFamily));
  fixture.prefs = { ...fixture.prefs, theme: "light" };
  await act(async () => root.render(<Chrome />));
  // Light is its own appearance; the remembered dark choice is kept for later.
  expect(document.documentElement.dataset.glyph).toBe("light");
  expect(document.documentElement.dataset.darkTheme).toBe("carbon");
  fixture.prefs = { ...fixture.prefs, theme: "dark", darkTheme: "pitch-black" };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.dataset.glyph).toBe("pitch-black");
  fixture.prefs = { ...fixture.prefs, darkTheme: "unknown" as Prefs["darkTheme"] };
  applyWindowChrome(fixture.prefs);
  expect(document.documentElement.dataset.darkTheme).toBe("carbon");
  expect(document.documentElement.dataset.glyph).toBe("carbon");
});

it("applies the same theme, font, accent, panel effects, and custom CSS before mounting", () => {
  applyWindowChrome(fixture.prefs);
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(document.documentElement.dataset.darkTheme).toBe("carbon");
  expect(document.documentElement.dataset.motion).toBe("on");
  expect(document.documentElement.style.getPropertyValue("--font-mono")).toBe(fontStack(fixture.prefs.fontFamily));
  expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#11c700");
  expect(document.documentElement.style.getPropertyValue("--accent-rgb")).toBe("17 199 0");
  expect(document.documentElement.style.getPropertyValue("--panel-gaps")).toBe("8px");
  expect(document.documentElement.style.getPropertyValue("--active-gap-glow")).toContain("var(--accent)");
  expect(document.querySelectorAll("#husk-custom-css")).toHaveLength(1);
  expect(document.getElementById("husk-custom-css")?.textContent).toBe(fixture.prefs.customCSS);
});

it("updates the dark surface live, remembers it in light mode and cleanly returns to carbon", async () => {
  await act(async () => root.render(<Chrome />));
  fixture.prefs = { ...fixture.prefs, darkTheme: "pitch-black" };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.dataset.darkTheme).toBe("pitch-black");
  expect(document.documentElement.dataset.theme).toBe("dark");
  const accent = document.documentElement.style.getPropertyValue("--accent");
  const mono = document.documentElement.style.getPropertyValue("--font-mono");
  fixture.prefs = { ...fixture.prefs, theme: "light" };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(document.documentElement.dataset.darkTheme).toBe("pitch-black");
  fixture.prefs = { ...fixture.prefs, theme: "dark", darkTheme: "carbon" };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.dataset.darkTheme).toBe("carbon");
  expect(document.documentElement.style.getPropertyValue("--accent")).toBe(accent);
  expect(document.documentElement.style.getPropertyValue("--font-mono")).toBe(mono);
  // Surface tokens belong to CSS, so removing the selector leaves no stale
  // inline overrides in either app window.
  expect(document.documentElement.style.getPropertyValue("--bg")).toBe("");
});

it.each([undefined, "graphite"])("uses Carbon for older windows with dark variant %j", darkTheme => {
  applyWindowChrome({ ...fixture.prefs, darkTheme } as unknown as Prefs);
  expect(document.documentElement.dataset.darkTheme).toBe("carbon");
});

it("applies user and OS motion policy before either window mounts", () => {
  reduced = true;
  applyWindowChrome(fixture.prefs);
  expect(document.documentElement.dataset.motion).toBe("off");
  reduced = false;
  applyWindowChrome({ ...fixture.prefs, animationsEnabled: false });
  expect(document.documentElement.dataset.motion).toBe("off");
  expect(fixture.prefs.animationsEnabled).toBe(true);
});

it("reacts to live OS changes and the app setting without changing saved preference", async () => {
  await act(async () => root.render(<Chrome />));
  expect(listeners.size).toBe(1);
  reduced = true;
  for (const listener of listeners) listener();
  expect(document.documentElement.dataset.motion).toBe("off");
  expect(fixture.prefs.animationsEnabled).toBe(true);
  reduced = false;
  for (const listener of listeners) listener();
  expect(document.documentElement.dataset.motion).toBe("on");
  fixture.prefs = { ...fixture.prefs, animationsEnabled: false };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.dataset.motion).toBe("off");
  expect(listeners.size).toBe(1);
  reduced = true;
  for (const listener of listeners) listener();
  reduced = false;
  for (const listener of listeners) listener();
  expect(document.documentElement.dataset.motion).toBe("off");
  fixture.prefs = { ...fixture.prefs, animationsEnabled: true };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.dataset.motion).toBe("on");
});

it("cleans up StrictMode and multiple consumers without removing another consumer's listener", async () => {
  await act(async () => root.render(<StrictMode><Chrome key="main" /><Chrome key="settings" /></StrictMode>));
  expect(listeners.size).toBe(2);
  await act(async () => root.render(<StrictMode><Chrome key="main" /></StrictMode>));
  expect(listeners.size).toBe(1);
  reduced = true;
  for (const listener of listeners) listener();
  expect(document.documentElement.dataset.motion).toBe("off");
  await act(async () => root.render(null));
  expect(listeners.size).toBe(0);
});

it("supports and cleans up legacy embedded WebKit media listeners", async () => {
  Object.assign(media, { addEventListener: undefined, removeEventListener: undefined });
  await act(async () => root.render(<Chrome />));
  expect(media.addListener).toHaveBeenCalledTimes(1);
  expect(listeners.size).toBe(1);
  reduced = true;
  for (const listener of listeners) listener();
  expect(document.documentElement.dataset.motion).toBe("off");
  await act(async () => root.render(null));
  expect(media.removeListener).toHaveBeenCalledTimes(1);
  expect(listeners.size).toBe(0);
});

it("reactively updates standalone chrome and removes cleared custom CSS without duplicate styles", async () => {
  await act(async () => root.render(<Chrome />));
  const style = document.getElementById("husk-custom-css");
  fixture.prefs = { ...fixture.prefs, accentColor: "#ff3366", theme: "light", fontFamily: "fira", panelGaps: 12, activePanelGlow: false, customCSS: ".fixture { color: blue; }" };
  await act(async () => root.render(<Chrome />));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(document.documentElement.style.getPropertyValue("--font-mono")).toBe(fontStack("fira"));
  expect(document.documentElement.style.getPropertyValue("--accent-rgb")).toBe("255 51 102");
  expect(document.documentElement.style.getPropertyValue("--active-gap-glow")).toBe("transparent");
  expect(document.getElementById("husk-custom-css")).toBe(style);
  expect(style?.textContent).toBe(".fixture { color: blue; }");
  fixture.prefs = { ...fixture.prefs, customCSS: "" };
  await act(async () => root.render(<Chrome />));
  expect(document.getElementById("husk-custom-css")).toBeNull();
});
