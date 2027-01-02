// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement, useEffect, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Prefs } from "../settings/preferences";
import type { SidebarViewId } from "../sidebar/SidebarRail";

const lifecycle = vi.hoisted(() => ({ mounted: vi.fn(), unmounted: vi.fn() }));

function Probe({ name, active }: { name: string; active?: boolean }) {
  const [draft, setDraft] = useState("");
  useEffect(() => {
    lifecycle.mounted(name);
    return () => lifecycle.unmounted(name);
  }, [name]);
  return createElement("section", { "data-view": name, "data-active": String(active) },
    createElement("input", { value: draft, "aria-label": `${name} state`, onChange: (event) => setDraft(event.currentTarget.value) }),
    createElement("button", { onClick: () => setDraft("retained selection") }, "Set selection"));
}

vi.mock("../explorer/FileExplorer", () => ({ FileExplorer: ({ active, onOpenFileAtLine, ...rest }: { active: boolean; onOpenFileAtLine?: (path: string, name: string, line: number) => void }) => createElement("div", null,
  createElement(Probe, { name: "explorer", active }),
  // A header collapse action would duplicate the title bar toggle, ⌘B and the rail.
  "onCollapse" in rest ? createElement("button", { "aria-label": "Collapse Files sidebar" }, "Collapse") : null,
  createElement("button", { "aria-label": "Open Files search result", onClick: () => onOpenFileAtLine?.("/project/nested/check.ts", "check.ts", 23) }, "Open result")) }));
vi.mock("../sidebar/SidebarRail", () => ({ SidebarRail: ({ panelOpen, onSelectView, labels, onToggleLabels, onOpenCommandCenter }: { panelOpen: boolean; onSelectView: (view: SidebarViewId) => void; labels?: boolean; onToggleLabels?: () => void; onOpenCommandCenter?: () => void }) => createElement("nav", { "aria-label": "Sidebar sections", "data-labels": labels ? "" : undefined },
  createElement("button", { "aria-label": "Files", "aria-pressed": panelOpen, "data-rail-button": true, className: "sidebar-rail-button", onClick: () => onSelectView("explorer") }, "Files"),
  onToggleLabels ? createElement("button", { "aria-label": labels ? "Hide navigation labels" : "Show navigation labels", onClick: onToggleLabels }) : null,
  onOpenCommandCenter ? createElement("button", { "aria-label": "Command Center…", onClick: onOpenCommandCenter }) : null) }));
vi.mock("../tools-hub/stageLocalToolCommand", () => ({ stageLocalToolCommandWithNotice: vi.fn() }));
const sourceControl = vi.hoisted(() => ({ props: null as null | { onOpenPullRequests?: (request?: { number?: number; root?: string | null }) => void } }));
vi.mock("../git/SourceControlPanel", () => ({ SourceControlPanel: (props: typeof sourceControl.props) => { sourceControl.props = props; return createElement(Probe, { name: "source-control" }); } }));
vi.mock("../remotes/RemotesView", () => ({ RemotesView: () => createElement(Probe, { name: "remotes" }) }));
vi.mock("../workflows/RunbooksDialog", () => ({ RunbooksDialog: ({ active, onOpenScript }: { active: boolean; onOpenScript?: (path: string, name: string) => void }) => createElement("div", null,
  createElement(Probe, { name: "workflows", active }),
  createElement("button", { "aria-label": "Open linked local script", onClick: () => onOpenScript?.("/project/check.sh", "check.sh") }, "Open script")) }));
vi.mock("../tools-hub/ToolsHubView", () => ({ ToolsHubView: ({ active }: { active: boolean }) => createElement(Probe, { name: "tools-hub", active }) }));
vi.mock("../kubernetes/KubernetesView", () => ({ KubernetesView: () => createElement(Probe, { name: "kubernetes" }) }));
vi.mock("../docker/DockerView", () => ({ DockerView: ({ active }: { active: boolean }) => createElement(Probe, { name: "docker", active }) }));
vi.mock("../tailscale/TailscaleView", () => ({ TailscaleView: () => createElement(Probe, { name: "tailscale" }) }));
vi.mock("../notes/NotesView", () => ({ NotesView: ({ onOpenNote, onOpenFile }: { onOpenNote?: (path: string, name: string, line?: number) => void; onOpenFile?: (path: string, name: string) => void }) => createElement("div", null,
  createElement(Probe, { name: "vault" }), createElement("button", { "aria-label": "Open local note", onClick: () => onOpenNote ? onOpenNote("/notes/Test.md", "Test.md", 7) : onOpenFile?.("/notes/Test.md", "Test.md") }, "Open note")) }));
vi.mock("../timeline/TimelineView", () => ({ TimelineView: () => createElement(Probe, { name: "timeline" }) }));

import { SidebarHost } from "./SidebarHost";
import { getRailLabels } from "../sidebar/railLabels";

let root: Root;
let host: HTMLDivElement;
let props: ComponentProps<typeof SidebarHost>;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  lifecycle.mounted.mockClear(); lifecycle.unmounted.mockClear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  props = {
    explorerOpen: true, explorerWidth: 260, sidebarView: "kubernetes",
    prefs: { panelGaps: 0 } as Prefs, bgDataUrl: null, activeFile: null, remoteHost: null,
    openFile: vi.fn(), openGitGraph: vi.fn(), openIssues: vi.fn(), openPullRequests: vi.fn(), openSftp: vi.fn(), openTotp: vi.fn(), openBrowser: vi.fn(),
    setSelectedK8sResource: vi.fn(), setSelectedDockerResource: vi.fn(), persistSidebarView: vi.fn(), cycleSidebarView: vi.fn(),
    setExplorerWidth: vi.fn(), persistSidebarWidth: vi.fn(), sidebarMinWidth: 200, sidebarMaxWidth: 600,
    typeInActiveTerminal: vi.fn(),
  };
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

async function render(changes: Partial<typeof props> = {}) {
  props = { ...props, ...changes };
  await act(async () => { root.render(createElement(SidebarHost, props)); });
}
const view = (name: SidebarViewId) => host.querySelector<HTMLElement>(`[data-view="${name}"]`);
const panel = () => host.querySelector<HTMLElement>("#husk-sidebar-panel")!;

it("hands Source Control's pull request requests to the app whole, with the number and the repository", async () => {
  await render({ sidebarView: "source-control" });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(sourceControl.props?.onOpenPullRequests).toBeDefined();
  sourceControl.props!.onOpenPullRequests!({ number: 42, root: "/repo" });
  expect(props.openPullRequests).toHaveBeenCalledWith({ number: 42, root: "/repo" });
  // The app passes its opener itself: a wrapper that drops the request opened
  // the workspace without the pull request (found natively, PHASE10B §13).
  const app = readFileSync(resolve("src/App.tsx"), "utf8");
  expect(app).toContain("openPullRequests={openPullRequests}");
});
it("does not mount the remembered view or other tools while initially collapsed", async () => {
  await render({ explorerOpen: false });
  expect(lifecycle.mounted).not.toHaveBeenCalled();
  expect(panel().style.display).toBe("none");
  expect(host.querySelector('[aria-label="Resize sidebar"]')).toBeNull();
  await render({ sidebarView: "docker" });
  expect(lifecycle.mounted).not.toHaveBeenCalled();
  await render({ explorerOpen: true });
  expect(lifecycle.mounted).toHaveBeenCalledExactlyOnceWith("docker");
  expect(view("kubernetes")).toBeNull();
  expect(panel().style.display).toBe("");
});

it("keeps the activity rail outside the collapsible panel and able to reopen it", async () => {
  await render({ explorerOpen: false });
  const rail = host.querySelector<HTMLElement>('[aria-label="Sidebar sections"]')!;
  const files = rail.querySelector<HTMLButtonElement>('[aria-label="Files"]')!;
  expect(panel().contains(rail)).toBe(false);
  expect(rail.closest('[style*="display: none"]')).toBeNull();
  expect(files.getAttribute("aria-pressed")).toBe("false");
  await act(async () => files.click());
  expect(props.cycleSidebarView).toHaveBeenCalledExactlyOnceWith("explorer");
  expect(lifecycle.mounted).not.toHaveBeenCalled();
});

it("uses flush opaque surfaces regardless of legacy gaps, glass, glow or shadow preferences", async () => {
  await render({ prefs: { panelGaps: 16, frostedGlass: true, neonBorderGlow: true, panelShadows: true } as Prefs, bgDataUrl: "data:image/png;base64,example" });
  expect(panel().className).toBe("precision-sidebar-panel");
  expect(panel().style.margin).toBe("");
  expect(host.querySelector('[aria-label="Resize sidebar"]')?.className).toContain("precision-sidebar-resize");
});

it("docks the open panel the shell gap from the rail card, as it does while hidden or overlaid", async () => {
  await render({});
  const region = () => host.querySelector(".precision-sidebar-region")!;
  expect(region().classList.contains("is-docked")).toBe(true);
  await render({ explorerOpen: false });
  expect(region().classList.contains("is-docked")).toBe(false);
  await render({ explorerOpen: true, compact: true });
  expect(region().classList.contains("is-docked")).toBe(false);
  expect(region().classList.contains("is-compact")).toBe(true);
});

it("overlays compact panels within workspace width without mounting hidden destinations", async () => {
  Object.defineProperty(host, "clientWidth", { configurable: true, value: 280 });
  host.style.setProperty("--shell-gap", "4px");
  await render({ compact: true, explorerWidth: 600 });
  // The workspace less the rail card and the gap before it, the shell gap
  // after the card and the window-edge gap.
  expect(panel().style.maxWidth).toBe("212px");
  expect(panel().style.minWidth).toBe("0");
  expect(host.querySelector('[aria-label="Resize sidebar"]')).toBeNull();
  expect(host.querySelector<HTMLElement>('[aria-label="Dismiss sidebar"]')?.style.width).toBe("224px");
  expect(host.querySelector(".precision-sidebar-region")?.classList.contains("is-overlay-open")).toBe(true);
  expect(lifecycle.mounted).toHaveBeenCalledExactlyOnceWith("kubernetes");
  await render({ explorerOpen: false });
  expect(host.querySelector('[aria-label="Dismiss sidebar"]')).toBeNull();
  expect(panel().style.display).toBe("none");
  expect(lifecycle.unmounted).not.toHaveBeenCalled();
});

it("dismisses compact navigation from the close control or backdrop without passing the click through", async () => {
  const onCloseSidebar = vi.fn(); const parentClick = vi.fn();
  document.addEventListener("click", parentClick);
  await render({ compact: true, onCloseSidebar });
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Close sidebar"]')!.click());
  expect(onCloseSidebar).toHaveBeenCalledOnce();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Files");
  parentClick.mockClear(); onCloseSidebar.mockClear();
  const backdrop = host.querySelector<HTMLButtonElement>('[aria-label="Dismiss sidebar"]')!;
  const pointer = new PointerEvent("pointerdown", { bubbles: true, cancelable: true });
  await act(async () => { backdrop.dispatchEvent(pointer); backdrop.click(); });
  expect(pointer.defaultPrevented).toBe(true);
  expect(onCloseSidebar).toHaveBeenCalledOnce();
  expect(parentClick).not.toHaveBeenCalled();
  expect(props.cycleSidebarView).not.toHaveBeenCalled();
  document.removeEventListener("click", parentClick);
});

it("consumes compact Escape, while leaving nested dialogs and desktop Escape alone", async () => {
  const onCloseSidebar = vi.fn();
  await render({ compact: true, onCloseSidebar });
  const input = view("kubernetes")!.querySelector("input")!;
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  await act(async () => input.dispatchEvent(escape));
  expect(escape.defaultPrevented).toBe(true);
  expect(onCloseSidebar).toHaveBeenCalledOnce();
  onCloseSidebar.mockClear();
  view("kubernetes")!.setAttribute("role", "dialog");
  await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(onCloseSidebar).not.toHaveBeenCalled();
  view("kubernetes")!.removeAttribute("role");
  await render({ compact: false });
  await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(onCloseSidebar).not.toHaveBeenCalled();
});

it("supports compact dismissal through the existing toggle callback when no close callback is supplied", async () => {
  await render({ compact: true });
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Close sidebar"]')!.click());
  expect(props.cycleSidebarView).toHaveBeenCalledExactlyOnceWith("kubernetes");
});

it("gives the Files header no second way to hide the sidebar", async () => {
  // The title bar's sidebar toggle, ⌘B / Ctrl+B and the rail hide and restore it.
  await render({ sidebarView: "explorer", onCloseSidebar: vi.fn() });
  expect(host.querySelector('[data-view="explorer"]')).not.toBeNull();
  expect(host.querySelector('[aria-label="Collapse Files sidebar"]')).toBeNull();
});

it("moves focus out of covered terminal content on compact open and back to visible rail on collapse", async () => {
  const terminalInput = document.createElement("textarea");
  document.body.append(terminalInput);
  try {
    await render();
    terminalInput.focus();
    await render({ compact: true });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close sidebar");
    await render({ explorerOpen: false });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Files");
    await render({ explorerOpen: true });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close sidebar");
  } finally { terminalInput.remove(); }
});

it.each(["dialog", "menu"])("does not steal focus from a focused %s when compact navigation opens", async (role) => {
  const overlay = document.createElement("div");
  overlay.setAttribute("role", role);
  const input = document.createElement("input");
  overlay.append(input); document.body.append(overlay); input.focus();
  try {
    await render({ compact: true });
    expect(document.activeElement).toBe(input);
  } finally { overlay.remove(); }
});

it("cleans up an in-progress resize when the panel collapses", async () => {
  await render();
  const resize = host.querySelector('[role="separator"]')!;
  await act(async () => {
    resize.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 260, button: 0 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 300 }));
  });
  expect(props.setExplorerWidth).toHaveBeenCalledExactlyOnceWith(300);
  await render({ explorerOpen: false });
  await act(async () => {
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: 340 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: 340 }));
  });
  expect(props.setExplorerWidth).toHaveBeenCalledOnce();
  expect(props.persistSidebarWidth).not.toHaveBeenCalled();
});

it("preserves view identity, selection state and scroll across Files visits and complete sidebar collapse", async () => {
  await render();
  const kubernetes = view("kubernetes")!;
  await act(async () => kubernetes.querySelector("button")!.click());
  kubernetes.scrollTop = 120;
  await render({ sidebarView: "explorer" });
  expect(kubernetes.parentElement!.style.display).toBe("none");
  await render({ explorerOpen: false });
  expect(panel().style.display).toBe("none");
  expect(lifecycle.unmounted).not.toHaveBeenCalled();
  await render({ explorerOpen: true, sidebarView: "kubernetes" });
  expect(view("kubernetes")).toBe(kubernetes);
  expect(kubernetes.querySelector("input")!.value).toBe("retained selection");
  expect(kubernetes.scrollTop).toBe(120);
  expect(kubernetes.parentElement!.style.display).toBe("");
  expect(lifecycle.mounted.mock.calls.map(([name]) => name)).toEqual(["kubernetes", "explorer"]);
});

it("does not mount a newly selected view until a collapsed sidebar is reopened", async () => {
  await render();
  await render({ explorerOpen: false, sidebarView: "docker" });
  expect(view("docker")).toBeNull();
  expect(lifecycle.unmounted).not.toHaveBeenCalled();
  await render({ explorerOpen: true });
  expect(view("docker")).not.toBeNull();
  expect(view("kubernetes")).not.toBeNull();
});

it.each(["docker", "tools-hub", "workflows"] as const)("suspends active-only work in %s while collapsed or another view is selected", async (sidebarView) => {
  await render({ sidebarView });
  const activeView = view(sidebarView)!;
  expect(activeView.dataset.active).toBe("true");
  await render({ explorerOpen: false });
  expect(activeView.dataset.active).toBe("false");
  await render({ explorerOpen: true });
  expect(activeView.dataset.active).toBe("true");
  await render({ sidebarView: "explorer" });
  expect(activeView.dataset.active).toBe("false");
  expect(lifecycle.unmounted).not.toHaveBeenCalled();
});

it("removes the resize handle while collapsed and restores its keyboard behavior on reopening", async () => {
  await render();
  await render({ explorerOpen: false });
  expect(host.querySelector('[role="separator"]')).toBeNull();
  await render({ explorerOpen: true });
  const resize = host.querySelector('[role="separator"]')!;
  await act(async () => { resize.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
  expect(props.setExplorerWidth).toHaveBeenCalledExactlyOnceWith(284);
  expect(props.persistSidebarWidth).toHaveBeenCalledExactlyOnceWith(284);
});

it("opens linked scripts through the explicit local-file path even while SSH files are selected", async () => {
  const openLocalFile = vi.fn();
  await render({ sidebarView: "workflows", remoteHost: "prod", openLocalFile });
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Open linked local script"]')!.click());
  expect(openLocalFile).toHaveBeenCalledExactlyOnceWith("/project/check.sh", "check.sh");
  expect(props.openFile).not.toHaveBeenCalled();
});

it("routes notes and search locations to their dock, independent of the selected SSH host", async () => {
  const openNote = vi.fn(); const openLocalFile = vi.fn();
  await render({ sidebarView: "vault", remoteHost: "prod", openNote, openLocalFile });
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Open local note"]')!.click());
  expect(openNote).toHaveBeenCalledExactlyOnceWith("/notes/Test.md", "Test.md", 7);
  expect(openLocalFile).not.toHaveBeenCalled(); expect(props.openFile).not.toHaveBeenCalled();
});

it("uses a local file fallback when a dedicated Notes dock is not supplied", async () => {
  const openLocalFile = vi.fn();
  await render({ sidebarView: "vault", remoteHost: "prod", openLocalFile });
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Open local note"]')!.click());
  expect(openLocalFile).toHaveBeenCalledExactlyOnceWith("/notes/Test.md", "Test.md");
  expect(props.openFile).not.toHaveBeenCalled();
});

it("opens Files content matches locally and sends the matched line to the editor", async () => {
  const openLocalFile = vi.fn(); const revealed = vi.fn();
  window.addEventListener("husk:reveal-line", revealed);
  try {
    await render({ sidebarView: "explorer", openLocalFile });
    expect(view("explorer")?.dataset.active).toBe("true");
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Open Files search result"]')!.click());
    expect(openLocalFile).toHaveBeenCalledExactlyOnceWith("/project/nested/check.ts", "check.ts");
    expect(props.openFile).not.toHaveBeenCalled();
    expect((revealed.mock.calls[0][0] as CustomEvent).detail).toEqual({ path: "/project/nested/check.ts", line: 23 });
    await render({ explorerOpen: false });
    expect(view("explorer")?.dataset.active).toBe("false");
    await render({ explorerOpen: true, sidebarView: "docker" });
    expect(view("explorer")?.dataset.active).toBe("false");
  } finally { window.removeEventListener("husk:reveal-line", revealed); }
});

it("covers the views with Home's context without unmounting or scrolling them, and sends rail choices through Home", async () => {
  await render({ sidebarView: "explorer" });
  const explorer = view("explorer")!;
  await act(async () => explorer.querySelector("button")!.click());
  explorer.scrollTop = 80;
  const onSelectViewFromHome = vi.fn();
  await render({ homeActive: true, homeContext: createElement("p", { "data-home": "" }, "Home context"), onSelectViewFromHome });
  const body = host.querySelector<HTMLElement>(".precision-sidebar-body")!;
  expect(body.style.visibility).toBe("hidden");
  expect(body.hasAttribute("inert")).toBe(true);
  expect(panel().dataset.homeContext).toBe("true");
  expect(host.querySelector(".precision-sidebar-home [data-home]")?.textContent).toBe("Home context");
  const files = host.querySelector<HTMLButtonElement>('[aria-label="Files"]')!;
  expect(files.getAttribute("aria-pressed")).toBe("false");
  await act(async () => files.click());
  expect(onSelectViewFromHome).toHaveBeenCalledWith("explorer");
  expect(props.cycleSidebarView).not.toHaveBeenCalled();

  await render({ homeActive: false, homeContext: null });
  expect(view("explorer")).toBe(explorer);
  expect(explorer.querySelector("input")!.value).toBe("retained selection");
  expect(explorer.scrollTop).toBe(80);
  expect(body.style.visibility).toBe("");
  expect(body.hasAttribute("inert")).toBe(false);
  expect(host.querySelector("[data-home]")).toBeNull();
  expect(lifecycle.unmounted).not.toHaveBeenCalled();
});

it("starts no remembered view underneath Home and pauses a tool's own work while Home covers it", async () => {
  await render({ homeActive: true, homeContext: createElement("p", null, "Home"), sidebarView: "docker" });
  expect(view("docker")).toBeNull();
  await render({ homeActive: false, homeContext: null });
  expect(view("docker")?.dataset.active).toBe("true");
  await render({ homeActive: true, homeContext: createElement("p", null, "Home") });
  expect(view("docker")?.dataset.active).toBe("false");
  await render({ homeActive: false, homeContext: null });
  expect(view("docker")?.dataset.active).toBe("true");
  expect(lifecycle.unmounted).not.toHaveBeenCalled();
});

it("offers the navigation labels docked, where the terminal keeps its minimum, and never in the compact overlay", async () => {
  await render({});
  const nav = () => host.querySelector<HTMLElement>('[aria-label="Sidebar sections"]')!;
  expect(nav().hasAttribute("data-labels")).toBe(false);
  // No well measured yet: no claim of room.
  expect(getRailLabels().room).toBe("narrow");
  const well = document.createElement("div");
  well.className = "precision-content";
  Object.defineProperty(well, "clientWidth", { configurable: true, value: 1200 });
  host.append(well);
  try {
    await render({ compact: true });
    expect(getRailLabels().room).toBe("compact");
    expect(host.querySelector('[aria-label="Show navigation labels"]')).toBeNull();
    await render({ compact: false });
    expect(getRailLabels().room).toBe("fits");
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Show navigation labels"]')!.click());
    expect(nav().hasAttribute("data-labels")).toBe(true);
    expect(localStorage.getItem("husk.sidebar.labels")).toBe("1");
    // The overlay never expands; the choice waits for a wider window.
    await render({ compact: true });
    expect(nav().hasAttribute("data-labels")).toBe(false);
    await render({ compact: false });
    expect(nav().hasAttribute("data-labels")).toBe(true);
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Hide navigation labels"]')!.click());
    expect(nav().hasAttribute("data-labels")).toBe(false);
    expect(localStorage.getItem("husk.sidebar.labels")).toBe("0");
  } finally {
    well.remove();
    localStorage.removeItem("husk.sidebar.labels");
  }
});

it("hands the rail's More menu the Command Center", async () => {
  const onOpenCommandCenter = vi.fn();
  await render({ onOpenCommandCenter });
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Command Center…"]')!.click());
  expect(onOpenCommandCenter).toHaveBeenCalledOnce();
});

it("lets the compact sheet leave the way it came, inert over the well, and hides it when its exit ends", async () => {
  // happy-dom applies no stylesheet: report the sheet's arrival animation as the app's CSS would.
  const computed = window.getComputedStyle.bind(window);
  const style = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const real = computed(element, pseudo);
    if ((element as Element).id !== "husk-sidebar-panel") return real;
    return new Proxy(real, { get: (target, key) => {
      if (key === "animationName") return "glyph-sidebar-sheet-in";
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  });
  const backdrop = () => host.querySelector<HTMLElement>('[aria-label="Dismiss sidebar"]');
  const region = () => host.querySelector(".precision-sidebar-region")!;
  const end = (target: Element, animationName: string) => act(async () => { target.dispatchEvent(new AnimationEvent("animationend", { animationName, bubbles: true })); });
  try {
    await render({ compact: true });
    expect(panel().hasAttribute("data-leaving")).toBe(false);
    await render({ explorerOpen: false });
    // Still drawn while it leaves, out of reach, with its backdrop letting clicks through.
    expect(panel().style.display).toBe("");
    expect(panel().hasAttribute("data-leaving")).toBe(true);
    expect(panel().hasAttribute("inert")).toBe(true);
    expect(backdrop()?.hasAttribute("data-leaving")).toBe(true);
    expect(region().classList.contains("is-overlay-open")).toBe(true);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Files");
    // Only its own exit ends it: not a view's animation, nor the arrival it replaced.
    await end(view("kubernetes")!, "glyph-sidebar-sheet-out");
    await end(panel(), "glyph-sidebar-sheet-in");
    expect(panel().hasAttribute("data-leaving")).toBe(true);
    await end(panel(), "glyph-sidebar-sheet-out");
    expect(panel().style.display).toBe("none");
    expect(panel().hasAttribute("data-leaving")).toBe(false);
    expect(panel().hasAttribute("inert")).toBe(false);
    expect(backdrop()).toBeNull();
    expect(region().classList.contains("is-overlay-open")).toBe(false);
    // Reopened while leaving, it is simply open again.
    await render({ explorerOpen: true });
    await render({ explorerOpen: false });
    expect(panel().hasAttribute("data-leaving")).toBe(true);
    await render({ explorerOpen: true });
    expect(panel().hasAttribute("data-leaving")).toBe(false);
    expect(panel().style.display).toBe("");
    // The docked panel hides at once: the terminal takes the space back in one refit.
    await render({ compact: false });
    await render({ explorerOpen: false });
    expect(panel().style.display).toBe("none");
    expect(panel().hasAttribute("data-leaving")).toBe(false);
    expect(lifecycle.unmounted).not.toHaveBeenCalled();
  } finally { style.mockRestore(); }
});
