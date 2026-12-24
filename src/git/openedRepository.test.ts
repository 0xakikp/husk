import { afterEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ workspace: "/w" }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => mock.workspace, useWorkspaceRoot: () => mock.workspace }));
import { closeRepository, getGitRoot, openRepository, resetOpenedRepositories } from "./openedRepository";

afterEach(() => { resetOpenedRepositories(); mock.workspace = "/w"; });

it("keeps one opened repository per workspace folder, which the Git views read in place of the folder", () => {
  expect(getGitRoot()).toBe("/w");
  openRepository("/w", { root: "/real/w/api", folder: "/w/api", relative: "api" });
  expect(getGitRoot()).toBe("/real/w/api");
  // Another workspace folder has its own, or none.
  mock.workspace = "/other";
  expect(getGitRoot()).toBe("/other");
  openRepository("/other", { root: "/other/web", folder: "/other/web", relative: "web" });
  mock.workspace = "/w";
  expect(getGitRoot()).toBe("/real/w/api");
  closeRepository("/w");
  expect(getGitRoot()).toBe("/w");
  mock.workspace = "/other";
  expect(getGitRoot()).toBe("/other/web");
});

it("opens only a folder inside the workspace folder", () => {
  for (const folder of ["/w", "/wx/api", "/elsewhere/api"]) {
    expect(() => openRepository("/w", { root: folder, folder, relative: "api" })).toThrow("inside the workspace folder");
  }
  expect(() => openRepository("", { root: "/api", folder: "/api", relative: "api" })).toThrow("inside the workspace folder");
  expect(() => openRepository("/w/", { root: "/w/api", folder: "/w/api", relative: "api" })).not.toThrow();
  expect(getGitRoot()).toBe("/w");
});
