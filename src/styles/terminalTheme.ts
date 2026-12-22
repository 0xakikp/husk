import type { ITheme } from "@xterm/xterm";
import type { DarkTheme } from "../settings/preferences";

export type TerminalThemePreset = "husk" | "hacker" | "ocean" | "rose";

export const TERMINAL_THEME_PRESETS: Record<
  TerminalThemePreset,
  { name: string; fg: string }
> = {
  husk: {
    name: "Husk",
    fg: "#e6eaf0",
  },
  hacker: {
    name: "Hacker",
    fg: "#00ff00",
  },
  ocean: {
    name: "Ocean",
    fg: "#c7d5f0",
  },
  rose: {
    name: "Rose",
    fg: "#ff79c6",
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

// Dark-theme ANSI foregrounds are too pale for the Light terminal surface.
const LIGHT_ANSI: Ansi = {
  black: "#202730", red: "#a52c38", green: "#24663f", yellow: "#825504",
  blue: "#205b99", magenta: "#78449a", cyan: "#156769", white: "#53606c",
  brightBlack: "#616c77", brightRed: "#be3440", brightGreen: "#187345", brightYellow: "#906000",
  brightBlue: "#2166b2", brightMagenta: "#8949ac", brightCyan: "#007579", brightWhite: "#394756",
};

/** The stored palette belongs to Pitch Black, including when another theme is active. */
export function buildTerminalTheme(
  preset: TerminalThemePreset,
  dark: boolean,
  transparentBg?: boolean,
  accentColor?: string,
  darkTheme: DarkTheme = "graphite",
): ITheme {
  const accent = accentColor || "#11c700";

  if (!dark) {
    return {
      background: transparentBg ? "rgba(0,0,0,0)" : "#fafbfc",
      foreground: "#1a1a1a",
      cursor: accent,
      cursorAccent: "#ffffff",
      selectionBackground: "#b3d9ff",
      selectionForeground: "#000000",
      ...LIGHT_ANSI,
    };
  }

  const pitchBlack = darkTheme === "pitch-black";
  const palette = pitchBlack && Object.prototype.hasOwnProperty.call(ANSI_PALETTES, preset) ? preset : "husk";
  // Carbon changes only the well behind the text (glyph.css canvas). Like
  // Graphite it keeps the original husk ANSI palette, cursor and selection.
  const background = pitchBlack ? "#000000" : darkTheme === "carbon" ? "#101213" : "#101317";
  return {
    background: transparentBg ? "rgba(0,0,0,0)" : background,
    foreground: TERMINAL_THEME_PRESETS[palette].fg,
    cursor: accent,
    cursorAccent: "#0a0a0a",
    selectionBackground: "rgba(200, 205, 220, 0.15)",
    selectionForeground: "#ffffff",
    ...ANSI_PALETTES[palette],
  };
}
