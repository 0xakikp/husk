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
