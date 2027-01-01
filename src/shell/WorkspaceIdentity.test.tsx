// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fs = vi.hoisted(() => ({ homeDir: vi.fn(async () => "/work/me") }));
vi.mock("../fs", () => fs);

import { setWorkspaceRoot } from "../workspace/store";
import { WorkspaceIdentity, workspaceInitial, workspacePlace } from "./WorkspaceIdentity";

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); setWorkspaceRoot(""); });

const render = async (remoteHost: string | null = null) => {
  await act(async () => { root.render(createElement(WorkspaceIdentity, { remoteHost })); });
  await act(async () => { await Promise.resolve(); });
  return {
    name: host.querySelector("strong")?.textContent,
    place: host.querySelector("small")?.textContent,
    title: host.querySelector(".workspace-identity")?.getAttribute("title") ?? null,
    mark: host.querySelector(".workspace-identity-mark")?.textContent,
  };
};

it("shows a workspace's place home-relative, and any other place whole", () => {
  expect(workspacePlace("/work/me/projects/glyph", "/work/me")).toBe("~/projects/glyph");
  expect(workspacePlace("/work/me/projects/glyph/", "/work/me/")).toBe("~/projects/glyph");
  expect(workspacePlace("/work/me", "/work/me")).toBe("~");
  // A sibling that merely shares the prefix is not inside home.
  expect(workspacePlace("/work/meadow/site", "/work/me")).toBe("/work/meadow/site");
  expect(workspacePlace("/srv/site", "/work/me")).toBe("/srv/site");
  expect(workspacePlace("C:\\Users\\me\\code\\glyph", "C:\\Users\\me")).toBe("~\\code\\glyph");
  expect(workspacePlace("/srv/site", "")).toBe("/srv/site");
  expect(workspaceInitial("glyph")).toBe("G");
  expect(workspaceInitial("_build")).toBe("B");
});

it("names the workspace with its place, and its full path as the tooltip", async () => {
  setWorkspaceRoot("/work/me/projects/glyph");
  expect(await render()).toEqual({ name: "glyph", place: "~/projects/glyph", title: "/work/me/projects/glyph", mark: "G" });
  expect(fs.homeDir).toHaveBeenCalledTimes(1);
  // Later identities reuse the one home lookup.
  setWorkspaceRoot("/srv/site");
  expect(await render()).toMatchObject({ name: "site", place: "/srv/site" });
  expect(fs.homeDir).toHaveBeenCalledTimes(1);
});

it("names an SSH scope in words, and an empty workspace plainly", async () => {
  setWorkspaceRoot("/work/me/projects/glyph");
  expect(await render("build-01")).toMatchObject({ name: "glyph", place: "SSH · build-01" });
  setWorkspaceRoot("");
  expect(await render()).toEqual({ name: "Glyph", place: "Local workspace", title: null, mark: "G" });
});
