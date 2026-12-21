import { describe, expect, it } from "vitest";
import { buildTerminalTheme } from "./terminalTheme";

describe("Precision terminal surface", () => {
  it("uses the same even graphite surface as the workspace", () => {
    expect(buildTerminalTheme("husk", true).background).toBe("#101317");
    expect(buildTerminalTheme("husk", false).background).toBe("#fafbfc");
  });

  it.each(["husk", "hacker", "ocean", "rose"] as const)("keeps %s transparent when wallpaper is enabled", preset => {
    expect(buildTerminalTheme(preset, true, true).background).toBe("rgba(0,0,0,0)");
    expect(buildTerminalTheme(preset, false, true).background).toBe("rgba(0,0,0,0)");
  });

  it("preserves explicit alternative themes and the chosen cursor accent with a quiet semantic default palette", () => {
    expect(buildTerminalTheme("hacker", true).background).toBe("#000000");
    expect(buildTerminalTheme("ocean", true).background).toBe("#0a0e1a");
    expect(buildTerminalTheme("rose", true).background).toBe("#0d0208");
    expect(buildTerminalTheme("husk", true, false, "#87b7dd")).toMatchObject({ cursor: "#87b7dd", green: "#95c4a5", red: "#e38d8f" });
  });

  it.each(["husk", "hacker", "ocean", "rose"] as const)("makes the %s terminal surface truly black while preserving its ANSI colours and custom accent", preset => {
    const graphite = buildTerminalTheme(preset, true, false, "#87b7dd");
    const pitchBlack = buildTerminalTheme(preset, true, false, "#87b7dd", "pitch-black");
    expect(pitchBlack).toEqual({ ...graphite, background: "#000000" });
    expect(buildTerminalTheme(preset, true, false, "#87b7dd", "graphite")).toEqual(graphite);
  });

  it("does not change light mode or saved wallpaper transparency when Pitch Black is remembered", () => {
    expect(buildTerminalTheme("husk", false, false, "#87b7dd", "pitch-black")).toEqual(buildTerminalTheme("husk", false, false, "#87b7dd"));
    expect(buildTerminalTheme("ocean", true, true, "#87b7dd", "pitch-black")).toEqual(buildTerminalTheme("ocean", true, true, "#87b7dd"));
  });
});
