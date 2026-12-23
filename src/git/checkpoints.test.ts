import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ invoke: vi.fn(), changed: vi.fn(), timeline: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("../editor/fileChanges", () => ({ onFileChanged: mock.changed }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: mock.timeline }));

import { checkpointBefore, createCheckpoint, restoreCheckpoint, type Checkpoint } from "./checkpoints";

const checkpoint = (overrides: Partial<Checkpoint> = {}): Checkpoint => ({ id: "manual/1766500000000-a1b2c3", oid: "c".repeat(40), label: "Before the router", at: 1766500000, automatic: false, files: 2, ...overrides });

beforeEach(() => { vi.clearAllMocks(); });

describe("checkpoints", () => {
  it("records a timeline event for a checkpoint the person takes, not for an automatic one", async () => {
    mock.invoke.mockResolvedValueOnce(checkpoint());
    await createCheckpoint("/repo", "Before the router");
    expect(mock.invoke).toHaveBeenCalledWith("git_checkpoint_create", { cwd: "/repo", label: "Before the router", automatic: false });
    expect(mock.timeline).toHaveBeenCalledWith("git", "Checkpoint taken: Before the router", undefined, { workspaceRoot: "/repo" });

    mock.timeline.mockClear();
    mock.invoke.mockResolvedValueOnce(checkpoint({ id: "auto/1766500000001-d4e5f6", automatic: true }));
    expect(await checkpointBefore("/repo", "Before AI edits to 3 files")).toMatchObject({ automatic: true });
    expect(mock.invoke).toHaveBeenLastCalledWith("git_checkpoint_create", { cwd: "/repo", label: "Before AI edits to 3 files", automatic: true });
    expect(mock.timeline).not.toHaveBeenCalled();
  });

  it("never lets an automatic checkpoint block the change it protects", async () => {
    mock.invoke.mockRejectedValueOnce("This folder is not inside a Git repository.");
    await expect(checkpointBefore("/not-a-repo", "Before AI edits to 2 files")).resolves.toBeNull();
    mock.invoke.mockRejectedValueOnce(new Error("There are too many untracked files that are not ignored"));
    await expect(checkpointBefore("/repo", "Before AI edits to 2 files")).resolves.toBeNull();
  });

  it("tells open editors about every file a restore wrote or removed", async () => {
    const before = checkpoint({ id: "auto/1766500000002-0a0b0c", label: "Before restoring “Before the router”", automatic: true });
    mock.invoke.mockResolvedValueOnce({ restored: ["src/a.ts"], removed: ["src/new.ts"], before });
    const result = await restoreCheckpoint("/repo/", "/repo/", checkpoint(), ["src/a.ts", "src/new.ts"]);
    expect(mock.invoke).toHaveBeenCalledWith("git_checkpoint_restore", { cwd: "/repo/", id: "manual/1766500000000-a1b2c3", paths: ["src/a.ts", "src/new.ts"] });
    expect(mock.changed.mock.calls).toEqual([["/repo/src/a.ts"], ["/repo/src/new.ts"]]);
    expect(result.before).toBe(before);
    expect(mock.timeline).toHaveBeenCalledWith("git", "Restored 2 files from checkpoint Before the router", undefined, { workspaceRoot: "/repo/" });
  });
});
