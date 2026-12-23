import { describe, expect, it } from "vitest";
import {
  appendAiTaskEvent,
  createAiTask,
  deriveAiTaskStages,
  extractTaskPlan,
  isVerificationCommand,
  restoreAiTask,
  setAiTaskPlan,
  taskModeSystemContext,
  taskCommandFingerprint,
  taskProgress,
} from "./taskMode";

describe("AI Task Mode", () => {
  it("creates a scoped running task with grounded context", () => {
    const task = createAiTask("Fix login", "/work/app", { projectReady: true, now: 10 });
    expect(task.status).toBe("running");
    expect(task.workspacePath).toBe("/work/app");
    expect(deriveAiTaskStages(task)[0]).toMatchObject({ state: "complete" });
    expect(taskModeSystemContext(task)).toContain("Fix login");
  });

  it("deduplicates persistent evidence and derives review/check states", () => {
    let task = createAiTask("Repair tests", "/work/app", { projectReady: true, now: 10 });
    task = appendAiTaskEvent(task, { id: "edit-1", type: "edit-proposed", label: "a.ts", state: "review", at: 11 });
    task = appendAiTaskEvent(task, { id: "edit-1", type: "edit-proposed", label: "a.ts", state: "review", at: 12 });
    task = appendAiTaskEvent(task, { id: "check-1", type: "check", label: "pnpm test", state: "failed", at: 13, exitCode: 1 });
    expect(task.events.filter((event) => event.id === "edit-1")).toHaveLength(1);
    expect(deriveAiTaskStages(task).map((stage) => stage.state)).toEqual(["complete", "pending", "review", "failed"]);
    expect(taskProgress(task)).toBeGreaterThan(40);
  });

  it("pauses unfinished work when restored after restart", () => {
    const running = createAiTask("Upgrade dependencies", "/work/app", { now: 10 });
    expect(restoreAiTask(running, 20)?.status).toBe("paused");
    expect(restoreAiTask({ nope: true }, 20)).toBeUndefined();
  });

  it("recognizes common verification commands without treating every command as a check", () => {
    expect(isVerificationCommand("pnpm test")).toBe(true);
    expect(isVerificationCommand("cargo clippy")).toBe(true);
    expect(isVerificationCommand("python -m pytest tests/unit")).toBe(true);
    expect(isVerificationCommand("brew install ripgrep")).toBe(false);
    expect(isVerificationCommand("ls -la")).toBe(false);
    expect(taskCommandFingerprint(" pnpm   test ")).toBe(taskCommandFingerprint("pnpm test"));
  });

  it("keeps the changes stage in review while any proposal is still waiting", () => {
    let task = createAiTask("Update files", "/work/app", { now: 10 });
    task = appendAiTaskEvent(task, { id: "edit-applied", type: "edit-applied", label: "a.ts", state: "complete", at: 11 });
    task = appendAiTaskEvent(task, { id: "edit-waiting", type: "edit-proposed", label: "b.ts", state: "review", at: 12 });
    expect(deriveAiTaskStages(task)[2]).toMatchObject({ state: "review", detail: "1 to review" });
  });

  it("does not let a different passing check hide an unresolved failure", () => {
    let task = createAiTask("Repair checks", "/work/app", { now: 10 });
    task = appendAiTaskEvent(task, { id: "lint", type: "check", label: "pnpm lint", state: "failed", at: 12 });
    task = appendAiTaskEvent(task, { id: "test", type: "check", label: "pnpm test", state: "complete", at: 13 });
    expect(deriveAiTaskStages(task)[3].state).toBe("failed");
    task = appendAiTaskEvent(task, { id: "lint-retry", type: "check", label: "pnpm lint", state: "complete", at: 14 });
    expect(deriveAiTaskStages(task)[3].state).toBe("complete");
  });

  it("invalidates checks that started before the latest edit", () => {
    let task = createAiTask("Fix code", "/work/app", { now: 10 });
    task = appendAiTaskEvent(task, { id: "edit", type: "edit-applied", label: "app.ts", state: "complete", at: 20 });
    task = appendAiTaskEvent(task, { id: "test", type: "check", label: "pnpm test", state: "complete", startedAt: 15, at: 25 });
    expect(deriveAiTaskStages(task)[3].state).toBe("pending");
    task = appendAiTaskEvent(task, { id: "retry", type: "check", label: "pnpm test", state: "complete", startedAt: 26, at: 30 });
    expect(deriveAiTaskStages(task)[3].state).toBe("complete");
  });
});

describe("Task Mode plan", () => {
  it("reads the last checklist under a plan heading, in each heading style", () => {
    for (const heading of ["Plan:", "## Plan", "**Plan**", "**Plan:**", "### Updated plan", "Revised plan:"]) {
      expect(extractTaskPlan(`Looking at the code.\n\n${heading}\n- [x] Read the failing test\n- [ ] Fix the parser\n\nNext I will edit it.`), heading).toEqual([
        { text: "Read the failing test", done: true },
        { text: "Fix the parser", done: false },
      ]);
    }
    const twice = "Plan:\n- [ ] One\n\nLater.\n\nPlan:\n1. [x] One\n2) [X] **Two**\n* [ ] Three";
    expect(extractTaskPlan(twice)).toEqual([{ text: "One", done: true }, { text: "Two", done: true }, { text: "Three", done: false }]);
  });

  it("ignores ordinary lists, sentences about a plan and empty checklists", () => {
    expect(extractTaskPlan("Steps:\n- [ ] not a plan heading")).toBeNull();
    expect(extractTaskPlan("The plan is to fix it.\n- [ ] after a sentence")).toBeNull();
    expect(extractTaskPlan("Plan:\n- read the code\n- fix it")).toBeNull();
    expect(extractTaskPlan("Plan:\n\nNothing yet.")).toBeNull();
    expect(extractTaskPlan("")).toBeNull();
  });

  it("bounds the plan, keeps it with the task and restores it after a restart", () => {
    const long = `Plan:\n${Array.from({ length: 20 }, (_, i) => `- [ ] Step ${i + 1} ${"x".repeat(i === 0 ? 300 : 0)}`).join("\n")}`;
    const steps = extractTaskPlan(long)!;
    expect(steps).toHaveLength(12);
    expect(steps[0].text.length).toBe(160);
    expect(steps[0].text.endsWith("…")).toBe(true);

    const task = setAiTaskPlan(createAiTask("Fix login", "/work/app", { now: 10 }), [{ text: "Find the bug", done: true }, { text: "Fix it", done: false }], 20);
    expect(task.plan).toEqual({ steps: [{ text: "Find the bug", done: true }, { text: "Fix it", done: false }], at: 20 });
    expect(restoreAiTask(JSON.parse(JSON.stringify(task)), 30)?.plan).toEqual(task.plan);
    expect(restoreAiTask({ ...task, plan: { steps: [{ text: 1, done: "yes" }], at: 20 } }, 30)?.plan).toBeUndefined();
    expect(restoreAiTask({ ...task, plan: "Plan: - [ ] x" }, 30)?.plan).toBeUndefined();
  });

  it("asks the AI for a checklist and to tick only steps with evidence", () => {
    const context = taskModeSystemContext(createAiTask("Fix login", "/work/app"));
    expect(context).toContain('"Plan:"');
    expect(context).toContain("Mark a step done only when Glyph returned evidence for it.");
  });
});
