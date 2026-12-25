import { beforeEach, expect, it, vi } from "vitest";

/* Production Guard · auto-apply gate (Phase 10C). Assignments are fixtures. */

const fixtures = vi.hoisted(() => ({ assignments: [] as { kind: "workspace"; value: string; level: "protected" | "reviewed" | "trusted" }[] }));
vi.mock("./assignments", () => ({ getProtectionAssignments: () => fixtures.assignments }));

import { autoApplyPolicy } from "./autoApply";
import { isAutoApplyEligible } from "../ai/pendingEdits";

beforeEach(() => { fixtures.assignments = []; });

const edit = (path: string, workspaceRoot = "/work/app") => ({ sessionId: "s", path, search: "before", replace: "after", workspaceRoot, operation: "edit" as const });

it("needs a local workspace folder", () => {
  expect(autoApplyPolicy(null)).toMatchObject({ allowed: false, level: "reviewed" });
  expect(autoApplyPolicy("relative/app")).toMatchObject({ allowed: false });
  expect(autoApplyPolicy("  ")).toMatchObject({ allowed: false });
});

it("keeps working in a local workspace with no assignment", () => {
  expect(autoApplyPolicy("/work/app", ["src/index.ts"])).toEqual({ allowed: true, level: "trusted", reason: null });
});

it.each(["protected", "reviewed"] as const)("never auto-applies in a %s workspace", (level) => {
  fixtures.assignments = [{ kind: "workspace", value: "/work/app", level }];
  const policy = autoApplyPolicy("/work/app");
  expect(policy.allowed).toBe(false);
  expect(policy.level).toBe(level);
  expect(policy.reason).toMatch(/Production Guard sends every edit here to review\.$/);
});

it("a stricter subfolder of a trusted workspace sends its files to review", () => {
  fixtures.assignments = [{ kind: "workspace", value: "/work/app", level: "trusted" }, { kind: "workspace", value: "/work/app/deploy", level: "protected" }];
  expect(autoApplyPolicy("/work/app", ["src/index.ts"]).allowed).toBe(true);
  expect(autoApplyPolicy("/work/app", ["deploy/values.yaml"])).toMatchObject({ allowed: false, level: "protected" });
  expect(autoApplyPolicy("/work/app", ["/work/app/deploy/values.yaml"]).allowed).toBe(false);
  expect(autoApplyPolicy("/work/app", ["src/../deploy/values.yaml"]).allowed).toBe(false);
});

it("a file outside the workspace in a protected folder is not auto-applied", () => {
  fixtures.assignments = [{ kind: "workspace", value: "/srv/live", level: "protected" }];
  expect(autoApplyPolicy("/work/app", ["/srv/live/config.yaml"]).allowed).toBe(false);
});

it("pending edits use the gate for every file", () => {
  expect(isAutoApplyEligible(edit("/work/app/src/index.ts"))).toBe(true);
  fixtures.assignments = [{ kind: "workspace", value: "/work/app", level: "protected" }];
  expect(isAutoApplyEligible(edit("/work/app/src/index.ts"))).toBe(false);
  fixtures.assignments = [{ kind: "workspace", value: "/work/app/src", level: "reviewed" }];
  expect(isAutoApplyEligible(edit("/work/app/src/index.ts"))).toBe(false);
  expect(isAutoApplyEligible(edit("/work/app/README.md"))).toBe(true);
});

it("infrastructure files never auto-apply, even when trusted", () => {
  fixtures.assignments = [{ kind: "workspace", value: "/work/app", level: "trusted" }];
  expect(isAutoApplyEligible(edit("/work/app/main.tf"))).toBe(false);
  expect(isAutoApplyEligible(edit("/work/app/.github/workflows/ci.yml"))).toBe(false);
});
