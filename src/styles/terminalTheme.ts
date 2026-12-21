import type { ITheme } from "@xterm/xterm";
import type { DarkTheme } from "../settings/preferences";

export type TerminalThemePreset = "husk" | "hacker" | "ocean" | "rose";

export const TERMINAL_THEME_PRESETS: Record<
  TerminalThemePreset,
  { name: string; bg: string; fg: string; cursor: string; selectionBg: string }
> = {
  husk: {
    name: "Husk",
    bg: "#101317",
    fg: "#e6eaf0",
    cursor: "#95c4a5",
    selectionBg: "rgba(149, 196, 165, 0.24)",
  },
  hacker: {
    name: "Hacker",
    bg: "#000000",
    fg: "#00ff00",
    cursor: "#00ff00",
    selectionBg: "rgba(0, 255, 0, 0.25)",
  },
  ocean: {
    name: "Ocean",
    bg: "#0a0e1a",
    fg: "#c7d5f0",
    cursor: "#00d4ff",
    selectionBg: "rgba(0, 212, 255, 0.25)",
  },
  rose: {
    name: "Rose",
    bg: "#0d0208",
    fg: "#ff79c6",
    cursor: "#ff79c6",
    selectionBg: "rgba(255, 121, 198, 0.25)",
  },
};

type Ansi = {
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
};

const ANSI_PALETTES: Record<TerminalThemePreset, Ansi> = {
  husk: {
    black: "#202730",
    red: "#e38d8f",
    green: "#95c4a5",
    yellow: "#d9ba77",
    blue: "#87b7dd",
    magenta: "#b6a0cf",
    cyan: "#8ec1bd",
    white: "#e6eaf0",
    brightBlack: "#9ca8b6",
    brightRed: "#f0a6a8",
    brightGreen: "#b0d6bd",
    brightYellow: "#e8cf9b",
    brightBlue: "#a6cdeb",
    brightMagenta: "#cfbce2",
    brightCyan: "#add6d2",
    brightWhite: "#f2f5f8",
  },
  hacker: {
    black: "#0a1a0a",
    red: "#ff3333",
    green: "#00ff41",
    yellow: "#33ff33",
    blue: "#008f11",
    magenta: "#00cc00",
    cyan: "#20c20e",
    white: "#00ff00",
    brightBlack: "#003b00",
    brightRed: "#ff5555",
    brightGreen: "#5cff5c",
    brightYellow: "#55ff55",
    brightBlue: "#116611",
    brightMagenta: "#33ff33",
    brightCyan: "#55ff55",
    brightWhite: "#ccffcc",
  },
  ocean: {
    black: "#0f1525",
    red: "#ff6b6b",
    green: "#4ade80",
    yellow: "#fbbf24",
    blue: "#60a5fa",
    magenta: "#c084fc",
    cyan: "#22d3ee",
    white: "#c7d5f0",
    brightBlack: "#2a3b5c",
    brightRed: "#ff8888",
    brightGreen: "#86efac",
    brightYellow: "#fde047",
    brightBlue: "#93c5fd",
    brightMagenta: "#d8b4fe",
    brightCyan: "#67e8f9",
    brightWhite: "#e2e8f0",
  },
  rose: {
    black: "#1a0a12",
    red: "#ff6b9d",
    green: "#ff85a2",
    yellow: "#ffc2d1",
    blue: "#ff4d8a",
    magenta: "#ff79c6",
    cyan: "#ff9ebb",
    white: "#ffcce0",
    brightBlack: "#3d1a2a",
    brightRed: "#ff8fab",
    brightGreen: "#ffa6c1",
    brightYellow: "#ffd1dc",
    brightBlue: "#ff6b9d",
    brightMagenta: "#ff92c2",
    brightCyan: "#ffb3cd",
    brightWhite: "#ffe0ec",
  },
};

/** Surface choices never replace the selected ANSI palette. Wallpaper remains
 * transparent; light and Pitch Black use their workspace's opaque surface. */
export function buildTerminalTheme(
  preset: TerminalThemePreset,
  dark: boolean,
  transparentBg?: boolean,
  accentColor?: string,
  darkTheme: DarkTheme = "graphite",
): ITheme {
  const p = TERMINAL_THEME_PRESETS[preset] ?? TERMINAL_THEME_PRESETS.husk;
  const ansi = ANSI_PALETTES[preset] ?? ANSI_PALETTES.husk;
  const accent = accentColor || "#11c700";

  if (!dark) {
    return {
      background: transparentBg ? "rgba(0,0,0,0)" : "#fafbfc",
      foreground: "#1a1a1a",
      cursor: accent,
      cursorAccent: "#ffffff",
      selectionBackground: "#b3d9ff",
      selectionForeground: "#000000",
      ...ansi,
    };
  }

  return {
    background: transparentBg ? "rgba(0,0,0,0)" : darkTheme === "pitch-black" ? "#000000" : p.bg,
    foreground: p.fg,
    cursor: accent,
    cursorAccent: "#0a0a0a",
    selectionBackground: "rgba(200, 205, 220, 0.15)",
    selectionForeground: "#ffffff",
    ...ansi,
  };
}
