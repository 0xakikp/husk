import { beforeEach, expect, it, vi } from "vitest";

/* Production Guard · stored assignments (Phase 10C), over an in-memory
 * preferences double that validates the way the real store does. */

const store = vi.hoisted(() => ({ prefs: { productionGuardAssignments: [] as unknown[] } }));
vi.mock("../settings/preferences", async () => {
  const { validateProtectionAssignments } = await import("./policy");
  return {
    getPrefs: () => store.prefs,
    usePrefs: () => store.prefs,
    subscribePrefs: () => () => {},
    setPrefs: (patch: { productionGuardAssignments?: unknown }) => {
      store.prefs = { ...store.prefs, ...patch, productionGuardAssignments: validateProtectionAssignments(patch.productionGuardAssignments ?? store.prefs.productionGuardAssignments) };
    },
  };
});

import { getProtectionAssignments, removeProtectionAssignment, saveProtectionAssignment } from "./assignments";
import { MAX_PROTECTION_ASSIGNMENTS } from "./policy";

beforeEach(() => { store.prefs = { productionGuardAssignments: [] }; });

it("adds a normalized assignment", () => {
  expect(saveProtectionAssignment({ kind: "workspace", value: " /srv/app/ ", level: "protected" })).toEqual({ ok: true, assignment: { kind: "workspace", value: "/srv/app", level: "protected" } });
  expect(getProtectionAssignments()).toEqual([{ kind: "workspace", value: "/srv/app", level: "protected" }]);
});

it("changes the level of the same target in place", () => {
  saveProtectionAssignment({ kind: "ssh-host", value: "deploy@relay.example.invalid", level: "reviewed" });
  saveProtectionAssignment({ kind: "kubernetes-context", value: "staging", level: "reviewed" });
  saveProtectionAssignment({ kind: "ssh-host", value: "relay.example.invalid", level: "protected" });
  expect(getProtectionAssignments()).toEqual([
    { kind: "ssh-host", value: "relay.example.invalid", level: "protected" },
    { kind: "kubernetes-context", value: "staging", level: "reviewed" },
  ]);
});

it("replaces the edited entry when its target changes", () => {
  const old = { kind: "kubernetes-context" as const, value: "stagin", level: "reviewed" as const };
  saveProtectionAssignment(old);
  saveProtectionAssignment({ ...old, value: "staging" }, old);
  expect(getProtectionAssignments()).toEqual([{ kind: "kubernetes-context", value: "staging", level: "reviewed" }]);
});

it.each([
  [{ kind: "workspace", value: "srv/app", level: "protected" }, "Enter an absolute folder path, such as /srv/app."],
  [{ kind: "kubernetes-context", value: "bad\u0007name", level: "protected" }, "Enter the exact name, without control characters."],
  [{ kind: "cloud-profile", value: "prod", level: "protected" }, "Choose what kind of target this is."],
] as const)("refuses %o with a reason and stores nothing", (candidate, error) => {
  expect(saveProtectionAssignment(candidate)).toEqual({ ok: false, error });
  expect(getProtectionAssignments()).toEqual([]);
});

it("keeps a cloud profile's provider and an other target's category", () => {
  saveProtectionAssignment({ kind: "cloud-profile", value: "prod", scope: "aws", level: "protected" });
  saveProtectionAssignment({ kind: "cloud-profile", value: "prod", scope: "azure", level: "reviewed" });
  saveProtectionAssignment({ kind: "other", value: "orders-db.example.invalid", scope: "Database", level: "protected" });
  expect(getProtectionAssignments()).toEqual([
    { kind: "cloud-profile", value: "prod", scope: "aws", level: "protected" },
    { kind: "cloud-profile", value: "prod", scope: "azure", level: "reviewed" },
    { kind: "other", value: "orders-db.example.invalid", scope: "database", level: "protected" },
  ]);
});

it("says so instead of silently dropping an assignment past the limit", () => {
  store.prefs = { productionGuardAssignments: Array.from({ length: MAX_PROTECTION_ASSIGNMENTS }, (_, index) => ({ kind: "kubernetes-context", value: `ctx-${index}`, level: "reviewed" })) };
  const result = saveProtectionAssignment({ kind: "workspace", value: "/srv/app", level: "protected" });
  expect(result.ok).toBe(false);
  expect(getProtectionAssignments()).toHaveLength(MAX_PROTECTION_ASSIGNMENTS);
  expect(saveProtectionAssignment({ kind: "kubernetes-context", value: "ctx-3", level: "protected" }).ok).toBe(true);
});

it("removes one target only", () => {
  saveProtectionAssignment({ kind: "workspace", value: "/srv/app", level: "protected" });
  saveProtectionAssignment({ kind: "workspace", value: "/srv/app/tools", level: "trusted" });
  removeProtectionAssignment({ kind: "workspace", value: "/srv/app/", level: "protected" });
  expect(getProtectionAssignments()).toEqual([{ kind: "workspace", value: "/srv/app/tools", level: "trusted" }]);
});

it("reads a partial preferences object as no assignments", () => {
  store.prefs = {} as never;
  expect(getProtectionAssignments()).toEqual([]);
});
