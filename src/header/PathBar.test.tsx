// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => "/work/husk" }));
import { fileBreadcrumb } from "./PathBar";

it("shows a workspace-relative file path without matching a sibling folder", () => {
  expect(fileBreadcrumb("/work/husk/src/App.tsx", "/work/husk/")).toEqual({ parent: "src/", name: "App.tsx" });
  expect(fileBreadcrumb("/work/husk-next/App.tsx", "/work/husk")).toEqual({ parent: "/work/husk-next/", name: "App.tsx" });
  expect(fileBreadcrumb("/work/husk/README.md", "/work/husk")).toEqual({ parent: "", name: "README.md" });
});

it("handles Windows paths and files outside a workspace", () => {
  expect(fileBreadcrumb("C:\\work\\husk\\src\\main.ts", "C:\\work\\husk")).toEqual({ parent: "src/", name: "main.ts" });
  expect(fileBreadcrumb("/tmp/file.txt", "")).toEqual({ parent: "/tmp/", name: "file.txt" });
  expect(fileBreadcrumb("notes.md", "")).toEqual({ parent: "", name: "notes.md" });
});
