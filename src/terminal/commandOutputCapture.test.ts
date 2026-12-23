import { expect, it } from "vitest";
import { CommandOutputScopeTracker } from "./commandOutputCapture";

it("retains verified remote provenance after the active-shell flag resets, and recognizes return to local", () => {
  const scope = new CommandOutputScopeTracker();
  scope.observeCwd("file://laptop/project", false); expect(scope.target(false)).toBeNull();
  scope.enterRemote(); expect(scope.target(true)).toBeUndefined();
  scope.observeCwd("file://server/project", true); expect(scope.target(true)).toBe("server");
  scope.observeCwd("file://server/elsewhere", false); expect(scope.target(false)).toBe("server");
  expect(scope.observeCwd("file://laptop/project", false)).toBe(true);
  expect(scope.target(false)).toBeNull();
});

it("does not treat unknown, same-host SSH, or a stale remote cwd as a local target", () => {
  const scope = new CommandOutputScopeTracker(); expect(scope.target(false)).toBeUndefined();
  scope.observeCwd("file://laptop/project", false); scope.enterRemote();
  scope.observeCwd("file://laptop/remote-project", true); expect(scope.target(false)).toBeUndefined();
  scope.observeCwd("file://server/project", true); scope.leaveRemote();
  expect(scope.target(false)).toBeUndefined();
});

it("changes scope generation across reconnects and cwd round trips, not repeated identical prompts", () => {
  const scope = new CommandOutputScopeTracker();
  scope.observeCwd("file://laptop/project", false);
  const initial = scope.getGeneration();
  scope.observeCwd("file://laptop/project", false); expect(scope.getGeneration()).toBe(initial);
  scope.enterRemote(); scope.observeCwd("file://server/project", true);
  const firstConnection = scope.getGeneration();
  scope.leaveRemote(); scope.enterRemote(); scope.observeCwd("file://server/project", true);
  expect(scope.getGeneration()).toBeGreaterThan(firstConnection);
  scope.observeCwd("file://server/other", false); scope.observeCwd("file://server/project", false);
  expect(scope.getGeneration()).toBeGreaterThan(firstConnection + 2);
});
