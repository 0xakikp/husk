// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const fixture = vi.hoisted(() => ({ workflows: [] as import("./schema").Workflow[] }));
vi.mock("./store", () => ({ useWorkflows: () => fixture.workflows, loadWorkflows: () => fixture.workflows, saveWorkflows: vi.fn(), newWorkflowId: () => "new", getWorkflowLoadError: () => null }));
vi.mock("./draftStore", () => ({ useWorkflowDraft: () => null, clearWorkflowDraft: vi.fn(), stageWorkflowDraft: vi.fn(), workflowDraftFromSuggestion: vi.fn() }));
vi.mock("./runRequest", () => ({ useWorkflowRunRequest: () => null, clearWorkflowRunRequest: vi.fn() }));
vi.mock("./suggestions", () => ({ useWorkflowSuggestions: () => [], dismissWorkflowSuggestionFingerprint: vi.fn() }));
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => "/project" }));
vi.mock("../settings/preferences", () => ({ usePrefs: () => ({ aiEnabled: false }) }));
vi.mock("../ai/assist", () => ({ refineWorkflowDraft: vi.fn() }));
vi.mock("./execution", () => ({
  captureWorkflowTarget: vi.fn(() => null), workflowTargetError: vi.fn(() => "No verified terminal"), executeWorkflow: vi.fn(),
  /* Production Guard review double (WorkflowReview.test.ts covers the runner's guard states). */
  reviewWorkflow: vi.fn(async (compiled: { command: string }) => ({
    command: compiled.command, decision: { kind: "run" }, protection: { level: "trusted", reasons: [], warnings: [] },
    evidence: { location: { kind: "local", folder: "/project" }, folder: "/project" }, facts: [], notes: [],
    binding: { command: compiled.command, leafId: 1, scopeToken: "session:7" },
  })),
  WorkflowReviewError: class WorkflowReviewError extends Error {},
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: vi.fn(), open: vi.fn() }));
vi.mock("../fs", () => ({ writeFile: vi.fn(), readFileScoped: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
import { RunbooksDialog } from "./RunbooksDialog";
import { CommandCenterContext, commandCenterShortcut } from "../shell/menuShortcuts";
import { saveWorkflows } from "./store";
import { captureWorkflowTarget, executeWorkflow, workflowTargetError } from "./execution";
import { compileWorkflow } from "./params";
import { open, save } from "@tauri-apps/plugin-dialog";
import { writeFile, readFileScoped } from "../fs";
import { addLinkedScript, getWorkflowLibrary, WORKFLOW_LIBRARY_STORAGE_KEY } from "./library";
import { beginWorkflowRun, clearWorkflowRunStatuses, getWorkflowRunStatus } from "./runStatus";
import { publishTerminalCommandRun } from "../ai/terminalContext";
import { getWorkflowEditorSession, discardWorkflowEditor, collapseWorkflowEditor, resumeWorkflowEditor, addWorkflowCapture } from "./editorSession";
let container: HTMLDivElement; let root: Root;
beforeEach(() => {
  fixture.workflows = [{ id: "wf_1", name: "Check", steps: ["git status"] }];
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.removeItem(WORKFLOW_LIBRARY_STORAGE_KEY);
  window.dispatchEvent(new StorageEvent("storage", { key: WORKFLOW_LIBRARY_STORAGE_KEY }));
  clearWorkflowRunStatuses();
  const session = getWorkflowEditorSession(); if (session) discardWorkflowEditor(session.key);
  vi.mocked(captureWorkflowTarget).mockReturnValue(null);
  vi.mocked(workflowTargetError).mockReturnValue("No verified terminal");
  vi.mocked(executeWorkflow).mockReset().mockResolvedValue(undefined);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); clearWorkflowRunStatuses(); const session = getWorkflowEditorSession(); if (session) discardWorkflowEditor(session.key); vi.unstubAllGlobals(); });
async function render(active = true) { await act(async () => { root.render(createElement(RunbooksDialog, { inline: true, active })); await vi.dynamicImportSettled(); }); }
it("uses one labelled icon-button style for command, workflow and linked-script actions", async () => {
  fixture.workflows.push({ id: "cmd_1", kind: "command", name: "Dir", steps: ["pwd"] });
  addLinkedScript({ name: "Environment", path: "/project/scripts/check-env.sh" });
  await render();
  const cards = [...container.querySelectorAll(".wf-library-item")];
  expect(cards).toHaveLength(3);
  for (const card of cards) {
    expect(card.classList.contains("rb-item")).toBe(false);
    expect(card.querySelectorAll("button.wf-library-action")).toHaveLength(3);
    expect(card.querySelectorAll(".ai-icon, .rb-run")).toHaveLength(0);
    for (const button of card.querySelectorAll("button.wf-library-action")) {
      expect(button.getAttribute("aria-label")).toBeTruthy();
      expect(button.getAttribute("type")).toBe("button");
      expect(button.querySelector("svg")?.getAttribute("width")).toBe("16");
      expect(button.querySelector("svg")?.getAttribute("height")).toBe("16");
    }
  }
  expect(container.querySelector<HTMLButtonElement>('[aria-label="Open Environment"]')?.disabled).toBe(true);
  const commandDetail = container.querySelector('[data-item-id="cmd_1"] .wf-library-detail');
  expect(commandDetail?.textContent).toBe("Terminal shell");
  expect(commandDetail?.getAttribute("title")).toBe("pwd");
  expect(container.querySelector('[data-item-id="wf_1"] .wf-library-detail')?.textContent).toBe("1 step");
  expect(executeWorkflow).not.toHaveBeenCalled();
});

it("reserves full icon targets beside a shrinkable name instead of overflowing the rail", () => {
  const css = readFileSync(resolve("src/workflows/workflowLibrary.css"), "utf8");
  expect(css).toMatch(/\.wf-library-item\s*\{[^}]*grid-template-columns: 28px minmax\(0,1fr\) 58px;[^}]*min-width: 0/);
  expect(css).toMatch(/\.wf-library-meta\s*\{[^}]*min-width: 0/);
  expect(css).toMatch(/\.wf-library-action\s*\{[^}]*box-sizing: border-box;[^}]*width: 28px; height: 28px;[^}]*padding: 0;[^}]*background: transparent/);
  expect(css).toMatch(/\.wf-library-action > svg\s*\{[^}]*width: 16px; height: 16px/);
  expect(css).not.toMatch(/\.wf-library-item-actions \.ai-icon/);
});

it("edits inside the existing workflow rail instead of adding a workspace column", async () => {
  await render(); expect(saveWorkflows).not.toHaveBeenCalled();
  await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Edit Check"]')!.click(); await vi.dynamicImportSettled(); });
  expect(document.querySelector(".workflow-dialog")).toBeNull();
  expect(getWorkflowEditorSession()?.workflow).toEqual({ id: "wf_1", name: "Check", steps: ["git status"] });
  expect(container.querySelector(".workflow-sidebar-editor")).not.toBeNull();
  expect(container.querySelector('[aria-label="Review & run Check"]')).toBeNull();
  expect(container.querySelector('[aria-label="Workflow name"]')).not.toBeNull();
  expect(document.querySelector(".workflow-dock")).toBeNull();
  expect(container.querySelector("[inert]")).toBeNull();
  expect(executeWorkflow).not.toHaveBeenCalled();
});
it("returns to the list on collapse and restores the draft in that same rail", async () => {
  await render();
  await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Edit Check"]')!.click(); await vi.dynamicImportSettled(); });
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Collapse workflow editor"]')!.click());
  expect(container.querySelector(".workflow-sidebar-editor")).toBeNull(); expect(container.textContent).toContain("Resume draft");
  await act(async () => { resumeWorkflowEditor(); await vi.dynamicImportSettled(); });
  expect(container.querySelector<HTMLInputElement>('[aria-label="Workflow name"]')?.value).toBe("Check");
  expect(executeWorkflow).not.toHaveBeenCalled(); expect(saveWorkflows).not.toHaveBeenCalled();
});
it("keeps the current draft when starting another workflow is cancelled", async () => {
  await render(); await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Edit Check"]')!.click());
  const original = getWorkflowEditorSession(); vi.stubGlobal("confirm", vi.fn().mockReturnValue(false));
  await act(async () => collapseWorkflowEditor(original!.key));
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="New workflow"]')!.click());
  expect(getWorkflowEditorSession()?.key).toBe(original!.key); expect(getWorkflowEditorSession()?.workflow).toEqual(original!.workflow); expect(saveWorkflows).not.toHaveBeenCalled();
});
it("does not leave a run review floating over another sidebar view", async () => {
  await render(); await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Review & run Check"]')!.click());
  expect(document.querySelector(".workflow-dialog")).not.toBeNull();
  await render(false); expect(document.querySelector(".workflow-dialog")).toBeNull();
  await render(true); expect(document.querySelector(".workflow-dialog")).not.toBeNull();
  expect(executeWorkflow).not.toHaveBeenCalled();
});
it("shows an explicitly captured draft rather than stacking it with an older run review", async () => {
  await render(); await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Review & run Check"]')!.click());
  await act(async () => { addWorkflowCapture("pwd", "ai-code", "new", null); await vi.dynamicImportSettled(); });
  expect(document.querySelector(".workflow-dialog")).toBeNull();
  expect(container.querySelector<HTMLTextAreaElement>('[aria-label="Step 1 command"]')?.value).toBe("pwd");
  await act(async () => collapseWorkflowEditor(getWorkflowEditorSession()!.key));
  expect(document.querySelector(".workflow-dialog")).toBeNull();
  expect(executeWorkflow).not.toHaveBeenCalled(); expect(saveWorkflows).not.toHaveBeenCalled();
});
it("opens a preview with one explicit Run workflow action without executing parameterless workflows", async () => {
  await render(); await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Review & run Check"]')!.click());
  const dialog = document.querySelector(".workflow-dialog")!;
  expect(dialog.classList.contains("workflow-run-dialog")).toBe(true);
  expect(dialog.textContent).toContain("Run workflow");
  expect(dialog.textContent).toContain("git status");
  expect(dialog.querySelector('input[type="checkbox"]')).toBeNull();
  expect(dialog.querySelector('details')?.open).toBe(false);
  expect(dialog.querySelector('details summary')?.textContent).toBe("Execution details");
  expect(dialog.querySelector('ol.wf-run-steps > li.wf-run-step pre')?.textContent).toBe("git status");
  const body = dialog.querySelector(".workflow-dialog-body")!;
  const footer = dialog.querySelector(".workflow-dialog-footer")!;
  expect(footer).not.toBeNull();
  expect(body.contains(footer)).toBe(false);
  expect(footer.parentElement).toBe(dialog);
  const runButtons = [...dialog.querySelectorAll("button")].filter((button) => button.textContent === "Run workflow");
  expect(runButtons).toHaveLength(1);
  expect(footer.contains(runButtons[0])).toBe(true);
  expect(runButtons[0].disabled).toBe(true);
  expect(executeWorkflow).not.toHaveBeenCalled(); expect(saveWorkflows).not.toHaveBeenCalled();
});
it("closes the run preview after the explicit action submits to a verified target", async () => {
  const target = { leafId: 1, scope: { ptyId: 7, cwd: "/project", isRemote: false, host: null, scopeToken: "session:7" } };
  vi.mocked(captureWorkflowTarget).mockReturnValue(target);
  vi.mocked(workflowTargetError).mockReturnValue(null);
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Review & run Check"]')!.click());
  expect(executeWorkflow).not.toHaveBeenCalled();
  const run = [...document.querySelectorAll<HTMLButtonElement>(".workflow-dialog button")].find((button) => button.textContent === "Run workflow")!;
  expect(run.disabled).toBe(false);
  await act(async () => run.click());
  const workflow = { id: "wf_1", name: "Check", steps: ["git status"] };
  expect(executeWorkflow).toHaveBeenCalledExactlyOnceWith(workflow, {}, target, compileWorkflow(workflow, {}).command, { review: expect.objectContaining({ command: compileWorkflow(workflow, {}).command }) });
  expect(document.querySelector(".workflow-dialog")).toBeNull();
  expect(container.querySelector('[aria-label="Review & run Check"]')).not.toBeNull();
  expect(saveWorkflows).not.toHaveBeenCalled();
});
it("exports versioned JSON to a user-chosen file and does nothing on cancellation", async () => {
  vi.mocked(save).mockResolvedValueOnce(null).mockResolvedValueOnce("/exports/backup.json");
  await render();
  for (let i = 0; i < 2; i++) {
    const menu = container.querySelector<HTMLButtonElement>('[aria-label="Workflow options"]')!;
    await act(async () => menu.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((node) => node.textContent === "Export all workflows…")!;
    await act(async () => item.click());
    if (i === 0) expect(writeFile).not.toHaveBeenCalled();
  }
  expect(writeFile).toHaveBeenCalledWith("/exports/backup.json", expect.stringContaining('"version": 1'));
  expect(executeWorkflow).not.toHaveBeenCalled();
});

it("shows three labeled creation buttons with decorative icons", async () => {
  await render();
  const buttons = [...container.querySelectorAll(".wf-library-create > button")];
  expect(buttons.map(button => button.textContent)).toEqual(["Save command…", "New workflow", "Link script…"]);
  for (const button of buttons) {
    expect(button.querySelector('svg[aria-hidden="true"]')?.getAttribute("width")).toBe("16");
  }
});

it("opens a new saved-command draft without saving or executing", async () => {
  await render();
  const add = [...container.querySelectorAll("button")].find(button => button.textContent === "Save command…")!;
  await act(async () => { add.click(); await vi.dynamicImportSettled(); });
  expect(getWorkflowEditorSession()?.workflow).toMatchObject({ kind: "command", steps: [""] });
  expect(getWorkflowEditorSession()?.original).toBeNull();
  expect(container.textContent).toContain("Save command");
  expect(container.textContent).not.toContain("Add step");
  expect(saveWorkflows).not.toHaveBeenCalled();
  expect(executeWorkflow).not.toHaveBeenCalled();
});

it("groups and pins saved commands, and reviews the exact direct-shell command", async () => {
  const command = { id: "cmd_1", kind: "command" as const, name: "My login", steps: ["arsloginp sandbox node-1"] };
  fixture.workflows.push(command);
  const target = { leafId: 1, scope: { ptyId: 7, cwd: "/project", isRemote: false, host: null, scopeToken: "session:7" } };
  vi.mocked(captureWorkflowTarget).mockReturnValue(target);
  vi.mocked(workflowTargetError).mockReturnValue(null);
  await render();
  expect(container.querySelector('[aria-label="Commands"] [data-item-kind="command"]')?.textContent).toContain("My login");
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Pin My login"]')!.click());
  expect(getWorkflowLibrary().pinnedWorkflowIds).toEqual(["cmd_1"]);
  expect(container.querySelector('[aria-label="Pinned"] [data-item-kind="command"]')).not.toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Review & run My login"]')!.click());
  expect(executeWorkflow).not.toHaveBeenCalled();
  const dialog = document.querySelector(".workflow-dialog")!;
  expect(dialog.textContent).toContain("Aliases and functions must already be loaded");
  expect(dialog.textContent).not.toContain("Stops on error");
  expect(dialog.querySelector(".wf-run-step pre")?.textContent).toBe(command.steps[0]);
  const run = [...dialog.querySelectorAll("button")].find(button => button.textContent === "Run command")!;
  expect(run.disabled).toBe(false);
  await act(async () => run.click());
  expect(executeWorkflow).toHaveBeenCalledExactlyOnceWith(command, {}, target, command.steps[0], { review: expect.objectContaining({ command: command.steps[0] }) });
  expect(document.querySelector(".workflow-dialog")).toBeNull();
});

it("finds saved command text and exports its direct-shell kind in version 2", async () => {
  fixture.workflows.push({ id: "cmd_1", kind: "command", name: "My login", steps: ["arsloginp sandbox node-1"] });
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Search saved items"]')!.click());
  const input = container.querySelector<HTMLInputElement>('[aria-label="Filter saved items"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "arsloginp");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(container.querySelector('[aria-label="Review & run My login"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="Review & run Check"]')).toBeNull();
  vi.mocked(save).mockResolvedValueOnce("/exports/commands.json");
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Workflow options"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(node => node.textContent === "Export all workflows…")!;
  await act(async () => item.click());
  expect(writeFile).toHaveBeenCalledWith("/exports/commands.json", expect.stringContaining('"version": 2'));
  expect(writeFile).toHaveBeenCalledWith("/exports/commands.json", expect.stringContaining('"kind": "command"'));
  expect(executeWorkflow).not.toHaveBeenCalled();
});

it("filters workflows and scripts locally and restores the list with Escape", async () => {
  addLinkedScript({ name: "Environment", path: "/project/scripts/check-env.sh" });
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Search saved items"]')!.click());
  const input = container.querySelector<HTMLInputElement>('[aria-label="Filter saved items"]')!;
  const query = async (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await query("git status");
  expect(container.querySelector('[aria-label="Review & run Check"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="Review & run Environment"]')).toBeNull();
  await query("scripts/check-env");
  expect(container.querySelector('[aria-label="Review & run Check"]')).toBeNull();
  expect(container.querySelector('[aria-label="Review & run Environment"]')).not.toBeNull();
  await query("not found");
  expect(container.textContent).toContain("No matching commands, workflows or scripts.");
  await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(container.querySelector('[aria-label="Filter saved items"]')).toBeNull();
  expect(container.querySelectorAll(".wf-library-item")).toHaveLength(2);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Search saved items");
  expect(executeWorkflow).not.toHaveBeenCalled();
});

it("shows Clear only inside a populated search, restores input focus, and supports Escape from the button", async () => {
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Search saved items"]')!.click());
  const field = container.querySelector<HTMLInputElement>('[aria-label="Filter saved items"]')!;
  const group = container.querySelector('.wf-library-search')!;
  const clear = () => group.querySelector<HTMLButtonElement>('[aria-label="Clear workflow search"]');
  expect(group.classList.contains("compact-form")).toBe(false);
  expect(clear()).toBeNull();
  const typeQuery = async () => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "unmatched");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await typeQuery();
  expect(clear()?.classList.contains("wf-library-search-clear")).toBe(true);
  await act(async () => { clear()!.focus(); clear()!.click(); });
  expect(field.value).toBe("");
  expect(document.activeElement).toBe(field);
  expect(clear()).toBeNull();
  expect(container.querySelector('[aria-label="Review & run Check"]')).not.toBeNull();
  await typeQuery();
  await act(async () => {
    clear()!.focus();
    clear()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(container.querySelector('.wf-library-search')).toBeNull();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Search saved items");
  expect(executeWorkflow).not.toHaveBeenCalled();
});

it("leads items with Review & run in the Workflows hue on the shared row type, outcomes in status colours", () => {
  const css = readFileSync(resolve("src/workflows/workflowLibrary.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  // Rows on the sidebars' content edge, the play glyph on it too.
  expect(css).toContain(".wf-library-body { padding: 0; }");
  expect(css).toContain("padding: var(--glyph-side-row-pad-block, 6px) var(--glyph-side-row-pad-inline, 6px) var(--glyph-side-row-pad-block, 6px) calc(var(--glyph-side-row-pad-inline, 6px) - 6px);");
  expect(css).toMatch(/\.wf-library-name \{[^}]*font: var\(--glyph-weight-text, 400\) var\(--glyph-type-row, 13px\)\/20px var\(--font-sans\);/);
  expect(css).toMatch(/\.wf-library-detail \{[^}]*font: var\(--glyph-type-meta, 11px\)\/16px var\(--font-sans\);/);
  // Sage for the item's mark, slate for its other actions and the create controls, the accent only when pinned.
  expect(css).toContain(".wf-library-action.wf-library-review { color: var(--glyph-hue-flow, var(--chrome-accent, var(--primary))); }");
  expect(css).toMatch(/\.wf-library-action \{[^}]*color: var\(--glyph-icon-neutral, var\(--muted-foreground\)\);/);
  expect(css).toMatch(/\.wf-library-create > button > svg \{[^}]*color: var\(--glyph-icon-neutral/);
  expect(css).toMatch(/\.wf-library-action\[aria-pressed="true"\] \{[^}]*color: var\(--chrome-accent, var\(--primary\)\);/);
  // A run's outcome is its words, with the status colour beside them.
  expect(css).toContain('.wf-library-run[data-phase="succeeded"] > span { color: var(--glyph-status-success, var(--status-success)); }');
  expect(css).toContain('.wf-library-run[data-phase="failed"] > span { color: var(--glyph-status-danger, var(--destructive)); }');
  expect(css).not.toMatch(/11\.5px|#[0-9a-f]{3,8}\b/i);
  // Menus keep the shared item type rather than a smaller local one.
  expect(readFileSync(resolve("src/workflows/RunbooksDialog.tsx"), "utf8")).not.toContain("text-[11px]");
});

it("keeps the clear action inside the search input without adding a second row", () => {
  const css = readFileSync(resolve("src/workflows/workflowLibrary.css"), "utf8");
  expect(css).toMatch(/\.wf-library-search\s*\{[^}]*position: relative/);
  expect(css).toMatch(/\.wf-library-search \.compact-control\s*\{[^}]*padding-right: 36px/);
  expect(css).toMatch(/\.wf-library-search-clear\s*\{[^}]*position: absolute;[^}]*top: 50%;[^}]*height: 28px/);
});

it("pins workflows and scripts without executing or rewriting definitions", async () => {
  const script = addLinkedScript({ name: "Environment", path: "/project/check.sh" });
  await render();
  for (const name of ["Check", "Environment"]) {
    await act(async () => container.querySelector<HTMLButtonElement>(`[aria-label="Pin ${name}"]`)!.click());
  }
  expect(container.querySelectorAll('section[aria-label="Pinned"] .wf-library-item')).toHaveLength(2);
  expect(JSON.parse(localStorage.getItem(WORKFLOW_LIBRARY_STORAGE_KEY)!)).toMatchObject({ pinnedWorkflowIds: ["wf_1"], pinnedScriptIds: [script.id] });
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Unpin Check"]')!.click());
  expect(container.querySelectorAll('section[aria-label="Pinned"] .wf-library-item')).toHaveLength(1);
  expect(getWorkflowLibrary().scripts).toHaveLength(1);
  expect(executeWorkflow).not.toHaveBeenCalled(); expect(saveWorkflows).not.toHaveBeenCalled();
});

it("links and opens only the original file without reading or executing on discovery", async () => {
  const onOpenScript = vi.fn();
  vi.mocked(open).mockResolvedValueOnce(null).mockResolvedValueOnce("/project/scripts/check.sh");
  await act(async () => root.render(createElement(RunbooksDialog, { inline: true, onOpenScript })));
  const link = () => [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Link script…")!;
  await act(async () => link().click());
  expect(getWorkflowLibrary().scripts).toHaveLength(0);
  await act(async () => link().click());
  expect(getWorkflowLibrary().scripts).toHaveLength(1);
  expect(getWorkflowLibrary().scripts[0].path).toBe("/project/scripts/check.sh");
  expect(readFileScoped).not.toHaveBeenCalled();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Open check.sh"]')!.click());
  expect(onOpenScript).toHaveBeenCalledExactlyOnceWith("/project/scripts/check.sh", "check.sh");
  expect(executeWorkflow).not.toHaveBeenCalled(); expect(saveWorkflows).not.toHaveBeenCalled(); expect(writeFile).not.toHaveBeenCalled();
});

it("requires a local target and an explicit run for a linked script", async () => {
  const script = addLinkedScript({ name: "Environment", path: "/project/check.sh" });
  const scope = { ptyId: 7, cwd: "/project", isRemote: true, host: "prod", scopeToken: "session:7" };
  vi.mocked(captureWorkflowTarget).mockReturnValue({ leafId: 1, scope });
  vi.mocked(workflowTargetError).mockReturnValue(null);
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Review & run Environment"]')!.click());
  const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>(".workflow-dialog button")].find(button => button.textContent === name)!;
  expect(button("Run script").disabled).toBe(true);
  expect(document.querySelector(".workflow-dialog")?.textContent).toContain("cannot run on an SSH host");
  const local = { leafId: 1, scope: { ...scope, isRemote: false, host: null } };
  vi.mocked(captureWorkflowTarget).mockReturnValue(local);
  await act(async () => button("Refresh target").click());
  expect(button("Run script").disabled).toBe(false);
  expect(executeWorkflow).not.toHaveBeenCalled();
  await act(async () => button("Run script").click());
  expect(executeWorkflow).toHaveBeenCalledWith(expect.objectContaining({ id: script.id, steps: ["'/project/check.sh'"] }), {}, local, expect.any(String), { localOnly: true, review: expect.objectContaining({ decision: { kind: "run" } }) });
  expect(document.querySelector(".workflow-dialog")).toBeNull();
});

it("shows observed failure output without rerunning and stays closable if the result is cleared", async () => {
  beginWorkflowRun({ id: "wf_1", name: "Check", steps: ["git status"] }, {},
    { leafId: 1, scope: { ptyId: 7, cwd: "/project", isRemote: false, host: null, scopeToken: "session:7" } }, "git status", "ui:1");
  const submitted = getWorkflowRunStatus("wf_1")!.submittedAt;
  publishTerminalCommandRun({ runId: "ui:1", terminalPtyId: 7, cwd: "/project", command: "git status", output: "not a git repository", exitCode: 128, startedAt: submitted + 1, at: submitted + 2 });
  await render();
  expect(container.textContent).toContain("Last run failed");
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="View output for Check"]')!.click());
  expect(document.querySelector('.workflow-dialog pre')?.textContent).toBe("not a git repository");
  expect(document.querySelector('.workflow-dialog')?.textContent).toContain("exit 128");
  expect(document.querySelector('.workflow-dialog')?.textContent).toContain("Bounded terminal capture");
  await act(async () => clearWorkflowRunStatuses());
  expect(document.querySelector('.workflow-dialog')?.textContent).toContain("Result unavailable");
  const close = [...document.querySelectorAll<HTMLButtonElement>('.workflow-dialog button')].find(button => button.textContent === "Close")!;
  await act(async () => close.click());
  expect(document.querySelector('.workflow-dialog')).toBeNull();
  expect(container.querySelector('[inert]')).toBeNull();
  expect(executeWorkflow).not.toHaveBeenCalled();
});

it("ends a library item's menu with the Command Center when the workspace offers it, after its own actions, and never with Recall", async () => {
  const open = vi.fn();
  await act(async () => { root.render(createElement(CommandCenterContext.Provider, { value: open }, createElement(RunbooksDialog, { inline: true, active: true }))); await vi.dynamicImportSettled(); });
  const card = container.querySelector<HTMLElement>(".wf-library-item")!;
  await act(async () => card.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })));
  // The label without the shortcut hint, which is aria-hidden.
  const label = (node: Element) => [...node.childNodes]
    .filter((child) => !(child instanceof Element && child.getAttribute("aria-hidden") === "true")).map((child) => child.textContent).join("").trim();
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const labels = items.map(label);
  expect(labels[0]).toBe("Pin to top");
  expect(labels).toContain("Review & run…");
  expect(labels.slice(-1)[0]).toBe("Command Center…");
  expect(labels.filter((entry) => entry === "Command Center…")).toHaveLength(1);
  expect(labels).not.toContain("Search command history…");
  const center = items.slice(-1)[0];
  expect(center.previousElementSibling?.getAttribute("role")).toBe("separator");
  expect(center.getAttribute("aria-keyshortcuts")).toBe(commandCenterShortcut().aria);
  expect(center.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe(commandCenterShortcut().label);
  await act(async () => center.click());
  expect(open).toHaveBeenCalledExactlyOnceWith();
  expect(executeWorkflow).not.toHaveBeenCalled();
});
