// @vitest-environment happy-dom
import { act, useEffect, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EditorRevealTarget, OpenFile } from "../editor/EditorArea";
import type { ActiveKind } from "./types";
import { useNotesDock, type NotesDockApi, type NotesOpeningMode } from "../notes/useNotesDock";
import { clearState, markModified, markSaved } from "../editor/dirtyStore";
import type { Preview } from "../browser/previewStore";
import { FILL } from "../browser/viewport";

const life = vi.hoisted(() => ({ editorMount: vi.fn(), editorUnmount: vi.fn(), terminalMount: vi.fn(), terminalUnmount: vi.fn(), previewMount: vi.fn(), previewUnmount: vi.fn(), toast: vi.fn(), exitFocus: vi.fn() }));
vi.mock("../TerminalStack", () => ({ TerminalStack: ({ onOpenLogs }: { onOpenLogs: (id: number) => void }) => {
  useEffect(() => { life.terminalMount(); return () => { life.terminalUnmount(); }; }, []);
  return <div data-terminal><button onClick={() => onOpenLogs(1)}>Open logs</button></div>;
} }));
vi.mock("../editor/EditorArea", () => ({ EditorArea: ({ activePath, visible, files, revealTarget }: { activePath: string | null; visible: boolean; files: OpenFile[]; revealTarget?: EditorRevealTarget | null }) => {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => { life.editorMount(); return () => { life.editorUnmount(); }; }, []);
  return <div data-editor data-visible={visible} data-files={files.map((file) => file.path).join(",")} data-reveal={JSON.stringify(revealTarget ?? null)}>
    <output>{activePath ? drafts[activePath] ?? activePath : ""}</output>
    <button onClick={() => activePath && setDrafts((old) => ({ ...old, [activePath]: `edited ${activePath}` }))}>Edit draft</button>
  </div>;
} }));
vi.mock("../browser/BrowserPanel", () => ({ BrowserPanel: ({ preview, placement }: { preview: { id: string }; placement: string }) => {
  useEffect(() => { life.previewMount(preview.id); return () => { life.previewUnmount(preview.id); }; }, [preview.id]);
  return <div data-preview={preview.id} data-placement={placement} />;
} }));
vi.mock("../terminal/TerminalAiComposer", () => ({ TerminalAiComposer: () => <aside data-ai>AI composer</aside> }));
vi.mock("../terminal/TerminalLogs", () => ({ TerminalLogs: ({ onClose }: { onClose: () => void }) => <section data-logs><button onClick={onClose}>Close logs</button></section> }));
vi.mock("../kubernetes/K8sResourceDetailPanel", () => ({ default: ({ onClose }: { onClose: () => void }) => <section data-kubernetes>Pod details<button onClick={onClose}>Close details</button></section> }));
vi.mock("../docker/DockerDetailPanel", () => ({ DockerDetailPanel: () => <section data-docker>Container details</section> }));
vi.mock("../terminal/TerminalBottomBar", () => ({ TerminalBottomBar: () => <div data-inline-terminal-footer /> }));
vi.mock("../terminal/FailureStrip", () => ({ FailureStrip: () => <div data-strip="failure" /> }));
vi.mock("../terminal/PortDetectedStrip", () => ({ PortDetectedStrip: () => <div data-strip="port" /> }));
vi.mock("../terminal/GitActivityStrip", () => ({ GitActivityStrip: () => <div data-strip="git" /> }));
vi.mock("../terminal/SensitiveOutputStrip", () => ({ SensitiveOutputStrip: () => <div data-strip="sensitive" /> }));
vi.mock("../terminal/EnvironmentWarningStrip", () => ({ EnvironmentWarningStrip: () => <div data-strip="environment" /> }));
vi.mock("../workflows/WorkflowSuggestionStrip", () => ({ WorkflowSuggestionStrip: () => <div data-strip="workflow" /> }));
vi.mock("../ai/sessionStore", () => ({ tabSessionId: (id: number) => String(id) }));
vi.mock("../ai/terminalContext", () => ({ focusActiveTerminal: vi.fn(), getActiveTerminalPtyId: vi.fn(), runInActiveTerminal: vi.fn() }));
vi.mock("../terminal/registry", () => ({ getSessionHandle: vi.fn() }));
vi.mock("../toast", () => ({ toast: life.toast }));

import { WorkspacePanels } from "./WorkspacePanels";
import { WORKSPACE_DOCK_HEIGHT_KEY } from "./workspaceDockLayout";
type Props = ComponentProps<typeof WorkspacePanels>;
let root: Root;
let host: HTMLDivElement;
let height: number;
const observers = new Set<ResizeObserverCallback>();
let api: { open: (path: string, name: string, line?: number, mode?: NotesOpeningMode) => void; openFile: (path: string, name: string) => void; notes: NotesDockApi; fullFiles: OpenFile[]; selectDetails: () => void; returnToTerm: () => void; setKind: (kind: ActiveKind) => void };

function Harness({ split = false, dock = "left", focus = false, previews, previewId = null }: { split?: boolean; dock?: "left" | "right"; focus?: boolean; previews?: Preview[]; previewId?: string | null }) {
  const notes = useNotesDock();
  const [kind, setKind] = useState<ActiveKind>("term");
  const [files, setFiles] = useState<OpenFile[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [selection, setSelection] = useState<Props["selectedK8sResource"]>(null);
  const openFile = (path: string, name: string) => {
    setFiles((old) => old.some((file) => file.path === path) ? old : [...old, { path, name, remoteHost: null }]);
    setActiveFile(path); setKind("file");
  };
  const open = (path: string, name: string, line?: number, mode?: NotesOpeningMode) => {
    const target = notes.open(path, name, line, mode);
    if (target === "tab") {
      setFiles((old) => old.some((file) => file.path === path) ? old : [...old, { path, name, remoteHost: null }]);
      setActiveFile(path); setKind("file");
    } else setKind("term");
  };
  api = { open, openFile, notes, fullFiles: files, selectDetails: () => setSelection({ kind: "pod", name: "api" } as Props["selectedK8sResource"]), returnToTerm: () => setKind("term"), setKind };
  return <WorkspacePanels term={{ tabs: [{ id: 1, focused: 1, root: split
    ? { kind: "split", id: 3, dir: "row", ratio: 0.5, a: { kind: "leaf", id: 1 }, b: { kind: "leaf", id: 2 } }
    : { kind: "leaf", id: 1 } }], activeId: 1 } as Props["term"]}
    activeKind={kind} selectedK8sResource={selection} setSelectedK8sResource={setSelection} selectedDockerResource={null} setSelectedDockerResource={() => {}}
    prefs={{ aiPanelDock: dock, panelGaps: 8 } as Props["prefs"]} bgDataUrl={null} openFiles={files} activeFile={activeFile} notesDock={notes} onOpenNote={open}
    settingsOpen={false} openPanel={null} closeSettings={() => {}} closeGitGraph={() => {}} closeIssues={() => {}} closePullRequests={() => {}} closeSftp={() => {}}
    onOpenBrowser={() => {}} onOpenSourceControl={() => {}} onOpenAi={() => {}} onReturnFromAi={() => {}} onCloseAi={() => {}} chromeOccluded={false}
    focusMode={focus} onExitFocus={life.exitFocus} previews={previews} activePreviewId={previewId} />;
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  height = 800;
  localStorage.clear();
  vi.clearAllMocks();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ width: 1000, height, top: 0, left: 0, right: 1000, bottom: height, x: 0, y: 0, toJSON() {} }));
  vi.stubGlobal("ResizeObserver", class { constructor(private cb: ResizeObserverCallback) { observers.add(cb); } observe() {} disconnect() { observers.delete(this.cb); } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); observers.clear();
  clearState("/notes/A.md"); clearState("/notes/B.md"); vi.restoreAllMocks(); vi.unstubAllGlobals();
});
const editor = () => host.querySelector<HTMLElement>("[data-editor]")!;
const dock = () => host.querySelector<HTMLElement>(".workspace-dock")!;
const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
async function clickText(text: string) {
  const target = [...host.querySelectorAll("button")].find((item) => item.textContent === text)!;
  expect(target).toBeTruthy(); await act(async () => target.click());
}
async function start() { await act(async () => root.render(<Harness />)); }
async function open(path = "/notes/A.md", name = "A.md") { await act(async () => api.open(path, name)); }

it("retains the first content-search line request before the editor has mounted", async () => {
  await start(); expect(editor()).toBeNull();
  await act(async () => {
    api.openFile("/repo/index.ts", "index.ts");
    window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path: "/repo/index.ts", line: 23 } }));
  });
  expect(JSON.parse(editor().dataset.reveal!)).toEqual(expect.objectContaining({ path: "/repo/index.ts", line: 23 }));
  const first = editor().dataset.reveal;
  await act(async () => window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path: "/repo/index.ts", line: 23 } })));
  expect(editor().dataset.reveal).not.toBe(first);
});

it("rejects invalid line requests and lets later Notes navigation replace a search target", async () => {
  await start();
  await act(async () => {
    api.openFile("/repo/index.ts", "index.ts");
    window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path: "/repo/index.ts", line: 23 } }));
  });
  const before = editor().dataset.reveal;
  for (const line of [NaN, Infinity, -1, 0, 1.5, "12"]) {
    await act(async () => window.dispatchEvent(new CustomEvent("husk:reveal-line", { detail: { path: "/repo/index.ts", line } })));
    expect(editor().dataset.reveal).toBe(before);
  }
  await act(async () => api.open("/notes/A.md", "A.md", 7, "tab"));
  expect(JSON.parse(editor().dataset.reveal!)).toEqual(expect.objectContaining({ path: "/notes/A.md", line: 7 }));
});

it("keeps single and split terminals flush without replacing the terminal stack", async () => {
  await start();
  const terminal = host.querySelector("[data-terminal]")!;
  const frame = terminal.parentElement!;
  expect(frame.classList.contains("border")).toBe(false);
  expect(frame.classList.contains("rounded-lg")).toBe(false);
  expect(host.querySelector(".precision-panels")?.getAttribute("style")).toBeNull();
  expect(host.querySelector("[data-inline-terminal-footer]")).toBeNull();
  await act(async () => root.render(<Harness split />));
  expect(host.querySelector("[data-terminal]")).toBe(terminal);
  expect(frame.classList.contains("border")).toBe(false);
  expect(frame.classList.contains("rounded-lg")).toBe(false);
  await act(async () => root.render(<Harness />));
  expect(frame.classList.contains("border")).toBe(false);
  expect(life.terminalMount).toHaveBeenCalledOnce();
  expect(life.terminalUnmount).not.toHaveBeenCalled();
});

it("keeps one editor and all note drafts when switching notes, full tabs, and collapse", async () => {
  await start(); await open();
  const originalEditor = editor();
  await clickText("Edit draft");
  await open("/notes/B.md", "B.md");
  expect(editor()).toBe(originalEditor); expect(editor().dataset.files).toBe("/notes/A.md,/notes/B.md");
  await clickText("Edit draft");
  await clickText("A.md");
  expect(editor().textContent).toContain("edited /notes/A.md");
  await act(async () => button("Collapse workspace dock").click());
  expect(editor().dataset.visible).toBe("false");
  await act(async () => button("Expand workspace dock").click());
  expect(editor().dataset.visible).toBe("true");
  await act(async () => button("Open note in full tab").click());
  expect(editor()).toBe(originalEditor); expect(api.fullFiles.map((file) => file.path)).toEqual(["/notes/A.md"]);
  expect(editor().textContent).toContain("edited /notes/A.md");
  await act(async () => button("Move note below terminal").click());
  await clickText("B.md");
  expect(editor().textContent).toContain("edited /notes/B.md");
  await act(async () => button("Open note in full tab").click());
  expect(api.fullFiles).toHaveLength(2);
  expect(life.editorMount).toHaveBeenCalledOnce(); expect(life.editorUnmount).not.toHaveBeenCalled();
  expect(life.terminalMount).toHaveBeenCalledOnce(); expect(life.terminalUnmount).not.toHaveBeenCalled();
});

it("shares one dock for Notes, Logs and details outside the AI column", async () => {
  await start();
  const terminal = host.querySelector("[data-terminal]")!;
  const terminalColumn = terminal.parentElement!.parentElement!;
  const ai = terminalColumn.parentElement!.querySelector("[data-ai]")!;
  await open();
  expect(terminalColumn.contains(dock())).toBe(true);
  expect(ai.parentElement).toBe(terminalColumn.parentElement);
  expect(ai.contains(dock())).toBe(false);
  const originalDock = dock();
  await clickText("Open logs");
  expect(host.querySelectorAll(".workspace-dock")).toHaveLength(1);
  expect(editor().dataset.visible).toBe("false");
  expect(host.querySelector("[data-logs]")!.closest<HTMLElement>(".workspace-dock-page")!.hidden).toBe(false);
  await act(async () => api.selectDetails());
  expect(host.querySelector("[data-kubernetes]")).not.toBeNull();
  await clickText("Notes");
  expect(dock()).toBe(originalDock); expect(editor().dataset.visible).toBe("true");
  await clickText("Logs");
  expect(host.querySelector("[data-kubernetes]")).not.toBeNull();
  await act(async () => api.open("/notes/A.md", "A.md", undefined, "tab"));
  expect(dock()).toBe(originalDock); // Resource tools remain available beside a full file editor.
  expect(host.querySelectorAll("[data-editor]")).toHaveLength(1);
});

it("sizes each tool from the dock height already stored, and leaves that value alone", async () => {
  localStorage.setItem(WORKSPACE_DOCK_HEIGHT_KEY, "267");
  const written = vi.spyOn(Storage.prototype, "setItem");
  const removed = vi.spyOn(Storage.prototype, "removeItem");
  await start();
  expect(dock()).toBeNull(); // a stored height never opens the dock by itself
  await act(async () => api.selectDetails());
  const tools = [...dock().querySelectorAll(".workspace-tool-tab")].map((tab) => tab.textContent);
  expect(tools).toEqual(["Kubernetes"]);
  expect(dock().style.height).toBe("267px");
  await open();
  expect(dock().style.height).toBe("267px");
  await clickText("Open logs");
  expect(dock().style.height).toBe("267px");
  expect(localStorage.getItem(WORKSPACE_DOCK_HEIGHT_KEY)).toBe("267");
  for (const spy of [written, removed]) expect(spy.mock.calls.filter(([key]) => key === WORKSPACE_DOCK_HEIGHT_KEY)).toEqual([]);
});

it("opens at a third of the column when no height is stored, and stores none", async () => {
  await start();
  await act(async () => api.selectDetails());
  expect(dock().style.height).toBe("272px");
  expect(localStorage.getItem(WORKSPACE_DOCK_HEIGHT_KEY)).toBeNull();
});

it("leaves nothing behind when the last tool closes, so the terminal has the whole column", async () => {
  await start();
  const terminal = host.querySelector("[data-terminal]")!;
  await act(async () => api.selectDetails());
  expect(host.querySelectorAll("[data-dock-visible], [data-dock-column]")).toHaveLength(2);
  await clickText("Close details");
  expect(dock()).toBeNull();
  expect(host.querySelectorAll("[data-dock-visible], [data-dock-column]")).toHaveLength(0);
  expect(host.querySelector("[data-terminal]")).toBe(terminal);
  expect(life.terminalUnmount).not.toHaveBeenCalled();
});

it("offers a full tab in cramped space without replacing or remounting the terminal", async () => {
  height = 220; await start(); await open();
  expect(dock().dataset.cramped).toBe("true"); expect(dock().dataset.expanded).toBe("false");
  expect(editor().dataset.visible).toBe("false"); expect(api.fullFiles).toHaveLength(0);
  expect(button("Open note in full tab")).not.toBeNull();
  await act(async () => button("Open note in full tab").click());
  expect(editor().dataset.visible).toBe("true"); expect(api.fullFiles).toHaveLength(1);
  expect(life.terminalUnmount).not.toHaveBeenCalled();
});

it("does not close an unsaved panel note and closes only metadata after saving", async () => {
  await start(); await open(); await open("/notes/B.md", "B.md");
  await act(async () => { markSaved("/notes/A.md", 1); markModified("/notes/A.md", 2); });
  await act(async () => button("Close A.md in Notes panel").click());
  expect(api.notes.files).toHaveLength(2); expect(life.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "This note has unsaved changes" }));
  await act(async () => markSaved("/notes/A.md", 2));
  await act(async () => button("Close A.md in Notes panel").click());
  expect(api.notes.files.map((file) => file.path)).toEqual(["/notes/B.md"]);
});

it("delivers the empty file list to the existing editor after the last panel note closes", async () => {
  await start(); await open();
  const original = editor();
  await act(async () => api.notes.deletePath("/notes/A.md"));
  expect(editor()).toBe(original); expect(editor().dataset.files).toBe("");
  expect(editor().dataset.visible).toBe("false"); expect(dock()).toBeNull();
  expect(life.editorUnmount).not.toHaveBeenCalled();
  await open(); expect(editor()).toBe(original); expect(life.editorMount).toHaveBeenCalledOnce();
});

it("does not open a panel in the background when full tab is the preferred opening mode", async () => {
  localStorage.setItem("husk.notes.openingMode", "tab");
  await start(); await open();
  expect(api.fullFiles).toHaveLength(1); expect(dock()).toBeNull();
  await act(async () => api.returnToTerm());
  expect(dock()).toBeNull(); expect(editor().dataset.visible).toBe("false");
  await act(async () => api.open("/notes/A.md", "A.md", undefined, "panel"));
  expect(dock().dataset.expanded).toBe("true");
  expect(api.notes.preferredMode).toBe("tab");
});

it("never leaves keyboard focus inside a hidden workspace layer", async () => {
  const { focusActiveTerminal } = await import("../ai/terminalContext");
  await start();
  await act(async () => api.openFile("/repo/index.ts", "index.ts"));
  // The terminal layer is now hidden; focus restored into it is moved away.
  const hiddenTerminalButton = [...host.querySelectorAll("button")].find((item) => item.textContent === "Open logs")!;
  await act(async () => hiddenTerminalButton.focus());
  expect(document.activeElement).not.toBe(hiddenTerminalButton);
  // Back on the terminal, focus landing in the hidden file layer goes to the terminal.
  await act(async () => api.returnToTerm());
  vi.mocked(focusActiveTerminal).mockClear();
  const fileLayer = host.querySelector<HTMLElement>('[data-workspace-layer][aria-hidden="true"]:not(:has([data-terminal]))')!;
  const stray = document.createElement("button");
  fileLayer.append(stray);
  await act(async () => stray.focus());
  expect(focusActiveTerminal).toHaveBeenCalledTimes(1);
});

it("keeps one Ask Glyph instance when the dock changes side, so its state survives", async () => {
  await act(async () => root.render(<Harness dock="right" />));
  const composers = () => host.querySelectorAll("[data-ai]");
  expect(composers()).toHaveLength(1);
  const before = composers()[0];
  await act(async () => root.render(<Harness dock="left" />));
  expect(composers()).toHaveLength(1);
  expect(composers()[0]).toBe(before);
});

it("parks the dock in Focus Mode without remounting it, and asking for it ends Focus", async () => {
  await start(); await open();
  const terminal = host.querySelector("[data-terminal]")!;
  const terminalColumn = terminal.parentElement!.parentElement!;
  const originalDock = dock();
  const originalEditor = editor();
  await clickText("Edit draft");
  expect(editor().dataset.visible).toBe("true");
  await act(async () => root.render(<Harness focus />));
  // Entering Focus asks for nothing, and moves nothing but the dock.
  expect(life.exitFocus).not.toHaveBeenCalled();
  expect(terminalColumn.contains(dock())).toBe(false);
  expect(dock()).toBe(originalDock);
  expect(dock().closest("[hidden][inert]")).not.toBeNull();
  expect(editor()).toBe(originalEditor);
  expect(editor().dataset.visible).toBe("false");
  expect(host.querySelector("[data-terminal]")).toBe(terminal);
  await clickText("Open logs");
  expect(life.exitFocus).toHaveBeenCalledOnce();
  // Leaving Focus brings back the same dock, with the draft it had.
  await act(async () => root.render(<Harness />));
  expect(terminalColumn.contains(dock())).toBe(true);
  expect(dock()).toBe(originalDock);
  await clickText("Notes");
  expect(editor().dataset.visible).toBe("true");
  expect(editor().textContent).toContain("edited /notes/A.md");
  expect(life.editorMount).toHaveBeenCalledOnce(); expect(life.editorUnmount).not.toHaveBeenCalled();
  expect(life.terminalMount).toHaveBeenCalledOnce(); expect(life.terminalUnmount).not.toHaveBeenCalled();
});

it("ends Focus when a note or details are asked for, and only in Focus", async () => {
  await act(async () => root.render(<Harness focus />));
  expect(life.exitFocus).not.toHaveBeenCalled();
  await open();
  expect(life.exitFocus).toHaveBeenCalledTimes(1);
  await act(async () => api.selectDetails());
  expect(life.exitFocus).toHaveBeenCalledTimes(2);
  await act(async () => root.render(<Harness />));
  await open("/notes/B.md", "B.md");
  await clickText("Open logs");
  expect(life.exitFocus).toHaveBeenCalledTimes(2);
});

it("lets only the suggestion strips step aside in Focus; failure and safety warnings stay", async () => {
  await start();
  const optional = host.querySelector(".precision-focus-optional")!;
  expect([...optional.querySelectorAll("[data-strip]")].map((strip) => strip.getAttribute("data-strip"))).toEqual(["port", "git"]);
  for (const kept of ["failure", "environment", "sensitive"]) {
    const strip = host.querySelector(`[data-strip="${kept}"]`)!;
    expect(strip).not.toBeNull();
    expect(optional.contains(strip)).toBe(false);
  }
});

const preview = (id: string, presentation: Preview["presentation"] = "tab"): Preview => ({
  id, source: { kind: "web", url: "http://localhost:5173/" }, sourceVersion: 0, title: id, quick: false, presentation, viewport: FILL,
});

it("opens previews in a tab and beside the workspace, and closes them, without remounting the terminal or the editor", async () => {
  await start();
  await act(async () => api.openFile("/repo/index.ts", "index.ts"));
  await act(async () => root.render(<Harness previews={[preview("a1"), preview("b1", "side")]} previewId="a1" />));
  await act(async () => { await import("../browser/PreviewWorkspace"); });
  await vi.waitFor(() => expect(host.querySelector('[data-preview="b1"]')).not.toBeNull());
  const surface = (id: string) => host.querySelector<HTMLElement>(`[data-preview="${id}"]`)!;
  // Beside the file being edited; the other preview waits parked.
  expect(surface("b1").dataset.placement).toBe("side");
  expect(surface("b1").closest(".preview-side")).not.toBeNull();
  expect(surface("a1").dataset.placement).toBe("parked");
  await act(async () => api.setKind("web"));
  expect(surface("a1").dataset.placement).toBe("tab");
  const layer = surface("a1").closest("[data-workspace-layer]")!;
  expect(layer.getAttribute("aria-hidden")).toBe("false");
  await act(async () => api.setKind("term"));
  expect(layer.getAttribute("aria-hidden")).toBe("true");
  expect(surface("a1").dataset.placement).toBe("parked");
  await act(async () => root.render(<Harness previews={[]} />));
  expect(host.querySelector("[data-preview]")).toBeNull();
  expect(host.querySelector(".preview-side")).toBeNull();
  expect(life.previewMount).toHaveBeenCalledTimes(2);
  expect(life.terminalMount).toHaveBeenCalledOnce();
  expect(life.terminalUnmount).not.toHaveBeenCalled();
  expect(life.editorMount).toHaveBeenCalledOnce();
  expect(life.editorUnmount).not.toHaveBeenCalled();
});
