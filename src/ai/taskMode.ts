import { repositoryKey, repositoryLabel, restoreRepositoryState, UNKNOWN_REPOSITORY, type RepositoryChange, type RepositoryState } from "../guard/repositoryProvenance";

export type AiTaskStatus = "running" | "paused" | "completed" | "stopped";
export type AiTaskEventType =
  | "scope"
  | "project"
  | "request"
  | "response"
  | "tool"
  | "edit-proposed"
  | "edit-applied"
  | "command"
  | "check";
export type AiTaskEventState = "running" | "complete" | "failed" | "review" | "info";

export type AiTaskEvent = {
  id: string;
  type: AiTaskEventType;
  label: string;
  state: AiTaskEventState;
  at: number;
  /** When a command started; completion must not validate later edits. */
  startedAt?: number;
  detail?: string;
  command?: string;
  commandFingerprint?: string;
  terminalPtyId?: number | null;
  terminalRunId?: string;
  exitCode?: number | null;
};

/** One step of the plan the AI keeps in its replies. `done` is what the AI
 * reports, not evidence: stages and checks stay the evidence. */
export type AiTaskPlanStep = { text: string; done: boolean };
export type AiTaskPlan = { steps: AiTaskPlanStep[]; at: number };

export type AiTaskState = {
  id: string;
  objective: string;
  workspacePath: string;
  status: AiTaskStatus;
  createdAt: number;
  updatedAt: number;
  events: AiTaskEvent[];
  /** The plan from the AI's latest reply that had one. */
  plan?: AiTaskPlan;
  /** Provenance: the repository, worktree and HEAD at the start, and the
   *  ones the task works in now (the start, or where the person approved a
   *  command after a change). Commands are reviewed against `current`. */
  repository?: AiTaskRepository;
};

export type AiTaskRepository = { start: RepositoryState; current: RepositoryState };

export type AiTaskStageState = "pending" | "active" | "review" | "complete" | "failed";

export type AiTaskStage = {
  id: "context" | "work" | "changes" | "verify";
  label: string;
  state: AiTaskStageState;
  detail: string;
};

const MAX_TASK_EVENTS = 48;
const MAX_PLAN_STEPS = 12;
const MAX_PLAN_STEP_LENGTH = 160;

/** A line that introduces a plan: "Plan:", "## Plan", "**Updated plan**". The
 * whole line must say so, so a sentence that mentions a plan never counts. */
const PLAN_HEADING = /^\s{0,3}(?:#{1,6}\s+)?(?:\*\*|__)?\s*(?:(?:updated|revised|current)\s+)?plan\s*:?\s*(?:\*\*|__)?\s*:?\s*$/i;
const PLAN_ITEM = /^\s{0,6}(?:[-*+]|\d{1,2}[.)])\s+\[([ xX])\]\s+(.*\S)\s*$/;

function planStepText(raw: string): string {
  const text = raw.replace(/^(\*\*|__)(.*)\1$/, "$2").replace(/\s+/g, " ").trim();
  return text.length > MAX_PLAN_STEP_LENGTH ? `${text.slice(0, MAX_PLAN_STEP_LENGTH - 1)}…` : text;
}

/** The last plan in a Task Mode reply: a Markdown checklist right under a plan
 * heading. Only checklist items count, so an ordinary list in an answer is
 * never taken for a plan. Returns null when the reply has none. */
export function extractTaskPlan(text: string): AiTaskPlanStep[] | null {
  const lines = text.split(/\r\n|\r|\n/);
  let found: AiTaskPlanStep[] | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    if (!PLAN_HEADING.test(lines[index])) continue;
    let next = index + 1;
    while (next < lines.length && !lines[next].trim()) next += 1;
    const steps: AiTaskPlanStep[] = [];
    for (; next < lines.length; next += 1) {
      const item = PLAN_ITEM.exec(lines[next]);
      if (!item) break;
      const stepText = planStepText(item[2]);
      if (stepText) steps.push({ text: stepText, done: item[1] !== " " });
    }
    if (steps.length) found = steps.slice(0, MAX_PLAN_STEPS);
    index = Math.max(index, next - 1);
  }
  return found;
}

export function setAiTaskPlan(task: AiTaskState, steps: AiTaskPlanStep[], now = Date.now()): AiTaskState {
  return { ...task, plan: { steps: steps.slice(0, MAX_PLAN_STEPS), at: now }, updatedAt: Math.max(task.updatedAt, now) };
}

function restorePlan(raw: unknown): AiTaskPlan | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Partial<AiTaskPlan>;
  if (!Array.isArray(value.steps) || typeof value.at !== "number") return undefined;
  const steps = value.steps
    .filter((step): step is AiTaskPlanStep => Boolean(step) && typeof step.text === "string" && typeof step.done === "boolean")
    .slice(0, MAX_PLAN_STEPS)
    .map((step) => ({ text: planStepText(step.text), done: step.done }))
    .filter((step) => step.text);
  return steps.length ? { steps, at: value.at } : undefined;
}

function makeId(prefix: string, now = Date.now()): string {
  return `${prefix}-${now}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createAiTask(
  objective: string,
  workspacePath: string,
  options?: { projectReady?: boolean; now?: number; repository?: RepositoryState },
): AiTaskState {
  const now = options?.now ?? Date.now();
  const events: AiTaskEvent[] = [{
    id: makeId("scope", now),
    type: "scope",
    label: "Workspace pinned",
    state: "complete",
    at: now,
    detail: workspacePath,
  }];
  if (options?.repository) {
    events.push({
      id: makeId("repository", now),
      type: "scope",
      label: "Repository recorded",
      state: options.repository.kind === "unknown" ? "info" : "complete",
      at: now,
      detail: repositoryLabel(options.repository),
    });
  }
  if (options?.projectReady) {
    events.push({
      id: makeId("project", now + 1),
      type: "project",
      label: "Project Lens ready",
      state: "complete",
      at: now + 1,
    });
  }
  return {
    id: makeId("task", now),
    objective: objective.trim().slice(0, 2_000),
    workspacePath,
    status: "running",
    createdAt: now,
    updatedAt: now,
    events,
    ...(options?.repository ? { repository: { start: options.repository, current: options.repository } } : {}),
  };
}

/** A command's repository differs from the task's: kept in its history, once
 *  per change however often that command is reviewed. */
export function noteAiTaskRepositoryChange(task: AiTaskState, change: RepositoryChange, current: RepositoryState, now = Date.now()): AiTaskState {
  const expected = task.repository?.current ?? UNKNOWN_REPOSITORY;
  return appendAiTaskEvent(task, {
    id: `repository-change-${taskCommandFingerprint(`${repositoryKey(expected)}\n${repositoryKey(current)}`)}`,
    type: "scope",
    label: change.label,
    state: "review",
    at: now,
    detail: `${repositoryLabel(expected)} → ${repositoryLabel(current)}`,
  });
}

/** The person approved a command after a change: the task continues there.
 *  A repository Glyph could not read is never adopted. */
export function adoptAiTaskRepository(task: AiTaskState, current: RepositoryState, now = Date.now()): AiTaskState {
  if (current.kind === "unknown" || (task.repository && repositoryKey(task.repository.current) === repositoryKey(current))) return task;
  return appendAiTaskEvent({ ...task, repository: { start: task.repository?.start ?? UNKNOWN_REPOSITORY, current } }, {
    id: makeId("repository", now),
    type: "scope",
    label: "Continuing after your approval",
    state: "complete",
    at: now,
    detail: repositoryLabel(current),
  });
}

export function appendAiTaskEvent(task: AiTaskState, event: AiTaskEvent): AiTaskState {
  const existing = task.events.findIndex((item) => item.id === event.id);
  const events = [...task.events];
  if (existing >= 0) events[existing] = { ...events[existing], ...event };
  else events.push(event);
  return {
    ...task,
    updatedAt: Math.max(task.updatedAt, event.at),
    events: events.slice(-MAX_TASK_EVENTS),
  };
}

export function setAiTaskStatus(task: AiTaskState, status: AiTaskStatus, now = Date.now()): AiTaskState {
  return { ...task, status, updatedAt: now };
}

/** Running work cannot safely continue by itself after an application restart. */
export function restoreAiTask(raw: unknown, now = Date.now()): AiTaskState | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Partial<AiTaskState>;
  if (
    typeof value.id !== "string"
    || typeof value.objective !== "string"
    || typeof value.workspacePath !== "string"
    || typeof value.createdAt !== "number"
  ) return undefined;
  const status: AiTaskStatus = value.status === "running"
    ? "paused"
    : value.status === "paused" || value.status === "completed" || value.status === "stopped"
      ? value.status
      : "paused";
  const plan = restorePlan(value.plan);
  // A task saved without provenance, or with a damaged record, has no known
  // repository: its next command in one asks first (repositoryProvenance.ts).
  const recorded = value.repository && typeof value.repository === "object" ? value.repository as Partial<AiTaskRepository> : null;
  const repository: AiTaskRepository = { start: restoreRepositoryState(recorded?.start), current: restoreRepositoryState(recorded?.current) };
  const events = Array.isArray(value.events)
    ? value.events.filter((event): event is AiTaskEvent => Boolean(event) && typeof event.id === "string" && typeof event.label === "string").slice(-MAX_TASK_EVENTS).map((event) => event.state === "running" ? { ...event, state: "info" as const, detail: "Interrupted by application restart; run again to verify." } : event)
    : [];
  return {
    id: value.id,
    objective: value.objective,
    workspacePath: value.workspacePath,
    createdAt: value.createdAt,
    updatedAt: typeof value.updatedAt === "number" ? value.updatedAt : now,
    status,
    events,
    ...(plan ? { plan } : {}),
    repository,
  };
}

export function isVerificationCommand(command: string): boolean {
  const value = command.trim().toLowerCase();
  return /^(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?(?:test|build|lint|check|typecheck)\b/.test(value)
    || /^(?:cargo\s+(?:test|check|clippy)|pytest\b|python\s+-m\s+pytest\b|go\s+test\b|mvn\s+(?:test|verify)\b|gradle\w*\s+(?:test|check|build)\b)/.test(value)
    || /^(?:make|just)\s+(?:test|check|lint|build)\b/.test(value);
}

/** Match a command-completion event without persisting the raw command. This
 * is deliberately only an identity token: display text still goes through
 * Husk's secret scanner before it enters a saved task. */
export function taskCommandFingerprint(command: string): string {
  const value = command.trim().replace(/\s+/g, " ");
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function deriveAiTaskStages(task: AiTaskState): AiTaskStage[] {
  const hasProject = task.events.some((event) => event.type === "project" && event.state === "complete");
  const hasScope = Boolean(task.workspacePath);
  const requests = task.events.filter((event) => event.type === "request").length;
  const tools = task.events.filter((event) => event.type === "tool" && event.state === "complete").length;
  const responses = task.events.filter((event) => event.type === "response" && event.state === "complete").length;
  const proposed = task.events.filter((event) => event.type === "edit-proposed" && event.state === "review").length;
  const applied = task.events.filter((event) => event.type === "edit-applied" && event.state === "complete").length;
  const lastChange = Math.max(0, ...task.events.filter((event) => event.type === "edit-applied").map((event) => event.at));
  const latestChecks = new Map<string, AiTaskEvent>();
  for (const event of task.events.filter((event) => event.type === "check")) {
    latestChecks.set(event.commandFingerprint ?? event.command ?? event.label, event);
  }
  const checks = [...latestChecks.values()].filter((event) => (event.startedAt ?? event.at) >= lastChange);
  const newestCheck = (state: AiTaskEventState) => [...checks].reverse().find((event) => event.state === state);
  const failedCheck = newestCheck("failed");
  const passedCheck = newestCheck("complete");
  const runningCheck = newestCheck("running");

  const contextState: AiTaskStageState = hasProject || hasScope ? "complete" : task.status === "running" ? "active" : "pending";
  const workState: AiTaskStageState = task.status === "completed"
    ? "complete"
    : requests > 0 || tools > 0 || responses > 0
      ? "active"
      : "pending";
  const changesState: AiTaskStageState = proposed > 0
    ? "review"
    : applied > 0
      ? "complete"
      : "pending";
  const verifyState: AiTaskStageState = runningCheck
    ? "active"
    : failedCheck
      ? "failed"
      : passedCheck
        ? "complete"
        : "pending";

  return [
    { id: "context", label: "Context", state: contextState, detail: hasProject ? "Project Lens ready" : "Workspace pinned" },
    { id: "work", label: "Work", state: workState, detail: tools ? `${tools} Glyph action${tools === 1 ? "" : "s"}` : responses ? `${responses} response${responses === 1 ? "" : "s"}` : requests ? "AI working" : "Not started" },
    { id: "changes", label: "Changes", state: changesState, detail: proposed ? `${proposed} to review` : applied ? `${applied} applied` : "No file changes" },
    { id: "verify", label: "Checks", state: verifyState, detail: runningCheck?.label ?? (failedCheck ? `${failedCheck.label} failed` : passedCheck ? `${passedCheck.label} passed` : lastChange ? "Run after latest change" : "Not run") },
  ];
}

export function taskProgress(task: AiTaskState): number {
  const weights: Record<AiTaskStageState, number> = { pending: 0, active: 0.5, review: 0.65, complete: 1, failed: 0.75 };
  const stages = deriveAiTaskStages(task);
  return Math.round((stages.reduce((sum, stage) => sum + weights[stage.state], 0) / stages.length) * 100);
}

export function taskModeSystemContext(task: AiTaskState): string {
  return [
    "You are working inside Glyph Task Mode: a supervised task, not an autonomous background agent.",
    `Task objective: ${task.objective}`,
    `Pinned workspace: ${task.workspacePath}`,
    "Keep progress grounded in confirmed Glyph tool results and visible terminal output.",
    "Use the smallest useful next action. Never claim a command ran, a check passed, or a file changed unless Glyph returned evidence.",
    "File changes remain reviewable and commands remain subject to Glyph's workspace, draft-input, protected-target, and dangerous-command gates.",
    "Keep a short plan for the objective as a Markdown checklist under a line that reads \"Plan:\", at most 8 steps: \"- [ ]\" for a step still to do and \"- [x]\" for one that is done. Repeat the whole checklist with updated marks whenever a step is done or the plan changes; Glyph shows the person the latest one. Mark a step done only when Glyph returned evidence for it.",
    "Briefly state what was established, what remains, and the next safe step. Do not manufacture completion percentages or hidden work.",
  ].join("\n");
}
