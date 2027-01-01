import type { ITheme } from "@xterm/xterm";
import type { DarkTheme } from "../settings/preferences";

export type TerminalThemePreset = "husk" | "hacker" | "ocean" | "rose";

export const TERMINAL_THEME_PRESETS: Record<
  TerminalThemePreset,
  { name: string; fg: string }
> = {
  husk: {
    name: "Glyph",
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

/* Carbon's own ANSI family: warm green-grey, tuned to its #101213 well so
   colour reads as part of the material rather than a generic dark palette. */
const CARBON_ANSI: Ansi = {
  black: "#282c2d", red: "#e0908a", green: "#a8d4b0", yellow: "#dcc38a",
  blue: "#8db9cf", magenta: "#c4a7c8", cyan: "#93c8ba", white: "#dfe3df",
  brightBlack: "#9aa4a2", brightRed: "#eeaaa4", brightGreen: "#c0e2c6", brightYellow: "#e9d4a6",
  brightBlue: "#a9cde0", brightMagenta: "#d6bfd8", brightCyan: "#b0dbcf", brightWhite: "#f4f5f3",
};

/* AMOLED with the default palette: softened text on true black, and an ANSI
   black that still reads as a block. Saved Pitch Black presets are untouched. */
const AMOLED_HUSK = { foreground: "#d4d9df", black: "#16191d", brightBlack: "#8a939e" } as const;

function channels(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** The personal accent stays the cursor colour unless it would vanish on
 *  this background; then it is moved toward the text colour until it clears
 *  3:1 (WCAG non-text contrast). */
export function readableCursor(accent: string, background: string, toward: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(accent) || contrast(accent, background) >= 3) return accent;
  const from = channels(accent);
  const to = channels(toward);
  for (let step = 1; step <= 10; step += 1) {
    const mixed = "#" + from.map((v, i) => Math.round(v + (to[i] - v) * step / 10).toString(16).padStart(2, "0")).join("");
    if (contrast(mixed, background) >= 3) return mixed;
  }
  return toward;
}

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
    // Light: ink on paper, a green-tinted paper selection, white cursor ink.
    return {
      background: transparentBg ? "rgba(0,0,0,0)" : "#fafbfc",
      foreground: "#1b2530",
      cursor: readableCursor(accent, "#fafbfc", "#1b2530"),
      cursorAccent: "#ffffff",
      selectionBackground: "#cfe0d5",
      selectionForeground: "#101a25",
      ...LIGHT_ANSI,
    };
  }

  const pitchBlack = darkTheme === "pitch-black";
  const palette = pitchBlack && Object.prototype.hasOwnProperty.call(ANSI_PALETTES, preset) ? preset : "husk";
  if (darkTheme === "carbon") {
    return {
      background: transparentBg ? "rgba(0,0,0,0)" : "#101213",
      foreground: "#e6e8e6",
      cursor: readableCursor(accent, "#101213", "#e6e8e6"),
      cursorAccent: "#101213",
      selectionBackground: "rgba(180, 219, 190, 0.2)",
      selectionForeground: "#ffffff",
      ...CARBON_ANSI,
    };
  }
  const background = pitchBlack ? "#000000" : "#101317";
  const amoledDefault = pitchBlack && palette === "husk";
  const foreground = amoledDefault ? AMOLED_HUSK.foreground : TERMINAL_THEME_PRESETS[palette].fg;
  return {
    background: transparentBg ? "rgba(0,0,0,0)" : background,
    foreground,
    cursor: readableCursor(accent, background, foreground),
    cursorAccent: pitchBlack ? "#000000" : "#0a0a0a",
    selectionBackground: pitchBlack ? "rgba(205, 210, 216, 0.18)" : "rgba(200, 205, 220, 0.15)",
    selectionForeground: "#ffffff",
    ...ANSI_PALETTES[palette],
    ...(amoledDefault ? { black: AMOLED_HUSK.black, brightBlack: AMOLED_HUSK.brightBlack } : {}),
  };
}
