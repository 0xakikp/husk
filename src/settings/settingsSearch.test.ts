import { describe, expect, it } from "vitest";
import { searchSettings, SETTINGS_AREAS, SETTINGS_SECTIONS, resolveSettingsArea } from "./settingsSearch";

describe("settings search", () => {
  it.each(["", "  ", "---", "\n\t"])('ignores an empty query "%s"', query => {
    expect(searchSettings(query)).toEqual([]);
  });

  it.each([
    ["scrollback", "terminal", "scrollback"],
    ["restore terminal history", "crash", "terminalRestoreScrollback"],
    ["terminal recording", "crash", "terminalRestoreScrollback"],
    ["terminal retention", "crash", "terminalScrollbackRetentionDays"],
    ["delete saved terminal history", "crash", "deleteTerminalHistory"],
    ["minimap", "editor", "minimap"],
    ["terminal font size", "terminal", "terminal.fontSize"],
    ["terminal fontsize", "terminal", "terminal.fontSize"],
    ["terminal.fontSize", "terminal", "terminal.fontSize"],
    ["EDITOR fontSize", "editor", "editor.fontSize"],
    ["line rectangle", "editor", "lineHighlight"],
    ["wallpaper opacity", "appearance", "appearance.Wallpaper opacity"],
    ["interface font", "appearance", "appearance.Interface font"],
    ["letter spacing", "appearance", "appearance.Letter spacing"],
    ["cursor colour", "appearance", "appearance.Cursor colour"],
    ["compact density", "appearance", "appearance.Density"],
    ["monochrome icons", "appearance", "appearance.Icons"],
    ["icon colour", "appearance", "appearance.Icons"],
    ["Pitch Black", "appearance", "appearance.Theme"],
    ["graphite", "appearance", "appearance.Theme"],
    ["terminal theme", "appearance", "appearance.Terminal palette"],
    ["ocean", "appearance", "appearance.Terminal palette"],
    ["dark theme", "appearance", "appearance.Theme"],
    ["AI opacity", "appearance", "appearance.AI opacity"],
    ["personalMemory", "agents", "personalMemory"],
    ["AI context budget", "permissions", "contextBudget"],
    ["default model", "models", "defaultModel"],
    ["production guard", "permissions", "productionGuard"],
    ["kubernetes context", "permissions", "productionGuardAssignments"],
    ["ssh host protection", "permissions", "productionGuardAssignments"],
    ["terraform workspace", "permissions", "productionGuardAssignments"],
  ])('finds "%s" at its specific control', (query, area, target) => {
    expect(searchSettings(query)).toEqual(expect.arrayContaining([expect.objectContaining({ area, target })]));
  });

  it.each([["privacy telemetry", "crash"], ["models API key", "models"], ["backup passphrase", "sync"], ["MCP arguments", "mcp"]])('finds the right area for "%s"', (query, area) => {
    expect(searchSettings(query)).toEqual(expect.arrayContaining([expect.objectContaining({ area })]));
  });

  it("finds GitHub accounts under Connections", () => {
    expect(searchSettings("github account")).toContainEqual(expect.objectContaining({ area: "connections", target: "connection.github" }));
  });

  it("requires all query words and keeps editor/terminal controls separate", () => {
    expect(searchSettings("terminal font size").filter(result => result.target).map(result => result.target)).toEqual(["terminal.fontSize"]);
    expect(searchSettings("editor cursor blink").map(result => result.target)).toEqual(["editor.cursorBlink"]);
    expect(searchSettings("scrollback password")).toEqual([]);
  });

  it("keeps six focused primary sections and resolves existing control links", () => {
    expect(SETTINGS_SECTIONS.map(section => section.label)).toEqual(["General", "Appearance", "Terminal", "Editor & Files", "AI", "Privacy & Data"]);
    expect(resolveSettingsArea("config", "terminal.fontSize")).toBe("terminal");
    expect(resolveSettingsArea("config", "editor.fontSize")).toBe("editor");
    expect(resolveSettingsArea("config", "terminalRestoreScrollback")).toBe("crash");
    expect(resolveSettingsArea("config", "restoreSession")).toBe("config");
    expect(resolveSettingsArea("agents", "workspaceFileTools")).toBe("permissions");
    expect(resolveSettingsArea("agents", "globalInstructions")).toBe("agents");
  });

  it("prioritizes exact labels and uses unique result identities", () => {
    expect(searchSettings("Privacy")[0].area).toBe("crash");
    expect(searchSettings("Terminal font size")[0].target).toBe("terminal.fontSize");
    for (const area of SETTINGS_AREAS) {
      const keys = searchSettings(area.label).map(result => `${result.area}:${result.target ?? "area"}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("does not index arbitrary credential, path, or prompt contents", () => {
    expect(searchSettings("fixture-private-password-839181")).toEqual([]);
    expect(searchSettings("/fixture/private/workspace" )).toEqual([]);
  });

  it.each(["Frosted glass", "Neon border glow", "Panel shadows", "Active panel glow", "Panel gaps", "Gap pattern"])("does not offer retired appearance control %s", query => {
    expect(searchSettings(query)).toEqual([]);
  });

  it("keeps supported appearance settings searchable", () => {
    for (const label of ["Animations", "Accent colour", "Wallpaper", "Ask Glyph text size", "Ask Glyph background blur", "Ask Glyph background dim", "Ask Glyph background style", "Ask Glyph background colour", "Terminal padding", "Interface density"]) {
      expect(searchSettings(label)).toEqual(expect.arrayContaining([
        expect.objectContaining({ area: "appearance", label }),
      ]));
    }
    expect(searchSettings("Precision layout")).toEqual(expect.arrayContaining([
      expect.objectContaining({ area: "appearance", label: "Appearance" }),
    ]));
  });

  it("ranks a match in the setting's name above keyword-only matches", () => {
    expect(searchSettings("density")[0].label).toBe("Interface density");
    expect(searchSettings("letter")[0].label).toMatch(/letter spacing/i);
    expect(searchSettings("wallpaper")[0].label).toMatch(/^wallpaper/i);
  });
});
