// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { groupByFolder, readChangesView, saveChangesView, splitPath, statusWord } from "./changedFiles";

afterEach(() => { localStorage.removeItem("glyph.git.changesView.v1"); });

it("splits a repository path into its folder and name", () => {
  expect(splitPath("README.md")).toEqual({ folder: "", name: "README.md" });
  expect(splitPath("src/git/panel.tsx")).toEqual({ folder: "src/git", name: "panel.tsx" });
});

it("groups the top folder's files first, then folders in path order, keeping the order inside each", () => {
  const paths = ["src/b.ts", "docs/guide.md", "README.md", "src/a.ts", "src/git/z.ts", "src-old/x.ts", "docs/10.md", "docs/9/a.md", "docs/10/a.md", ".env"];
  const groups = groupByFolder(paths.map((path) => ({ path })));
  expect(groups.map((group) => group.folder)).toEqual(["", "docs", "docs/9", "docs/10", "src", "src/git", "src-old"]);
  expect(groups[0]!.files.map((file) => file.path)).toEqual(["README.md", ".env"]);
  expect(groups.find((group) => group.folder === "src")!.files.map((file) => file.path)).toEqual(["src/b.ts", "src/a.ts"]);
  expect(groupByFolder([])).toEqual([]);
});

it("keeps the view choice on this device, and reads anything else as the list", () => {
  expect(readChangesView()).toBe("list");
  saveChangesView("folders"); expect(readChangesView()).toBe("folders");
  saveChangesView("list"); expect(readChangesView()).toBe("list");
  localStorage.setItem("glyph.git.changesView.v1", "tree"); expect(readChangesView()).toBe("list");
});

it("names each status code in words", () => {
  expect(["M", "A", "D", "R", "U", "!", "X"].map(statusWord)).toEqual(["Modified", "Added", "Deleted", "Renamed", "Untracked", "Conflict", "Changed"]);
});
