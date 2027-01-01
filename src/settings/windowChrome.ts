import { useEffect } from "react";
import { fontStack } from "../styles/fonts";
import { applyMotionPreference, REDUCED_MOTION_QUERY } from "../styles/motion";
import { type DarkTheme, type InterfaceFont, type Prefs } from "./preferences";
import { useEffectivePrefs } from "./appearancePreview";

/* Interface typefaces. "theme" removes the override so each theme keeps its
   own (Geist in Carbon, the system face elsewhere). Terminal and editor fonts
   are separate (--font-mono) and never follow this choice. */
const INTERFACE_FONTS: Record<Exclude<InterfaceFont, "theme">, string> = {
  geist: '"Geist Variable", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  inter: '"Inter Variable", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
};

const DARK_THEMES: readonly DarkTheme[] = ["graphite", "pitch-black", "carbon"];

/** Both the workspace and standalone Settings use the same live chrome. */
export function applyWindowChrome(prefs: Prefs, target = document): void {
  const root = target.documentElement;
  applyMotionPreference(prefs.animationsEnabled, target);
  root.dataset.theme = prefs.theme;
  root.dataset.darkTheme = DARK_THEMES.includes(prefs.darkTheme) ? prefs.darkTheme : "graphite";
  // Every appearance gets the Glyph CORE treatment (glyph.css geometry, motion
  // and typography); data-glyph names the appearance so each one supplies its
  // own material tokens. Light is its own appearance, never an inverted dark.
  root.dataset.glyph = prefs.theme === "light" ? "light" : root.dataset.darkTheme;
  root.style.setProperty("--font-mono", fontStack(prefs.fontFamily));
  const interfaceFont = prefs.interfaceFont === "theme" ? null : INTERFACE_FONTS[prefs.interfaceFont];
  for (const property of ["--font-sans", "--glyph-ui"]) {
    if (interfaceFont) root.style.setProperty(property, interfaceFont);
    else root.style.removeProperty(property);
  }
  root.dataset.density = prefs.interfaceDensity;
  // Semantic is the stylesheet's default; only Monochrome needs naming
  // (glyph.css: html[data-icons="mono"] turns every identity hue to slate).
  if (prefs.interfaceIcons === "mono") root.dataset.icons = "mono";
  else delete root.dataset.icons;
  if (prefs.terminalPaddingMode === "custom") {
    root.dataset.terminalPadding = "custom";
    root.style.setProperty("--terminal-pad-x", `${prefs.terminalPadding}px`);
  } else {
    delete root.dataset.terminalPadding;
    root.style.removeProperty("--terminal-pad-x");
  }
  root.style.setProperty("--accent", prefs.accentColor);
  const r = parseInt(prefs.accentColor.slice(1, 3), 16);
  const g = parseInt(prefs.accentColor.slice(3, 5), 16);
  const b = parseInt(prefs.accentColor.slice(5, 7), 16);
  root.style.setProperty("--accent-rgb", `${r} ${g} ${b}`);
  root.style.setProperty("--panel-gaps", `${prefs.panelGaps}px`);
  root.style.setProperty("--active-gap-glow", prefs.activePanelGlow ? "color-mix(in srgb, var(--accent) 20%, transparent)" : "transparent");

  const existing = target.getElementById("husk-custom-css");
  if (!prefs.customCSS) {
    existing?.remove();
    return;
  }
  if (existing?.textContent === prefs.customCSS) return;
  const style = existing ?? target.createElement("style");
  style.id = "husk-custom-css";
  style.textContent = prefs.customCSS;
  if (!existing) target.head.appendChild(style);
}

export function useWindowChrome(): void {
  // Saved preferences plus any Appearance Studio window preview.
  const prefs = useEffectivePrefs();
  useEffect(() => {
    applyWindowChrome(prefs);
  }, [prefs.theme, prefs.darkTheme, prefs.fontFamily, prefs.accentColor, prefs.panelGaps, prefs.activePanelGlow, prefs.customCSS, prefs.animationsEnabled,
    prefs.interfaceFont, prefs.interfaceDensity, prefs.interfaceIcons, prefs.terminalPaddingMode, prefs.terminalPadding]);
  useEffect(() => {
    const query = window.matchMedia?.(REDUCED_MOTION_QUERY);
    const reconcile = () => applyMotionPreference(prefs.animationsEnabled);
    reconcile();
    if (!query) return;
    if (query.addEventListener) {
      query.addEventListener("change", reconcile);
      return () => query.removeEventListener("change", reconcile);
    }
    // Older embedded WebKit versions expose only the legacy listener API.
    query.addListener(reconcile);
    return () => query.removeListener(reconcile);
  }, [prefs.animationsEnabled]);
}
