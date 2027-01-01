// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Prefs } from "../preferences";

// The stage's xterm is covered by StudioTerminal.test; here we record exactly
// what the preview asks it to draw.
const stage = vi.hoisted(() => ({ prefs: null as Prefs | null, padding: "", renders: 0 }));
vi.mock("./StudioTerminal", () => ({
  StudioTerminal: ({ prefs, padding }: { prefs: Prefs; padding: string }) => {
    stage.prefs = prefs; stage.padding = padding; stage.renders += 1;
    return <div data-studio-terminal />;
  },
}));

import { TerminalPreview } from "./TerminalPreview";
import { getPrefs } from "../preferences";

const defaults = getPrefs();
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.assign(stage, { prefs: null, padding: "", renders: 0 });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = async (prefs: Prefs) => { await act(async () => root.render(<TerminalPreview prefs={prefs} />)); };
const fact = (label: string) => [...host.querySelectorAll(".settings-fact")]
  .find((node) => node.querySelector("dt")?.textContent === label)?.querySelector(".settings-fact-value")?.textContent;

it("draws the saved terminal preferences on the Studio's stage at once", async () => {
  await render(defaults);
  expect(stage.prefs).toBe(defaults);
  expect(stage.padding).toBe("14px 24px 10px");
  const next = { ...defaults, terminalFontSize: 17, terminalLineHeight: 1.4, terminalPaddingMode: "custom" as const, terminalPadding: 30 };
  await render(next);
  expect(stage.prefs).toBe(next);
  expect(stage.padding).toBe("14px 30px 10px");
  expect(host.querySelector(".settings-panel-detail")?.textContent).toContain("17px · line height 1.4");
});

it("summarises cursor, weight and scrollback from the same preferences", async () => {
  await render({ ...defaults, terminalCursorStyle: "bar", cursorBlink: false, terminalBoldFont: true, terminalScrollback: 5000 });
  expect(fact("Cursor")).toBe("Bar, steady");
  expect(fact("Weight")).toBe("Bold");
  expect(fact("Scrollback")).toBe(`${(5000).toLocaleString()} lines in memory`);
});

it("says plainly that the sample runs nothing, and offers no search target or input", async () => {
  await render(defaults);
  expect(host.textContent).toContain("It has no shell and runs nothing.");
  expect(host.querySelector(".settings-stage-bar")?.getAttribute("aria-hidden")).toBe("true");
  expect(host.querySelector("[data-setting-key], input, textarea, button")).toBeNull();
});
