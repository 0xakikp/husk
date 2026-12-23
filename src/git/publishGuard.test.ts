// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ defaults: vi.fn(), common: vi.fn() }));
vi.mock("./client", () => ({ repositoryCommonDir: mock.common }));
vi.mock("./workspaceActions", () => ({ recordedDefaultBranches: mock.defaults }));
import {
  checkPublish, describePublishReason, namedBranches, parseNamedBranches, publishReason, setNamedBranch,
  useNamedBranches, useNamedBranchesVersion, validBranchName,
} from "./publishGuard";

const KEY = "glyph.git.askBeforePublishing.v1";
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string[]>;
let repo = 0; let repository = "";
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  repository = `/clones/r${++repo}/.git`;
  mock.defaults.mockReset().mockResolvedValue(new Map([["origin", "trunk"]]));
  mock.common.mockReset().mockResolvedValue(repository);
});
afterEach(() => { for (const key of Object.keys(stored())) for (const branch of stored()[key]) setNamedBranch(key, branch, false); });

it("asks only for the selected remote's recorded default or a named branch, never by name alone", () => {
  const defaults = new Map([["origin", "trunk"], ["team/mirror", "develop"]]);
  expect(publishReason({ remote: "origin", branch: "trunk" }, defaults, [])).toEqual({ kind: "default", remote: "origin", branch: "trunk" });
  expect(publishReason({ remote: "team/mirror", branch: "trunk" }, defaults, [])).toBeNull();
  expect(publishReason({ remote: "origin", branch: "develop" }, defaults, [])).toBeNull();
  expect(publishReason({ remote: "origin", branch: "main" }, defaults, [])).toBeNull();
  expect(publishReason({ remote: "upstream", branch: "main" }, new Map(), [])).toBeNull();
  // A named branch asks on every remote; a recorded default is the stronger reason.
  expect(publishReason({ remote: "upstream", branch: "release" }, defaults, ["release"])).toEqual({ kind: "named", remote: "upstream", branch: "release" });
  expect(publishReason({ remote: "origin", branch: "trunk" }, defaults, ["trunk"])?.kind).toBe("default");
});

it("explains where the reason comes from and spells out characters that could disguise a name", () => {
  expect(describePublishReason({ kind: "default", remote: "origin", branch: "trunk" }))
    .toBe("trunk is origin's default branch, as this clone recorded it (refs/remotes/origin/HEAD).");
  expect(describePublishReason({ kind: "named", remote: "origin", branch: "release" }))
    .toBe("You asked Glyph to check with you before publishing to release in this repository.");
  const text = describePublishReason({ kind: "default", remote: "or\u202eigin", branch: "ma\u2066in" });
  expect(text).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/); expect(text).toContain("or\\u202eigin"); expect(text).toContain("ma\\u2066in");
});

it("reads stored names defensively, keeping the most recent within the limits", () => {
  for (const raw of [null, "", "{", "[]", "null", "\"main\"", "42"]) expect(parseNamedBranches(raw)).toEqual({});
  expect(parseNamedBranches(JSON.stringify({ "/a/.git": ["main", "main", "-x", "two words", "tab\tname", "", 7, null, "x".repeat(256), "release"], "": ["main"], "/b/.git": "main", "/c/.git": [] })))
    .toEqual({ "/a/.git": ["main", "release"] });
  const many = Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`/r${i}/.git`, ["main"]]));
  const kept = Object.keys(parseNamedBranches(JSON.stringify(many)));
  expect(kept).toHaveLength(64); expect(kept[0]).toBe("/r6/.git"); expect(kept[63]).toBe("/r69/.git");
  const branches = Array.from({ length: 40 }, (_, i) => `b${i}`);
  expect(parseNamedBranches(JSON.stringify({ "/a/.git": branches }))["/a/.git"]).toEqual(branches.slice(-32));
  for (const name of ["main", "feature/x", "x".repeat(255)]) expect(validBranchName(name)).toBe(true);
  for (const name of ["", "-f", "a b", "a\u007fb", "x".repeat(256), 3, undefined]) expect(validBranchName(name)).toBe(false);
});

it("names branches per repository, most recent last, persists them and forgets empty repositories", () => {
  expect(namedBranches(repository)).toBe(namedBranches(repository)); expect(namedBranches(null)).toEqual([]);
  setNamedBranch(repository, "release", true); setNamedBranch(repository, "main", true); setNamedBranch(repository, "release", true);
  expect(namedBranches(repository)).toEqual(["main", "release"]); expect(stored()[repository]).toEqual(["main", "release"]);
  expect(namedBranches(`${repository}-other`)).toEqual([]);
  // Invalid names and missing repositories change nothing.
  setNamedBranch(repository, "-f", true); setNamedBranch("", "main", true); expect(namedBranches(repository)).toEqual(["main", "release"]);
  setNamedBranch(repository, "main", false); setNamedBranch(repository, "release", false);
  expect(namedBranches(repository)).toEqual([]); expect(stored()).not.toHaveProperty(repository);
  for (let i = 0; i < 33; i++) setNamedBranch(repository, `b${i}`, true);
  expect(namedBranches(repository)).toHaveLength(32); expect(namedBranches(repository)[0]).toBe("b1");
  for (let i = 0; i < 64; i++) setNamedBranch(`/other${i}/.git`, "main", true);
  expect(namedBranches(repository)).toEqual([]); expect(Object.keys(stored())).toHaveLength(64);
});

it("checks a push against fresh records and this device's names", async () => {
  expect(await checkPublish({ remote: "origin", branch: "trunk" }, "/clone")).toMatchObject({ kind: "default" });
  expect(mock.defaults).toHaveBeenCalledWith("/clone"); expect(mock.common).toHaveBeenCalledWith("/clone");
  expect(await checkPublish({ remote: "origin", branch: "release" }, "/clone")).toBeNull();
  setNamedBranch(repository, "release", true);
  expect(await checkPublish({ remote: "origin", branch: "release" }, "/clone")).toMatchObject({ kind: "named" });
  // A failed read is an error, not "nothing to ask".
  mock.defaults.mockRejectedValueOnce(new Error("Cannot read refs"));
  await expect(checkPublish({ remote: "origin", branch: "trunk" }, "/clone")).rejects.toThrow("Cannot read refs");
});

it("re-renders subscribers when names change", async () => {
  const seen: string[] = [];
  const Probe = () => { const names = useNamedBranches(repository); const version = useNamedBranchesVersion(); seen.push(`${version}:${names.join(",")}`); return null; };
  const host = document.createElement("div"); const root = createRoot(host);
  await act(async () => root.render(createElement(Probe)));
  await act(async () => setNamedBranch(repository, "release", true));
  await act(async () => setNamedBranch(`${repository}-elsewhere`, "main", true));
  expect(seen.map((entry) => entry.split(":")[1])).toEqual(["", "release", "release"]);
  expect(new Set(seen.map((entry) => entry.split(":")[0])).size).toBe(3);
  await act(async () => root.unmount()); setNamedBranch(`${repository}-elsewhere`, "main", false);
});

it("loads names saved by an earlier session", async () => {
  localStorage.setItem(KEY, JSON.stringify({ "/saved/.git": ["release", "-bad"] }));
  vi.resetModules();
  const fresh = await import("./publishGuard");
  expect(fresh.namedBranches("/saved/.git")).toEqual(["release"]);
  localStorage.removeItem(KEY);
});
