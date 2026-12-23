import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
import { parseWorktrees, suggestWorktreeFolder, worktreeLocation } from "./worktrees";

const oid = "a".repeat(40);
const record = (...fields: string[]) => `${fields.join("\0")}\0\0`;

describe("worktree list", () => {
  it("reads Git's NUL-separated porcelain list", () => {
    const text = record("worktree /src/app", `HEAD ${oid}`, "branch refs/heads/main")
      + record("worktree /src/app.worktrees/usb drive", `HEAD ${oid}`, "detached", "locked on a USB disk", "future-attribute x")
      + record("worktree /src/app.worktrees/gone", `HEAD ${"0".repeat(40)}`, "branch refs/heads/new", "prunable gitdir file points to non-existent location");
    expect(parseWorktrees(text, "/src/app.worktrees/usb drive")).toEqual([
      { path: "/src/app", head: oid, branch: "main", detached: false, bare: false, locked: null, prunable: null, main: true, current: false },
      { path: "/src/app.worktrees/usb drive", head: oid, branch: null, detached: true, bare: false, locked: "on a USB disk", prunable: null, main: false, current: true },
      { path: "/src/app.worktrees/gone", head: null, branch: "new", detached: false, bare: false, locked: null, prunable: "gitdir file points to non-existent location", main: false, current: false },
    ]);
    expect(parseWorktrees(record("worktree /bare.git", "bare", "locked"), "")[0]).toMatchObject({ bare: true, locked: "" });
  });

  it("refuses an incomplete or invalid list instead of guessing", () => {
    expect(parseWorktrees("", "/x")).toEqual([]);
    expect(() => parseWorktrees(`worktree /src/app\0HEAD ${oid}\0`, "/src/app")).toThrow("incomplete");
    expect(() => parseWorktrees(record("worktree /src/app", "HEAD nothex"), "/src/app")).toThrow("invalid");
    expect(() => parseWorktrees(record("worktree /src/app", `HEAD ${oid}`, "branch refs/tags/v1"), "/src/app")).toThrow("invalid");
    expect(() => parseWorktrees(record("worktree relative/path", `HEAD ${oid}`), "")).toThrow("invalid");
  });

  it("puts new worktrees beside the main one, with folder names from branch names", () => {
    expect(worktreeLocation("/src/app", "feature-login")).toBe("/src/app.worktrees/feature-login");
    expect(worktreeLocation("/src/app/", "x")).toBe("/src/app.worktrees/x");
    expect(suggestWorktreeFolder("feature/login")).toBe("feature-login");
    expect(suggestWorktreeFolder("../../etc")).toBe("etc");
    expect(suggestWorktreeFolder(".hidden")).toBe("hidden");
    expect(suggestWorktreeFolder("fix: ünïcode")).toBe("fix-n-code");
    expect(suggestWorktreeFolder("///")).toBe("worktree");
  });
});
