import { describe, expect, it } from "vitest";
import {
  assignmentKey,
  componentAssignment,
  componentLabel,
  folderAssignment,
  looksLikeProductionName,
  normalizeAssignmentValue,
  normalizeFolder,
  resolveProtection,
  sshHostPart,
  stricterLevel,
  validateProtectionAssignments,
  type ProtectionAssignment,
  type ProtectionSubject,
} from "./policy";

/* Production Guard policy (Phase 10C). Folders, hosts and names are synthetic. */

const local = (folder: string | null, extra: Partial<ProtectionSubject> = {}): ProtectionSubject => ({ location: { kind: "local", folder }, components: [], ...extra });
const ws = (value: string, level: ProtectionAssignment["level"]): ProtectionAssignment => ({ kind: "workspace", value, level });

describe("levels", () => {
  it("the stricter level wins in either order", () => {
    expect(stricterLevel("trusted", "protected")).toBe("protected");
    expect(stricterLevel("protected", "trusted")).toBe("protected");
    expect(stricterLevel("reviewed", "trusted")).toBe("reviewed");
    expect(stricterLevel("trusted", "reviewed")).toBe("reviewed");
    expect(stricterLevel("reviewed", "protected")).toBe("protected");
    expect(stricterLevel("trusted", "trusted")).toBe("trusted");
  });
});

describe("assignment validation", () => {
  it("keeps valid entries and drops everything else", () => {
    const result = validateProtectionAssignments([
      { kind: "workspace", value: "/srv/app/", level: "protected" },
      { kind: "workspace", value: "relative/folder", level: "trusted" },
      { kind: "workspace", value: "/srv/x", level: "superuser" },
      { kind: "ssh-host", value: "ops@prod db", level: "reviewed" },
      { kind: "ssh-host", value: "bastion.example.invalid", level: "protected" },
      { kind: "kubernetes-context", value: "prod-eu", level: "protected" },
      { kind: "kubernetes-context", value: "bad\u0007name", level: "trusted" },
      { kind: "cloud-profile", scope: "aws", value: "prod", level: "protected" },
      { kind: "cloud-profile", scope: "digitalocean", value: "prod", level: "trusted" },
      { kind: "cloud-profile", value: "prod", level: "trusted" },
      { kind: "terraform-workspace", value: "prod", level: "protected" },
      { kind: "other", scope: "Docker-Context", value: "remote", level: "reviewed" },
      { kind: "other", scope: "not a category!", value: "x", level: "trusted" },
      { kind: "repository", value: "x", level: "trusted" },
      null, "string", 42, [],
      { kind: "workspace", value: "", level: "trusted" },
      { kind: "kubernetes-context", value: "x".repeat(2000), level: "trusted" },
    ]);
    expect(result).toEqual([
      { kind: "workspace", value: "/srv/app", level: "protected" },
      { kind: "ssh-host", value: "bastion.example.invalid", level: "protected" },
      { kind: "kubernetes-context", value: "prod-eu", level: "protected" },
      { kind: "cloud-profile", scope: "aws", value: "prod", level: "protected" },
      { kind: "terraform-workspace", value: "prod", level: "protected" },
      { kind: "other", scope: "docker-context", value: "remote", level: "reviewed" },
    ]);
  });

  it("a repeated target keeps its strictest level, in either order", () => {
    expect(validateProtectionAssignments([ws("/srv/app", "protected"), ws("/srv/app/", "trusted")])).toEqual([ws("/srv/app", "protected")]);
    expect(validateProtectionAssignments([ws("/srv/app", "trusted"), ws("/srv/app", "reviewed")])).toEqual([ws("/srv/app", "reviewed")]);
    expect(validateProtectionAssignments([
      { kind: "ssh-host", value: "ops@Bastion.example.invalid", level: "trusted" },
      { kind: "ssh-host", value: "bastion.example.invalid", level: "protected" },
    ])).toEqual([{ kind: "ssh-host", value: "ops@Bastion.example.invalid", level: "protected" }]);
  });

  it("is not an array: nothing", () => {
    expect(validateProtectionAssignments(undefined)).toEqual([]);
    expect(validateProtectionAssignments({ kind: "workspace" })).toEqual([]);
  });

  it("normalizes folders and values", () => {
    expect(normalizeFolder("/srv/app///")).toBe("/srv/app");
    expect(normalizeFolder("///")).toBe("/");
    expect(normalizeFolder("C:\\")).toBe("C:\\");
    expect(normalizeAssignmentValue("workspace", "C:\\work\\")).toBe("C:\\work");
    expect(normalizeAssignmentValue("workspace", "~/work")).toBeNull();
    expect(normalizeAssignmentValue("kubernetes-context", "  prod  ")).toBe("prod");
    expect(normalizeAssignmentValue("kubernetes-context", 7)).toBeNull();
    expect(assignmentKey({ kind: "ssh-host", value: "ops@HOST" })).toBe(assignmentKey({ kind: "ssh-host", value: "host" }));
  });
});

describe("folder assignments", () => {
  const assignments = [ws("/srv", "reviewed"), ws("/srv/prod", "protected"), ws("/srv/prod/sandbox", "trusted")];

  it("the most specific folder wins", () => {
    expect(folderAssignment("/srv/app", assignments)?.value).toBe("/srv");
    expect(folderAssignment("/srv/prod/api", assignments)?.level).toBe("protected");
    expect(folderAssignment("/srv/prod/sandbox/x", assignments)?.level).toBe("trusted");
    expect(folderAssignment("/srvx", assignments)).toBeNull();
    expect(folderAssignment("/other", assignments)).toBeNull();
  });

  it("raising assignments ignore case; a trusted one must match exactly", () => {
    expect(folderAssignment("/SRV/PROD/api", assignments)?.level).toBe("protected");
    expect(folderAssignment("/srv/prod/Sandbox/x", assignments)?.level).toBe("protected");
  });

  it("the same folder assigned twice resolves to the stricter level", () => {
    expect(folderAssignment("/x/y", [ws("/x", "trusted"), ws("/X", "protected")])?.level).toBe("protected");
  });

  it("the root contains every folder", () => {
    expect(folderAssignment("/anything", [ws("/", "reviewed")])?.level).toBe("reviewed");
  });
});

describe("component assignments", () => {
  it("matches SSH hosts by host, without regard to user or case", () => {
    const assignments: ProtectionAssignment[] = [{ kind: "ssh-host", value: "Bastion.example.invalid", level: "protected" }];
    expect(componentAssignment({ kind: "ssh-host", value: "ops@bastion.example.invalid" }, assignments)?.level).toBe("protected");
    expect(sshHostPart("Ops@Bastion.Example.Invalid")).toBe("bastion.example.invalid");
  });

  it("matches cloud profiles only within their provider", () => {
    const assignments: ProtectionAssignment[] = [{ kind: "cloud-profile", scope: "aws", value: "prod", level: "protected" }];
    expect(componentAssignment({ kind: "cloud-profile", scope: "aws", value: "prod" }, assignments)?.level).toBe("protected");
    expect(componentAssignment({ kind: "cloud-profile", scope: "gcloud", value: "prod" }, assignments)).toBeNull();
  });

  it("an unidentified component matches nothing", () => {
    expect(componentAssignment({ kind: "kubernetes-context", value: null }, [{ kind: "kubernetes-context", value: "x", level: "trusted" }])).toBeNull();
  });

  it("labels every kind", () => {
    expect(componentLabel({ kind: "cloud-profile", scope: "azure" })).toBe("Azure subscription");
    expect(componentLabel({ kind: "other", scope: "docker-context" })).toBe("Docker context");
    expect(componentLabel({ kind: "other", scope: "doctl" })).toBe("doctl target");
    expect(componentLabel({ kind: "kubernetes-context" })).toBe("Kubernetes context");
  });

  it("second review, low: a scope named like an Object property is an ordinary name", () => {
    expect(componentLabel({ kind: "other", scope: "constructor" })).toBe("constructor target");
    expect(componentLabel({ kind: "other", scope: "__proto__" })).toBe("__proto__ target");
    expect(componentLabel({ kind: "cloud-profile", scope: "toString" })).toBe("Cloud profile");
    expect(componentLabel({ kind: "cloud-profile", scope: "hasOwnProperty" })).toBe("Cloud profile");
  });
});

describe("resolution", () => {
  it("a local folder with nothing in play is trusted development", () => {
    expect(resolveProtection(local("/home/dev/app"), []).level).toBe("trusted");
    expect(resolveProtection(local(null), []).level).toBe("trusted");
  });

  it("an assigned folder sets any level", () => {
    expect(resolveProtection(local("/srv/app"), [ws("/srv/app", "protected")]).level).toBe("protected");
    expect(resolveProtection(local("/srv/app"), [ws("/srv/app", "reviewed")]).level).toBe("reviewed");
    expect(resolveProtection(local("/srv/app"), [ws("/srv", "trusted")]).level).toBe("trusted");
  });

  it("an unverified location is reviewed at minimum", () => {
    const result = resolveProtection({ location: { kind: "unknown", reason: "no shell integration" }, components: [] }, [ws("/", "trusted")]);
    expect(result.level).toBe("reviewed");
    expect(result.reasons[0].source).toBe("unverified-location");
  });

  it("an unassigned SSH host is reviewed; an assignment sets any level", () => {
    expect(resolveProtection({ location: { kind: "ssh", host: "ops@build.example.invalid" }, components: [] }, []).level).toBe("reviewed");
    expect(resolveProtection({ location: { kind: "ssh", host: "build.example.invalid" }, components: [] },
      [{ kind: "ssh-host", value: "build.example.invalid", level: "trusted" }]).level).toBe("trusted");
    expect(resolveProtection({ location: { kind: "ssh", host: "db.example.invalid" }, components: [] },
      [{ kind: "ssh-host", value: "db.example.invalid", level: "protected" }]).level).toBe("protected");
  });

  it("unassigned or unidentified infrastructure is reviewed even in a trusted folder", () => {
    const trusted = [ws("/srv/app", "trusted")];
    expect(resolveProtection(local("/srv/app", { components: [{ kind: "kubernetes-context", value: "staging" }] }), trusted).level).toBe("reviewed");
    const unidentified = resolveProtection(local("/srv/app", { components: [{ kind: "terraform-workspace", value: null }] }), trusted);
    expect(unidentified.level).toBe("reviewed");
    expect(unidentified.reasons[0].source).toBe("unidentified");
  });

  it("assigned infrastructure sets its level, and the strictest contributor wins", () => {
    const assignments: ProtectionAssignment[] = [
      { kind: "kubernetes-context", value: "dev", level: "trusted" },
      { kind: "cloud-profile", scope: "aws", value: "prod", level: "protected" },
    ];
    expect(resolveProtection(local("/srv/app", { components: [{ kind: "kubernetes-context", value: "dev" }] }), assignments).level).toBe("trusted");
    const both = resolveProtection(local("/srv/app", { components: [{ kind: "kubernetes-context", value: "dev" }, { kind: "cloud-profile", scope: "aws", value: "prod" }] }), assignments);
    expect(both.level).toBe("protected");
    expect(both.reasons[0]).toMatchObject({ level: "protected", kind: "cloud-profile" });
  });

  it("a trusted assignment does not apply to an ambiguous component; a stricter one still does", () => {
    expect(resolveProtection(local("/srv/app", { components: [{ kind: "kubernetes-context", value: "dev", ambiguous: true }] }),
      [{ kind: "kubernetes-context", value: "dev", level: "trusted" }]).level).toBe("reviewed");
    expect(resolveProtection(local("/srv/app", { components: [{ kind: "kubernetes-context", value: "prod", ambiguous: true }] }),
      [{ kind: "kubernetes-context", value: "prod", level: "protected" }]).level).toBe("protected");
  });

  it("folders the command moves to count, and one chosen at run time is reviewed", () => {
    expect(resolveProtection(local("/home/dev", { folders: ["/srv/prod"] }), [ws("/srv/prod", "protected")]).level).toBe("protected");
    expect(resolveProtection(local("/home/dev", { folders: [null] }), []).level).toBe("reviewed");
    expect(resolveProtection(local("/home/dev", { folders: ["/tmp/x"] }), []).level).toBe("trusted");
  });

  it("a path in a stricter folder raises the level; a path never lowers it", () => {
    expect(resolveProtection(local("/home/dev", { paths: ["/srv/prod/data"] }), [ws("/srv/prod", "protected")]).level).toBe("protected");
    expect(resolveProtection(local("/srv/prod", { paths: ["/home/dev/x"] }), [ws("/srv/prod", "protected"), ws("/home/dev", "trusted")]).level).toBe("protected");
    expect(resolveProtection(local("/home/dev", { paths: ["/tmp/x"] }), []).reasons).toHaveLength(1);
  });

  it("folders and paths do not apply on another host", () => {
    const remote: ProtectionSubject = { location: { kind: "ssh", host: "build.example.invalid" }, components: [], folders: ["/srv/prod"], paths: ["/srv/prod/x"] };
    expect(resolveProtection(remote, [ws("/srv/prod", "protected"), { kind: "ssh-host", value: "build.example.invalid", level: "trusted" }]).level).toBe("trusted");
  });

  it("a production-looking name warns and never changes the level", () => {
    const named = resolveProtection(local("/srv/app", { components: [{ kind: "kubernetes-context", value: "prod-eu" }] }), []);
    expect(named.level).toBe("reviewed");
    expect(named.warnings.join(" ")).toMatch(/prod-eu/);
    const trusted = resolveProtection(local("/srv/app", { components: [{ kind: "kubernetes-context", value: "prod-eu" }] }), [{ kind: "kubernetes-context", value: "prod-eu", level: "trusted" }]);
    expect(trusted.level).toBe("trusted");
    expect(trusted.warnings).toHaveLength(1);
    const assigned = resolveProtection(local("/srv/app", { components: [{ kind: "kubernetes-context", value: "prod-eu" }] }), [{ kind: "kubernetes-context", value: "prod-eu", level: "protected" }]);
    expect(assigned.warnings).toEqual([]);
    expect(looksLikeProductionName("live-db")).toBe(true);
    expect(looksLikeProductionName("staging")).toBe(false);
  });

  it("lists reasons strictest first", () => {
    const result = resolveProtection(local("/srv/app", { components: [{ kind: "kubernetes-context", value: "a" }, { kind: "terraform-workspace", value: "prod" }] }),
      [ws("/srv/app", "trusted"), { kind: "terraform-workspace", value: "prod", level: "protected" }]);
    expect(result.reasons.map((reason) => reason.level)).toEqual(["protected", "reviewed", "trusted"]);
  });
});

/* Independent review of 92bd089 (Phase 10C): H1 and M4. */
describe("review H1: paths Glyph cannot resolve, and patterns", () => {
  it("a path built when the command runs is at least Reviewed while a stricter folder is assigned", () => {
    const result = resolveProtection(local("/home/dev", { paths: [null] }), [ws("/srv/prod", "protected")]);
    expect(result.level).toBe("reviewed");
    expect(result.reasons.map((reason) => reason.text)).toContain("It names a path Glyph cannot resolve until the command runs, so Glyph cannot tell which folder it is in.");
    expect(resolveProtection(local("/home/dev", { paths: [null] }), [ws("/srv/stage", "reviewed")]).level).toBe("reviewed");
  });

  /* Second review M2: with nothing stricter assigned, every folder is
   * trusted development, so a path Glyph cannot know changes nothing. */
  it("a path built when the command runs changes nothing while nothing stricter is assigned", () => {
    expect(resolveProtection(local("/home/dev", { paths: [null] }), []).level).toBe("trusted");
    expect(resolveProtection(local("/home/dev", { paths: [null] }), [ws("/home/dev/x", "trusted")]).level).toBe("trusted");
    // An SSH host assignment says nothing about local folders.
    expect(resolveProtection(local("/home/dev", { paths: [null] }), [{ kind: "ssh-host", value: "ops.example.invalid", level: "protected" }]).level).toBe("trusted");
    expect(resolveProtection(local("/home/dev", { paths: [null] }), []).reasons.some((reason) => reason.source === "unidentified")).toBe(false);
  });

  it("a folder chosen when the command runs stays Reviewed, assigned or not", () => {
    // Every relative path after it is unknown too.
    expect(resolveProtection(local("/home/dev", { folders: [null] }), []).level).toBe("reviewed");
    expect(resolveProtection(local("/home/dev", { folders: [null] }), [ws("/srv/prod", "protected")]).level).toBe("reviewed");
  });

  it("an unresolved path never lowers a stricter folder, and adds no reason there", () => {
    const result = resolveProtection(local("/srv/prod", { paths: [null] }), [ws("/srv/prod", "protected")]);
    expect(result.level).toBe("protected");
    expect(result.reasons.some((reason) => reason.source === "unidentified")).toBe(false);
  });

  it("a pattern counts for every assigned folder it could name", () => {
    const assignments = [ws("/srv/prod", "protected"), ws("/srv/stage", "reviewed")];
    expect(resolveProtection(local("/home/dev", { paths: ["/srv/pro?/app.conf"] }), assignments).level).toBe("protected");
    expect(resolveProtection(local("/home/dev", { paths: ["/srv/[ps]*/x"] }), assignments).level).toBe("protected");
    expect(resolveProtection(local("/home/dev", { paths: ["/srv/sta?e/x"] }), assignments).level).toBe("reviewed");
    expect(resolveProtection(local("/home/dev", { paths: ["/home/dev/*.log"] }), assignments).level).toBe("trusted");
  });

  it("a changing command on a folder that contains an assigned one counts for it", () => {
    const assignments = [ws("/srv/prod", "protected")];
    expect(resolveProtection(local("/home/dev", { paths: ["/srv"], reachesBelow: true }), assignments).level).toBe("protected");
    expect(resolveProtection(local("/home/dev", { paths: ["/s?v"], reachesBelow: true }), assignments).level).toBe("protected");
    // Reading a parent folder does not reach into the protected one.
    expect(resolveProtection(local("/home/dev", { paths: ["/srv"] }), assignments).level).toBe("trusted");
    expect(resolveProtection(local("/home/dev", { paths: ["/s?v"] }), assignments).level).toBe("trusted");
  });
});

describe("review M4: one spelling per folder", () => {
  it("collapses repeated separators, . and .., and composes Unicode", () => {
    expect(normalizeFolder("/srv//prod/./app/../")).toBe("/srv/prod");
    expect(normalizeFolder("/srv/prod/..")).toBe("/srv");
    expect(normalizeFolder("/../..")).toBe("/");
    expect(normalizeFolder("/srv/cafe\u0301")).toBe("/srv/caf\u00e9");
  });

  it("assignments are stored in that spelling", () => {
    expect(normalizeAssignmentValue("workspace", "/srv//prod/./")).toBe("/srv/prod");
    expect(validateProtectionAssignments([ws("/srv/x/../prod", "protected")])).toEqual([ws("/srv/prod", "protected")]);
  });

  it("a folder or path written another way still matches", () => {
    const assignments = [ws("/srv/prod", "protected"), ws("/srv/caf\u00e9", "reviewed")];
    expect(folderAssignment("/srv//prod/api", assignments)?.level).toBe("protected");
    expect(folderAssignment("/srv/x/../prod/api", assignments)?.level).toBe("protected");
    expect(folderAssignment("/srv/cafe\u0301/menu", assignments)?.level).toBe("reviewed");
    expect(resolveProtection(local("/home/dev", { paths: ["/srv/tmp/../prod/data"] }), assignments).level).toBe("protected");
    // .. leaves the folder: this is not inside /srv/prod.
    expect(folderAssignment("/srv/prod/../prod-copy", assignments)).toBeNull();
  });
});
