// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { HugeiconsIcon } from "@hugeicons/react";
import { NotebookIcon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { PanelHeader } from "./PanelHeader";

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
