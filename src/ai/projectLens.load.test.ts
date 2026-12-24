import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ isRepo: vi.fn(), head: vi.fn(), status: vi.fn() }));
vi.mock("../fs", () => ({ readDirScoped: async () => [], readFileScoped: async () => "" }));
vi.mock("../git/client", () => ({ isRepo: mock.isRepo, headState: mock.head, status: mock.status }));
vi.mock("./codebaseSearch", () => ({ getCodebaseIndex: () => null, getIndexedRoot: () => null, isCodebaseIndexFresh: () => false }));
vi.mock("../code/symbols", () => ({ projectOutline: () => "", workspaceSymbols: () => [] }));
import { loadProjectLensSnapshot } from "./projectLens";

beforeEach(() => {
  mock.isRepo.mockReset().mockResolvedValue(true);
  mock.status.mockReset().mockResolvedValue([{ path: "a.ts" }]);
});

it("records Git's own HEAD state: a detached commit is not a branch, and a branch may have no commits", async () => {
  mock.head.mockResolvedValue({ branch: "1a2b3c4d", detached: true, unborn: false });
  const detached = await loadProjectLensSnapshot("/work/detached", true);
  expect(detached.git).toMatchObject({ isRepository: true, branch: "1a2b3c4d", detached: true, unborn: false, changedFiles: 1 });
  expect(detached.context).toContain("Git: detached HEAD at 1a2b3c4d; 1 changed file");
  mock.head.mockResolvedValue({ branch: "main", detached: false, unborn: true });
  expect((await loadProjectLensSnapshot("/work/new", true)).git).toMatchObject({ branch: "main", detached: false, unborn: true });
});

it("reads no HEAD outside a repository", async () => {
  mock.isRepo.mockResolvedValue(false);
  expect((await loadProjectLensSnapshot("/work/plain", true)).git).toMatchObject({ isRepository: false, branch: "", detached: false });
  expect(mock.head).not.toHaveBeenCalled();
});
