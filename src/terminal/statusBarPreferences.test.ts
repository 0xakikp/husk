// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import { getStatusBarPreferences, parseStatusBarPreferences, updateStatusBarPreferences } from "./statusBarPreferences";

beforeEach(() => { localStorage.clear(); updateStatusBarPreferences({ pinned: [], machineMetrics: false }); });
it("defaults to no pinned tools or always-on machine polling", () => {
  for (const raw of [null, "bad json", "null", "{}", "[]"]) expect(parseStatusBarPreferences(raw)).toEqual({ pinned: [], machineMetrics: false });
});
it("accepts known tools and a real boolean, with no duplicates, in the person's order", () => {
  expect(parseStatusBarPreferences(JSON.stringify({ pinned: ["aws", "unknown", "aws", "docker"], machineMetrics: "true" })))
    .toEqual({ pinned: ["aws", "docker"], machineMetrics: false });
});
it("round-trips safe directly used CLI IDs, but not paths or command arguments", () => {
  const pinned = ["cli:az", "cli:teamctl", "cli:az", "cli:/opt/bin/tool", "cli:az account show", "cli:$TOOL", "cli:", "cli:bad\n", "docker"];
  updateStatusBarPreferences({ pinned, machineMetrics: false } as Parameters<typeof updateStatusBarPreferences>[0]);
  const parsed = { pinned: ["azure", "cli:teamctl", "docker"], machineMetrics: false };
  expect(getStatusBarPreferences()).toEqual(parsed);
  expect(parseStatusBarPreferences(localStorage.getItem("husk.terminal.statusbar.v1"))).toEqual(parsed);
});
it("migrates legacy activity pins into richer adapters without duplicates", () => {
  const pinned = ["cli:az", "azure", "cli:oci", "oci", "cli:orb", "cli:orbctl", "orbstack", "cli:uv", "cli:python3", "python", "cli:psql"];
  expect(parseStatusBarPreferences(JSON.stringify({ pinned }))).toEqual({
    pinned: ["azure", "oci", "orbstack", "python", "cli:psql"], machineMetrics: false,
  });
});
it("persists display choices only, never arbitrary host, command, or target data", () => {
  updateStatusBarPreferences({ pinned: ["terraform"], machineMetrics: true, host: "secret-host", command: "secret command" } as Parameters<typeof updateStatusBarPreferences>[0]);
  expect(getStatusBarPreferences()).toEqual({ pinned: ["terraform"], machineMetrics: true });
  expect(JSON.parse(localStorage.getItem("husk.terminal.statusbar.v1")!)).toEqual({ pinned: ["terraform"], machineMetrics: true });
});
it("keeps the default shape, and validates display modes and workspace pins", async () => {
  const { effectivePins, withPins, withWorkspacePins } = await import("./statusBarPreferences");
  expect(parseStatusBarPreferences(JSON.stringify({ pinned: ["aws"], mode: "contextual" }))).toEqual({ pinned: ["aws"], machineMetrics: false });
  expect(parseStatusBarPreferences(JSON.stringify({ mode: "loud" }))).toEqual({ pinned: [], machineMetrics: false });
  const parsed = parseStatusBarPreferences(JSON.stringify({ pinned: ["aws"], mode: "minimal", workspaces: { "/work/a": ["docker", "bogus"], "relative/x": ["aws"], "/bad\npath": ["aws"] } }));
  expect(parsed).toEqual({ pinned: ["aws"], machineMetrics: false, mode: "minimal", workspaces: { "/work/a": ["docker"] } });
  expect(effectivePins(parsed, "/work/a")).toEqual(["docker"]);
  expect(effectivePins(parsed, "/work/b")).toEqual(["aws"]);
  expect(withPins(parsed, "/work/a", ["terraform"])).toMatchObject({ pinned: ["aws"], workspaces: { "/work/a": ["terraform"] } });
  expect(withPins(parsed, "/work/b", ["terraform"])).toMatchObject({ pinned: ["terraform"], workspaces: { "/work/a": ["docker"] } });
  const own = withWorkspacePins({ pinned: ["aws"], machineMetrics: false }, "/work/b", true);
  expect(own.workspaces).toEqual({ "/work/b": ["aws"] });
  expect(withWorkspacePins(own, "/work/b", false)).toEqual({ pinned: ["aws"], machineMetrics: false });
});

it("keeps pins saved in catalogue order unchanged, and moves a pin within the list in effect", async () => {
  const { withMovedPin, effectivePins } = await import("./statusBarPreferences");
  // Pins saved before custom ordering were stored in catalogue order.
  const legacy = parseStatusBarPreferences(JSON.stringify({ pinned: ["kubernetes", "docker", "aws"] }));
  expect(legacy.pinned).toEqual(["kubernetes", "docker", "aws"]);
  const moved = withMovedPin(legacy, null, "aws", -1);
  expect(moved.pinned).toEqual(["kubernetes", "aws", "docker"]);
  expect(withMovedPin(moved, null, "kubernetes", -1)).toBe(moved);
  expect(withMovedPin(moved, null, "terraform", 1)).toBe(moved);
  // A workspace with its own pins reorders only those.
  const own = { ...legacy, workspaces: { "/work/a": ["docker", "aws"] as const } };
  const reordered = withMovedPin(own, "/work/a", "docker", 1);
  expect(effectivePins(reordered, "/work/a")).toEqual(["aws", "docker"]);
  expect(reordered.pinned).toEqual(["kubernetes", "docker", "aws"]);
});
