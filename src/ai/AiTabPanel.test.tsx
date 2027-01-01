// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mockPrefs = vi.hoisted(() => ({ aiEnabled: true, aiSidebarWidth: 240, aiSidebarGrouping: "date" as "date" | "workspace" }));
vi.mock("../settings/preferences", () => ({
  usePrefs: () => mockPrefs,
  setPrefs: vi.fn(),
}));
vi.mock("../terminal/TerminalAiComposer", () => ({
  TerminalAiComposer: ({ sessionId, onShowSessionList, maximized, onToggleMaximize }: { sessionId: string; onShowSessionList?: () => void; maximized?: boolean; onToggleMaximize?: () => void }) => {
    const [draft, setDraft] = useState("");
    return <div data-composer-session={sessionId}>
      {onShowSessionList && <button className="composer-session-list-btn" onClick={onShowSessionList}>Chats</button>}
      {onToggleMaximize && <button aria-label={maximized ? "Restore workspace layout" : "Maximize Ask Glyph"} onClick={onToggleMaximize} />}
      <textarea className="composer-textarea" value={draft} onChange={(event) => setDraft(event.target.value)} />
    </div>;
  },
}));

import { AiTabPanel, sessionMatchesQuery, workspaceGroup } from "./AiTabPanel";
import { createSession, deleteSession, ensureSession, getAllSessions, getSession, setActiveSessionId, setSessionPinned, updateSession } from "./sessionStore";
import { addPendingEdit, clearPendingEdits } from "./pendingEdits";
import { addPendingMcpAction, getPendingMcpActions, removePendingMcpAction } from "./pendingActions";
import { setPrefs } from "../settings/preferences";

let root: Root;
let container: HTMLDivElement;
let observed: ResizeObserverCallback;
let width: number;
let disconnect: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  width = 1000; disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) { observed = callback; }
    observe() {} disconnect = disconnect;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ width, left: 0 } as DOMRect));
  for (const session of getAllSessions()) if (session.id !== "global") deleteSession(session.id);
  updateSession("global", (session) => ({ ...session, name: "General chat", messages: [], input: "", archived: false, task: undefined }));
  setActiveSessionId("global"); clearPendingEdits(); mockPrefs.aiSidebarGrouping = "date";
  getPendingMcpActions().forEach((action) => removePendingMcpAction(action.id));
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
async function render() { await act(async () => root.render(<AiTabPanel onClose={() => {}} onReturnToTerminal={() => {}} />)); }

it("keeps the chat list independent of Maximize, which the persistent header carries in both states", async () => {
  const toggle = vi.fn();
  const show = (maximized: boolean) => act(async () => root.render(<AiTabPanel onClose={() => {}} onReturnToTerminal={() => {}} maximized={maximized} onToggleMaximize={toggle} />));
  await show(false);
  const textarea = container.querySelector<HTMLTextAreaElement>("textarea")!;
  await type(textarea, "Draft kept across Maximize");
  // The list's own control hides the list; it is not a maximize control.
  expect(container.querySelector('[aria-label="Focus conversation"]')).toBeNull();
  await click("Hide chats");
  expect(container.querySelector('[role="complementary"]')).toBeNull();
  expect(toggle).not.toHaveBeenCalled();
  await click("Maximize Ask Glyph"); expect(toggle).toHaveBeenCalledOnce();
  await show(true);
  // Maximized: the same composer and draft, the list as it was, and Restore in the header.
  expect(container.querySelector("textarea")).toBe(textarea); expect(textarea.value).toBe("Draft kept across Maximize");
  expect(container.querySelector('[role="complementary"]')).toBeNull();
  await click("Chats"); expect(container.querySelector('[role="complementary"]')).not.toBeNull();
  await click("Restore workspace layout"); expect(toggle).toHaveBeenCalledTimes(2);
  await show(false);
  expect(container.querySelector('[role="complementary"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="Maximize Ask Glyph"]')).not.toBeNull();
});

it("renders readable 16px glyphs for compact chat header and row actions", async () => {
  await render();
  const actions = container.querySelectorAll(".ai-session-heading button svg, .ai-session-row-actions button svg");
  expect(actions.length).toBeGreaterThan(2);
  actions.forEach(icon => expect(icon.getAttribute("width")).toBe("16"));
});
it("gives every chat one conversation icon and says where a terminal chat belongs beneath its title", async () => {
  ensureSession("tab-7", { name: "Terminal 7", source: "terminal", tabId: 7 });
  for (const id of ["global", "tab-7"]) updateSession(id, (session) => ({ ...session, messages: [{ role: "user", content: "synthetic question" }] }));
  await render();
  const row = (id: string) => container.querySelector<HTMLElement>(`[data-session-id="${id}"]`)!;
  const icon = (id: string) => row(id).querySelector(".ai-session-row-icon svg")!;
  expect(icon("tab-7").getAttribute("width")).toBe("18");
  expect(icon("tab-7").innerHTML).toBe(icon("global").innerHTML);
  expect(row("tab-7").querySelector(".ai-session-row-where")?.textContent).toMatch(/^Terminal · /);
  // The age shares that quiet line, so the title keeps the row's width.
  expect(row("tab-7").querySelector(".ai-session-row-meta time")).not.toBeNull();
  expect(row("tab-7").querySelector(".ai-session-row-title time")).toBeNull();
});
it("heads Not started and Archived like the list's other sections, with a count and a chevron that follows the section", async () => {
  createSession({ name: "Fresh idea", source: "ai-tab" });
  const kept = sample("Finished rollout"); updateSession(kept.id, (value) => ({ ...value, archived: true }));
  await render();
  const toggles = Array.from(container.querySelectorAll<HTMLButtonElement>(".ai-session-section-toggle"));
  expect(toggles.map((toggle) => toggle.textContent)).toEqual(["Not started 1", "Archived 1"]);
  for (const toggle of toggles) {
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.querySelector(".ai-session-section-count")?.textContent).toBe("1");
    // The chevron turns from the section's state, not from an inline style.
    expect(toggle.querySelector("svg")?.getAttribute("style")).toBeNull();
  }
  await act(async () => toggles[1].click());
  expect(toggles[1].getAttribute("aria-expanded")).toBe("true");
  const archived = container.querySelector(`[data-session-id="${kept.id}"]`)!;
  // Quieter by its section's ink, never by fading the whole row.
  expect(archived.closest(".ai-session-archive")).not.toBeNull();
  expect(archived.closest("[class*='opacity-']")).toBeNull();
});
it("draws chat rows with the shared sidebar row, one heading voice and the conversations' mint", () => {
  const css = read("./AiTabPanel.css");
  expect(css).toMatch(/\.ai-session-row \{[^}]*border-radius: var\(--glyph-side-row-radius/);
  expect(css).toMatch(/\.ai-session-row-main \{[^}]*gap: var\(--glyph-side-row-gap[^}]*padding: var\(--glyph-side-row-pad-block[^)]*\) var\(--glyph-side-row-pad-inline/);
  expect(css).toContain(".ai-session-row:not(.is-active):hover { background: var(--glyph-side-row-hover);");
  expect(css).toContain(".ai-session-row.is-active { background: var(--glyph-side-row-selected");
  expect(css).toContain(".ai-session-row.is-active .ai-session-row-name { color: var(--glyph-side-row-selected-ink");
  // Mint marks the conversations, quietly at rest; the accent stays the selection's.
  expect(css).toMatch(/\.ai-session-row-icon \{[^}]*color: color-mix\(in srgb, var\(--glyph-hue-glyph[^;]*var\(--glyph-hue-quiet/);
  expect(css).toMatch(/\.ai-session-title svg \{[^}]*color: var\(--glyph-hue-glyph/);
  expect(css).not.toMatch(/\.ai-session-row[^{]*\{[^}]*color: var\(--glyph-accent[^}]*\}/);
  // Sentence-case headings on the shared scale: no small capitals, no off-scale sizes.
  expect(css).not.toMatch(/text-transform: uppercase|\b(?:10\.5|11\.5)px/);
  expect(read("./AiTabPanel.tsx")).not.toMatch(/text-\[11(?:\.5)?px\]|text-muted-foreground\/40/);
});
async function click(label: string) {
  const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.getAttribute("aria-label") === label || item.textContent === label);
  // Rename, Archive, Unarchive and Delete live in each row's More menu: open
  // it from the keyboard, choose the item, and return the menu's trigger (the
  // control focus goes back to).
  const menuAction = !button && /^(Rename|Archive|Unarchive|Delete) (.+)$/.exec(label);
  if (menuAction) {
    const trigger = container.querySelector<HTMLButtonElement>(`button[aria-label="More actions for ${menuAction[2]}"]`);
    expect(trigger, `More actions for ${menuAction[2]}`).not.toBeNull();
    await act(async () => { trigger!.focus(); trigger!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((element) => element.getAttribute("aria-label") === label);
    expect(item, label).toBeDefined(); await act(async () => item!.click()); await frame();
    // The menu hands focus back on a timer as it closes: let that run too.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    return trigger!;
  }
  expect(button, label).toBeDefined(); await act(async () => button!.click()); return button!;
}
async function type(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
  await act(async () => element.dispatchEvent(new Event("input", { bubbles: true })));
}
async function key(element: Element, value: string, extra: KeyboardEventInit = {}) {
  await act(async () => element.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true, ...extra })));
}
async function resize(next: number) {
  width = next;
  await act(async () => observed([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver));
}
async function frame() { await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))); }
function search() { return container.querySelector<HTMLInputElement>('[aria-label="Search chats and messages"]')!; }
function sample(name = "Deployment investigation", content = "An earlier request about a cache outage") {
  const session = createSession({ name, source: "ai-tab" });
  updateSession(session.id, (value) => ({ ...value, messages: [{ role: "user", content }, { role: "assistant", content: "All done" }] }));
  return getSession(session.id);
}

it("finds earlier and long messages without limiting search to a row preview", () => {
  const session = { name: "Deployment", messages: [{ role: "user" as const, content: `${"long line ".repeat(100)}Need Redis cache evidence` }, { role: "assistant" as const, content: "Done" }] };
  expect(sessionMatchesQuery(session, "redis EVIDENCE")).toBe(true);
  expect(sessionMatchesQuery(session, "dply")).toBe(true);
  expect(sessionMatchesQuery(session, "missing")).toBe(false);
  expect(sessionMatchesQuery(session, "  ")).toBe(true);
  expect(sessionMatchesQuery({ ...session, messages: [{ role: "assistant", content: "new streamed content" }] }, "streamed")).toBe(true);
});

it("shows matching archived messages immediately without a false empty state", async () => {
  const session = sample(); updateSession(session.id, (value) => ({ ...value, archived: true }));
  await render(); await type(search(), "cache outage");
  expect(container.querySelector(`[data-session-id="${session.id}"]`)).not.toBeNull();
  expect(container.textContent).not.toContain("No matching chats");
  expect(container.querySelector('[aria-expanded="true"]')).not.toBeNull();
  await type(search(), "unknown exact phrase"); expect(container.textContent).toContain("No matching chats");
});

it("uses actual container width and preserves the mounted draft while the compact drawer opens and closes", async () => {
  await render(); const textarea = container.querySelector<HTMLTextAreaElement>("textarea")!;
  await type(textarea, "Unsent important draft"); await resize(480);
  expect(container.querySelector(".ai-session-sidebar")).toBeNull();
  const opener = await click("Chats"); opener.focus();
  const drawer = container.querySelector('[role="dialog"]')!;
  expect(drawer).not.toBeNull(); expect(document.activeElement).toBe(search());
  expect(container.querySelector(".ai-tab-conversation")?.hasAttribute("inert")).toBe(true);
  expect(container.querySelector("textarea")).toBe(textarea); expect(textarea.value).toBe("Unsent important draft");
  await key(search(), "Escape"); await frame();
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.querySelector(".ai-tab-conversation")?.hasAttribute("inert")).toBe(false);
  expect(document.activeElement?.textContent).toBe("Chats"); expect(textarea.value).toBe("Unsent important draft");
  await resize(1000); expect(container.querySelector('[role="complementary"]')).not.toBeNull(); expect(container.querySelector("textarea")).toBe(textarea);
});

it("traps keyboard traversal inside the compact list and selects a conversation without leaving it inert", async () => {
  const session = sample(); width = 400; await render(); await click("Chats");
  const controls = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button:not(:disabled)'));
  controls[0].focus(); await key(controls[0], "Tab", { shiftKey: true }); expect(document.activeElement).toBe(controls[controls.length - 1]);
  await key(controls[controls.length - 1], "Tab"); expect(document.activeElement).toBe(controls[0]);
  await click(session.name); await frame();
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.querySelector(".ai-tab-conversation")?.hasAttribute("inert")).toBe(false);
  expect(container.querySelector('[data-composer-session]')?.getAttribute("data-composer-session")).toBe(session.id);
  expect(document.activeElement).toBe(container.querySelector("textarea"));
});

it("supports bounded keyboard resizing and exposes the selected conversation", async () => {
  await render(); const separator = container.querySelector('[role="separator"]')!;
  expect(container.querySelector('[aria-current="true"]')?.getAttribute("aria-label")).toBe("General chat");
  await key(separator, "ArrowRight"); expect(separator.getAttribute("aria-valuenow")).toBe("256");
  expect(setPrefs).toHaveBeenCalledWith({ aiSidebarWidth: 256 });
  await resize(700); await key(separator, "End"); expect(separator.getAttribute("aria-valuenow")).toBe("340");
  await key(separator, "Home"); expect(separator.getAttribute("aria-valuenow")).toBe("160");
});

it("requires explicit target confirmation and allows cancel or Escape without deleting", async () => {
  const session = sample(); await render(); const trigger = await click(`Delete ${session.name}`);
  expect(getAllSessions().some((item) => item.id === session.id)).toBe(true);
  expect(container.querySelector(".ai-session-delete-confirm")?.textContent).toContain(session.name);
  expect(document.activeElement?.textContent).toBe("Cancel");
  await key(document.activeElement!, "Escape"); await frame(); expect(document.activeElement).toBe(trigger);
  expect(getAllSessions().some((item) => item.id === session.id)).toBe(true);
  await click(`Delete ${session.name}`); await click("Cancel");
  expect(getAllSessions().some((item) => item.id === session.id)).toBe(true);
  await click(`Delete ${session.name}`); await click("Delete chat");
  expect(getAllSessions().some((item) => item.id === session.id)).toBe(false); expect(document.activeElement).toBe(search());
});

it("blocks deletion of streaming chats and chats with new pending proposals", async () => {
  const session = sample(); updateSession(session.id, (value) => ({ ...value, messages: [{ role: "assistant", content: "Working", streaming: true }] }));
  await render(); await click(`Delete ${session.name}`);
  const confirm = () => container.querySelector<HTMLButtonElement>(".ai-session-delete-accept")!;
  expect(confirm().disabled).toBe(true); expect(container.textContent).toContain("Stop the active response");
  await act(async () => updateSession(session.id, (value) => ({ ...value, messages: [] })));
  expect(confirm().disabled).toBe(false);
  await act(async () => { addPendingEdit({ sessionId: session.id, path: "/project/a", search: "old", replace: "new" }); });
  expect(confirm().disabled).toBe(true); expect(container.textContent).toContain("Review or dismiss");
  await act(async () => clearPendingEdits());
  await act(async () => { addPendingMcpAction({ sessionId: session.id, label: "Create issue", request: { kind: "mcp.call", serverId: "issues", toolName: "create", input: {} } }); });
  expect(confirm().disabled).toBe(true);
});

it("rechecks proposals synchronously if one arrives between rendering and the delete click", async () => {
  const session = sample(); await render(); await click(`Delete ${session.name}`);
  const confirm = container.querySelector<HTMLButtonElement>(".ai-session-delete-accept")!;
  expect(confirm.disabled).toBe(false);
  await act(async () => {
    addPendingEdit({ sessionId: session.id, path: "/project/a", search: "before", replace: "after" });
    confirm.click();
  });
  expect(getAllSessions().some((item) => item.id === session.id)).toBe(true);
  expect(confirm.disabled).toBe(true);
});

it("preserves the rename during IME Enter and cancels Escape without a blur save", async () => {
  const session = sample(); await render(); await click(`Rename ${session.name}`);
  const input = container.querySelector<HTMLInputElement>(`input[aria-label="Rename ${session.name}"]`)!;
  await type(input, "Changed name"); await key(input, "Enter", { isComposing: true });
  expect(container.contains(input)).toBe(true); expect(getSession(session.id).name).toBe(session.name);
  await key(input, "Escape"); await frame(); expect(getSession(session.id).name).toBe(session.name);
  expect(document.activeElement?.getAttribute("aria-label")).toBe(session.name);
  await click(`Rename ${session.name}`); const next = container.querySelector<HTMLInputElement>(`input[aria-label="Rename ${session.name}"]`)!;
  await type(next, "Final name"); await key(next, "Enter"); expect(getSession(session.id).name).toBe("Final name");
});

it("saves a non-empty rename on blur without stealing the next control's focus", async () => {
  const session = sample(); await render(); await click(`Rename ${session.name}`);
  const input = container.querySelector<HTMLInputElement>(`input[aria-label="Rename ${session.name}"]`)!;
  await type(input, "Renamed on blur"); await act(async () => search().focus()); await frame();
  expect(getSession(session.id).name).toBe("Renamed on blur"); expect(document.activeElement).toBe(search());
});

it("keeps an archived active chat visible and disconnects its observer on unmount", async () => {
  const session = sample(); setActiveSessionId(session.id); await render(); await click(`Archive ${session.name}`);
  expect(container.querySelector(`[data-session-id="${session.id}"] [aria-current="true"]`)).not.toBeNull();
  // The row's menu observes its own size while open; the panel's observer is
  // the one disconnected when the panel unmounts.
  const before = disconnect.mock.calls.length;
  await act(async () => root.render(null)); expect(disconnect).toHaveBeenCalledTimes(before + 1);
});

it("pins a conversation above the date groups without changing its recency", async () => {
  const older = createSession({ source: "ai-tab", name: "Cache plan" });
  updateSession(older.id, (session) => ({ ...session, messages: [{ role: "user", content: "q" }] }));
  const recency = getSession(older.id).updatedAt;
  setSessionPinned(older.id, true);
  expect(getSession(older.id).updatedAt).toBe(recency);
  await render();
  const pinned = container.querySelector('[role="group"][aria-label="Pinned"]');
  expect(pinned?.textContent).toContain("Cache plan");
  expect(container.querySelector('[aria-label="Cache plan, pinned"]')).not.toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Unpin Cache plan"]')!.click());
  expect(getSession(older.id).pinned).toBeUndefined();
  expect(container.querySelector('[role="group"][aria-label="Pinned"]')).toBeNull();
});

it("optionally groups conversations by workspace and toggles the preference", async () => {
  const relay = createSession({ source: "ai-tab", name: "Relay chat", workspacePath: "/work/relay" });
  const general = createSession({ source: "ai-tab", name: "Loose chat" });
  for (const id of [relay.id, general.id]) updateSession(id, (session) => ({ ...session, messages: [{ role: "user", content: "q" }] }));
  mockPrefs.aiSidebarGrouping = "workspace";
  await render();
  expect(container.querySelector('[role="group"][aria-label="relay"]')?.textContent).toContain("Relay chat");
  expect(container.querySelector('[role="group"][aria-label="No workspace"]')?.textContent).toContain("Loose chat");
  const toggle = container.querySelector<HTMLButtonElement>('[aria-label="Group by workspace"]')!;
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  await act(async () => toggle.click());
  expect(setPrefs).toHaveBeenCalledWith({ aiSidebarGrouping: "date" });
});

it("labels workspace groups by folder or SSH host, keeping the full path in the title", () => {
  expect(workspaceGroup({ workspacePath: "/work/relay/" })).toEqual({ key: "local:/work/relay/", label: "relay", title: "/work/relay/" });
  expect(workspaceGroup({ remoteWorkspace: { host: "build-01", path: "/srv/relay" } } as never).label).toBe("relay · build-01");
  expect(workspaceGroup({}).label).toBe("No workspace");
});
