import { beforeEach, describe, expect, it, vi } from "vitest";

/* Production Guard · a folder by every spelling (Phase 12 audit): a symbolic
   link to a Production protected folder is that folder, for the checks that
   decide before any review. Links are fixtures. */

const fake = vi.hoisted(() => ({ links: new Map<string, string>(), missing: new Set<string>(), fails: false }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string, args?: { paths?: string[] }) => {
    if (command !== "guard_canonical_paths") throw new Error(`unexpected ${command}`);
    if (fake.fails) throw new Error("native failure");
    return (args?.paths ?? []).map((path) => {
      if (fake.missing.has(path)) return null;
      for (const [link, target] of [...fake.links].sort((a, b) => b[0].length - a[0].length)) {
        if (path === link || path.startsWith(`${link}/`)) return target + path.slice(link.length);
      }
      return path;
    });
  }),
}));
const fixtures = vi.hoisted(() => ({ assignments: [] as import("./policy").ProtectionAssignment[] }));
vi.mock("./assignments", () => ({ getProtectionAssignments: () => fixtures.assignments }));

import { invoke } from "@tauri-apps/api/core";
import { canonicalSpellings } from "./canonicalSpellings";
import { externalAgentRefusal, externalAgentRefusalChecked, integrationRefusal } from "./externalAgents";
import { autoApplyPolicy, autoApplyPolicyChecked } from "./autoApply";
import { isAutoApplyEligibleChecked } from "../ai/pendingEdits";
import type { ProtectionAssignment } from "./policy";

const local = (folder: string | null) => ({ location: { kind: "local" as const, folder } });
const prod: ProtectionAssignment[] = [{ kind: "workspace", value: "/srv/prod", level: "protected" }];

beforeEach(() => {
  fake.links = new Map();
  fake.missing = new Set();
  fake.fails = false;
  fixtures.assignments = [];
  vi.mocked(invoke).mockClear();
});

describe("every spelling of a folder", () => {
  it("resolves nothing while no folder is assigned above Trusted development", async () => {
    fake.links.set("/home/me/prod-link", "/srv/prod");
    const trusted: ProtectionAssignment[] = [{ kind: "workspace", value: "/srv/prod", level: "trusted" }];
    expect(await canonicalSpellings(["/home/me/prod-link"], trusted)).toEqual({ assignments: trusted, folders: ["/home/me/prod-link"] });
    expect(await externalAgentRefusalChecked("Codex", "/home/me/prod-link", local("/home/me/prod-link"), [])).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("resolves past the first batch of 64, up to 256 folders", async () => {
    fake.links.set("/home/me/link-99", "/srv/prod");
    const folders = Array.from({ length: 300 }, (_, index) => `/home/me/link-${index}`);
    const { folders: resolved } = await canonicalSpellings(folders, prod);
    expect(resolved[99]).toBe("/srv/prod");
    expect(resolved[255]).toBe("/home/me/link-255");
    expect(resolved[256]).toBeNull();
    for (const [, args] of vi.mocked(invoke).mock.calls) expect((args as { paths: string[] }).paths.length).toBeLessThanOrEqual(64);
  });

  it("gives each stricter assignment its canonical spelling too", async () => {
    fake.links.set("/home/me/prod-link", "/srv/prod");
    const linked: ProtectionAssignment[] = [{ kind: "workspace", value: "/home/me/prod-link", level: "protected" }];
    const spellings = await canonicalSpellings(["/srv/prod/api"], linked);
    expect(spellings.assignments).toEqual([...linked, { kind: "workspace", value: "/srv/prod", level: "protected" }]);
    expect(spellings.folders).toEqual(["/srv/prod/api"]);
  });
});

describe("signed-in CLIs through a link", () => {
  it("does not start in a link to a Production protected folder, or where an assigned link leads", async () => {
    fake.links.set("/home/me/prod-link", "/srv/prod");
    // By spelling alone it would start; that is the gap this closes.
    expect(externalAgentRefusal("Claude Code", "/home/me/prod-link", local("/work/app"), prod)).toBeNull();
    expect(await externalAgentRefusalChecked("Claude Code", "/home/me/prod-link", local("/work/app"), prod))
      .toMatch(/^Claude Code did not start: the workspace \/home\/me\/prod-link is Production protected\./);
    expect(await externalAgentRefusalChecked("Codex", "/work/app", local("/home/me/prod-link/logs"), prod))
      .toMatch(/^Codex did not start: the terminal's folder \/home\/me\/prod-link\/logs is Production protected\./);
    const linked: ProtectionAssignment[] = [{ kind: "workspace", value: "/home/me/prod-link", level: "protected" }];
    expect(await externalAgentRefusalChecked("Codex", "/srv/prod", local("/work/app"), linked)).toMatch(/the workspace \/srv\/prod is Production protected/);
  });

  it("starts where every spelling is unprotected, and keeps the spelling's answer when a folder cannot be resolved", async () => {
    fake.links.set("/home/me/app-link", "/work/app");
    expect(await externalAgentRefusalChecked("Codex", "/home/me/app-link", local("/home/me/app-link"), prod)).toBeNull();
    fake.missing.add("/srv/prod/gone");
    expect(await externalAgentRefusalChecked("Codex", "/srv/prod/gone", local("/work/app"), prod)).toMatch(/the workspace \/srv\/prod\/gone is Production protected/);
    fake.fails = true;
    expect(await externalAgentRefusalChecked("Codex", "/home/me/app-link", local("/work/app"), prod)).toBeNull();
  });
});

describe("integrations where the work is Production protected", () => {
  it("refuses an integration's tool for a protected workspace, a link to one, or a protected terminal", async () => {
    fake.links.set("/home/me/prod-link", "/srv/prod");
    const refusal = await integrationRefusal("Kubernetes", "/srv/prod/api", local("/work/app"), prod);
    expect(refusal).toBe("Kubernetes did not run: the workspace /srv/prod/api is Production protected. "
      + "An integration is a separate program that runs with your credentials and configuration, and Glyph cannot confine it, so it runs no integration there, even when approved. "
      + "Use the tool yourself, or change the assignment in Settings → Permissions.");
    expect(await integrationRefusal("Kubernetes", "/home/me/prod-link", local("/work/app"), prod)).toMatch(/^Kubernetes did not run: the workspace \/home\/me\/prod-link/);
    expect(await integrationRefusal("Postgres", null, local("/srv/prod/db"), prod)).toMatch(/^Postgres did not run: the terminal's folder \/srv\/prod\/db is Production protected\./);
    expect(await integrationRefusal("Postgres", null, { location: { kind: "ssh", host: "prod-db" } }, [{ kind: "ssh-host", value: "prod-db", level: "protected" }])).toMatch(/SSH host prod-db is Production protected/);
  });

  it("lets an integration run anywhere else", async () => {
    expect(await integrationRefusal("Kubernetes", "/work/app", local("/work/app"), prod)).toBeNull();
    expect(await integrationRefusal("Kubernetes", null, { location: { kind: "unknown", reason: "no terminal is selected" } }, prod)).toBeNull();
    expect(await integrationRefusal("Kubernetes", "/srv/staging", local("/srv/staging"), [{ kind: "workspace", value: "/srv/staging", level: "reviewed" }])).toBeNull();
  });
});

describe("auto-apply through a link", () => {
  const edit = (path: string, workspaceRoot: string) => ({ sessionId: "s", path, search: "before", replace: "after", workspaceRoot, operation: "edit" as const });

  it("sends an edit to review in a link to a protected folder, or through a linked subfolder", async () => {
    fixtures.assignments = prod;
    fake.links.set("/home/me/prod-link", "/srv/prod");
    expect(autoApplyPolicy("/home/me/prod-link", ["values.yaml"]).allowed).toBe(true);
    expect(await autoApplyPolicyChecked("/home/me/prod-link", ["values.yaml"])).toMatchObject({ allowed: false, level: "protected" });
    fake.links.set("/work/app/deploy", "/srv/prod/deploy");
    expect(await autoApplyPolicyChecked("/work/app", ["deploy/values.yaml"])).toMatchObject({ allowed: false, level: "protected" });
    expect(await isAutoApplyEligibleChecked(edit("/work/app/deploy/values.yaml", "/work/app"))).toBe(false);
    expect(await isAutoApplyEligibleChecked(edit("/work/app/src/index.ts", "/work/app"))).toBe(true);
    // An ordinary file, which passes by its spelling, through a linked folder.
    fake.links.set("/work/app/docs", "/srv/prod/docs");
    expect(await isAutoApplyEligibleChecked(edit("/work/app/docs/readme.md", "/work/app"))).toBe(false);
  });

  it("sends an edit to review when where it would be written cannot be resolved", async () => {
    fixtures.assignments = prod;
    fake.missing.add("/work/app/new-folder");
    expect(await autoApplyPolicyChecked("/work/app", ["new-folder/file.ts"])).toMatchObject({ allowed: false, level: "reviewed", reason: expect.stringContaining("could not resolve") });
  });

  it("asks nothing native while nothing is assigned above Trusted development", async () => {
    fake.links.set("/home/me/prod-link", "/srv/prod");
    expect(await autoApplyPolicyChecked("/home/me/prod-link", ["values.yaml"])).toEqual({ allowed: true, level: "trusted", reason: null });
    expect(invoke).not.toHaveBeenCalled();
  });
});
