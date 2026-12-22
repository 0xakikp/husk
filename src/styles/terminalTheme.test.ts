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

  it("uses the chosen cursor accent with the Graphite palette", () => {
    expect(buildTerminalTheme("husk", true, false, "#87b7dd")).toMatchObject({ cursor: "#87b7dd", green: "#95c4a5", red: "#e38d8f" });
  });

  it.each([
    ["husk", "#e6eaf0", "#95c4a5"], ["hacker", "#00ff00", "#00ff41"],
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
});
