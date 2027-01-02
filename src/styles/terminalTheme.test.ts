import { describe, expect, it } from "vitest";
import { buildTerminalTheme, readableCursor } from "./terminalTheme";

describe("Precision terminal surface", () => {
  it("uses the same even carbon surface as the workspace", () => {
    expect(buildTerminalTheme("husk", true).background).toBe("#101213");
    expect(buildTerminalTheme("husk", false).background).toBe("#ffffff");
  });

  it.each(["husk", "hacker", "ocean", "rose"] as const)("keeps %s transparent when wallpaper is enabled", preset => {
    expect(buildTerminalTheme(preset, true, true).background).toBe("rgba(0,0,0,0)");
    expect(buildTerminalTheme(preset, false, true).background).toBe("rgba(0,0,0,0)");
  });

  it("uses the chosen cursor accent with the Carbon palette", () => {
    expect(buildTerminalTheme("husk", true, false, "#87b7dd")).toMatchObject({ cursor: "#87b7dd", green: "#a8d4b0", red: "#e0908a" });
  });

  it.each([
    // The default palette is softened for true black; saved presets are not.
    ["husk", "#d4d9df", "#95c4a5"], ["hacker", "#00ff00", "#00ff41"],
    ["ocean", "#c7d5f0", "#4ade80"], ["rose", "#ff79c6", "#ff85a2"],
  ] as const)("uses %s only in Pitch Black", (preset, foreground, green) => {
    const pitchBlack = buildTerminalTheme(preset, true, false, "#87b7dd", "pitch-black");
    expect(pitchBlack).toMatchObject({ background: "#000000", foreground, green, cursor: "#87b7dd" });
    expect(buildTerminalTheme(preset, true)).toEqual(buildTerminalTheme("husk", true));
    expect(buildTerminalTheme(preset, false, false, undefined, "pitch-black")).toEqual(buildTerminalTheme("husk", false));
  });

  it("does not change light mode or saved wallpaper transparency when Pitch Black is remembered", () => {
    expect(buildTerminalTheme("husk", false, false, "#87b7dd", "pitch-black")).toEqual(buildTerminalTheme("husk", false, false, "#87b7dd"));
    expect(buildTerminalTheme("ocean", true, true, "#87b7dd", "pitch-black")).toMatchObject({ background: "rgba(0,0,0,0)", foreground: "#c7d5f0" });
  });

  it("gives Carbon its own ANSI family and selection while keeping the personal cursor", () => {
    const carbon = buildTerminalTheme("husk", true, false, "#87b7dd", "carbon");
    expect(carbon).toMatchObject({ background: "#101213", foreground: "#e6e8e6", cursor: "#87b7dd", green: "#a8d4b0" });
    expect(carbon.green).not.toBe(buildTerminalTheme("husk", true, false, undefined, "pitch-black").green);
    expect(carbon.selectionBackground).toContain("180, 219, 190");
  });

  it("keeps the cursor visible when the personal accent would vanish on the surface", () => {
    // A near-white accent on Light paper and a near-black accent on AMOLED.
    const light = buildTerminalTheme("husk", false, false, "#f4f6f8");
    const amoled = buildTerminalTheme("husk", true, false, "#050505", "pitch-black");
    expect(light.cursor).not.toBe("#f4f6f8");
    expect(contrast(light.cursor!, "#ffffff")).toBeGreaterThanOrEqual(3);
    expect(amoled.cursor).not.toBe("#050505");
    expect(contrast(amoled.cursor!, "#000000")).toBeGreaterThanOrEqual(3);
    // A readable accent is used exactly as chosen.
    expect(buildTerminalTheme("husk", false, false, "#205b99").cursor).toBe("#205b99");
    expect(readableCursor("not-a-colour", "#000000", "#ffffff")).toBe("not-a-colour");
  });

  it("uses ink on paper with a tinted paper selection in Light", () => {
    expect(buildTerminalTheme("husk", false)).toMatchObject({ foreground: "#1b2530", selectionBackground: "#cfe0d5", cursorAccent: "#ffffff" });
  });
});

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
