// @vitest-environment happy-dom
import { act, type PointerEvent } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { HugeiconsIcon } from "@hugeicons/react";
import { NotebookIcon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { PanelHeader, titleWhenTruncated } from "./PanelHeader";

it("keeps native labeled header actions with readable glyphs", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  const root = createRoot(host);
  const clicked = vi.fn();
  try {
    await act(async () => root.render(<PanelHeader icon={NotebookIcon} title="Notes" actions={
      <button type="button" className="panel-header-action" aria-label="New note" onClick={clicked}>
        <HugeiconsIcon icon={PlusSignIcon} size={16} />
      </button>
    } />));
    expect(host.querySelector(".panel-header-title")?.textContent).toBe("Notes");
    const action = host.querySelector<HTMLButtonElement>("button")!;
    expect(action.getAttribute("aria-label")).toBe("New note");
    expect(action.querySelector("svg")?.getAttribute("width")).toBe("16");
    await act(async () => action.click());
    expect(clicked).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
  }
});

it("keeps the icon and title together as the panel's identity, its context after it and the controls last", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PanelHeader icon={NotebookIcon} title="Notes" hue="notes" context="3 saved"
      status={<span className="test-status">Live</span>}
      actions={<button type="button" className="panel-header-action" aria-label="New note"><HugeiconsIcon icon={PlusSignIcon} size={16} /></button>} />));
    const header = host.querySelector<HTMLElement>(".panel-header")!;
    const classes = (element: Element) => [...element.children].map((child) => child.classList[0]);
    expect(classes(header)).toEqual(["panel-header-identity", "panel-header-context", "panel-header-actions"]);
    const identity = header.querySelector<HTMLElement>(".panel-header-identity")!;
    expect(classes(identity)).toEqual(["panel-header-icon", "panel-header-title"]);
    // A label, not a control: no role, no tab stop, and the title's text unchanged.
    expect(identity.tagName).toBe("SPAN");
    expect(identity.hasAttribute("role") || identity.hasAttribute("tabindex")).toBe(false);
    expect(identity.querySelector("[data-identity-text]")?.textContent).toBe("Notes");
    // A status chip stays where it was, ahead of the controls.
    expect(classes(header.querySelector(".panel-header-actions")!)).toEqual(["test-status", "panel-header-action"]);
  } finally {
    await act(async () => root.unmount());
  }
  // The context yields its width first, before the title truncates.
  expect(readFileSync(resolve("src/shell/PanelHeader.css"), "utf8")).toMatch(/\.panel-header-context \{[^}]*flex-shrink: 100;/);
});

it("gives the identity its full title as a tooltip only while the title is cut short or left out", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PanelHeader icon={NotebookIcon} title="Working Set" />));
    const identity = host.querySelector<HTMLElement>(".panel-header-identity")!;
    const text = identity.querySelector<HTMLElement>("[data-identity-text]")!;
    const widths = (scroll: number, client: number) => {
      Object.defineProperty(text, "scrollWidth", { configurable: true, value: scroll });
      Object.defineProperty(text, "clientWidth", { configurable: true, value: client });
    };
    const arrive = () => titleWhenTruncated({ currentTarget: identity } as unknown as PointerEvent<HTMLElement>);
    widths(80, 80);
    arrive();
    expect(identity.hasAttribute("title")).toBe(false);
    widths(120, 64);
    arrive();
    expect(identity.getAttribute("title")).toBe("Working Set");
    widths(80, 80);
    arrive();
    expect(identity.hasAttribute("title")).toBe(false);
    // A panel too narrow for it leaves the title out (a container query).
    text.style.display = "none";
    arrive();
    expect(identity.getAttribute("title")).toBe("Working Set");
    // Set as the pointer arrives, through React's pointer enter.
    text.style.display = "";
    widths(120, 64);
    identity.removeAttribute("title");
    await act(async () => identity.dispatchEvent(new Event("pointerover", { bubbles: true })));
    expect(identity.getAttribute("title")).toBe("Working Set");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("sets the title on the scale and the icon plate neutral, with the panel's hue on its glyph only", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<><PanelHeader icon={NotebookIcon} title="Notes" hue="notes" context="3 saved" /><PanelHeader icon={PlusSignIcon} title="Tools" /></>));
    const [notes, tools] = [...host.querySelectorAll<HTMLElement>(".panel-header-icon")];
    expect(notes!.dataset.hue).toBe("notes");
    expect(tools!.dataset.hue).toBeUndefined();
    expect(host.querySelector(".panel-header-context")?.textContent).toBe("3 saved");
  } finally {
    await act(async () => root.unmount());
  }
  const view = readFileSync(resolve("src/shell/PanelHeader.tsx"), "utf8");
  const css = readFileSync(resolve("src/shell/PanelHeader.css"), "utf8");
  // No off-scale sizes, and no accent plate behind the icon.
  expect(view).not.toMatch(/11\.5px|font-semibold|bg-primary|text-primary/);
  expect(css).toMatch(/\.panel-header-title \{\s*font-size: var\(--glyph-type-small, 12px\);\s*font-weight: var\(--glyph-weight-strong, 600\);/);
  expect(css).toMatch(/\.panel-header-context \{\s*color: var\(--glyph-secondary, var\(--muted-foreground\)\);\s*font-size: var\(--glyph-type-meta, 11px\);/);
  expect(css).toMatch(/\.panel-header-icon \{[^}]*background: var\(--glyph-chip-quiet, [^;]+;[^}]*color: var\(--glyph-icon-neutral, var\(--muted-foreground\)\);/);
  for (const hue of ["glyph", "files", "scm", "connect", "flow", "notes"]) {
    expect(css).toContain(`.panel-header-icon[data-hue="${hue}"] { color: var(--glyph-hue-${hue}); }`);
  }
  // Each panel's header takes its rail destination's hue.
  const header = (path: string) => readFileSync(resolve(path), "utf8");
  expect(header("src/remotes/RemotesView.tsx")).toContain('icon={DatabaseIcon} hue="connect"');
  expect(header("src/docker/DockerView.tsx")).toContain('icon={ContainerIcon} hue="connect"');
  expect(header("src/kubernetes/KubernetesView.tsx")).toContain('icon={Database01Icon} hue="connect"');
  expect(header("src/tailscale/TailscaleView.tsx")).toContain('icon={CloudIcon} hue="connect"');
  expect(header("src/ports/PortsView.tsx")).toContain('icon={ComputerTerminal02Icon} hue="connect"');
  expect(header("src/git/SourceControlPanel.tsx")).toContain('icon={FolderGitTwoIcon} hue="scm"');
  expect(header("src/notes/NotesView.tsx")).toContain('icon={NotebookIcon}\n          hue="notes"');
  expect(header("src/workflows/RunbooksDialog.tsx")).toContain('icon={WorkflowCircle01Icon} hue="flow"');
  expect(header("src/explorer/FileExplorer.tsx")).toContain('hue={remoteHost ? "connect" : "files"}');
  expect(header("src/components/Modal.tsx")).toContain("<PanelHeader icon={icon} hue={hue} title={title}");
});

it("uses pixel-sized, nonshrinking actions without native padding or oversized text buttons", () => {
  const css = readFileSync(resolve("src/shell/PanelHeader.css"), "utf8");
  const action = css.match(/\.panel-header-action,\s*\.panel-header-actions button:has\(> svg:only-child\)\s*\{([^}]+)\}/)?.[1];
  expect(action).toContain("box-sizing: border-box");
  expect(action).toContain("flex: 0 0 28px");
  expect(action).toContain("width: 28px");
  expect(action).toContain("height: 28px");
  expect(action).toContain("padding: 0");
  expect(css).toContain("flex: 0 0 16px");
  // Keyboard focus is the one shared ring (glyph.css), not a thinner copy that
  // would win over it in every sidebar header.
  expect(css).not.toMatch(/:focus-visible[^{]*\{[^}]*outline/);
  expect(readFileSync(resolve("src/styles/glyph.css"), "utf8")).toContain("[data-glyph] :is(button, input, textarea, select, a):focus-visible");
  expect(css).not.toContain("!important");
});
