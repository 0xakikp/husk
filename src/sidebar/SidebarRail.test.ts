// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SidebarRail, sidebarRailParent, visibleRailSlots, type SidebarViewId } from "./SidebarRail";
import { RAIL_EDGE, RAIL_GAP, RAIL_LABELS_WIDTH, RAIL_WIDTH } from "./railGeometry";
import { CommandCenterContext } from "../shell/menuShortcuts";
let root: Root; let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
it.each(["tools-hub", "docker", "kubernetes", "tailscale"] as const)("keeps Tools selected inside %s", async (view) => {
  await act(async () => root.render(createElement(SidebarRail, { view, onSelectView: vi.fn() })));
  const tools = container.querySelector('[aria-label="Tools"]');
  expect(tools?.getAttribute("aria-pressed")).toBe("true");
  expect(tools?.classList.contains("sidebar-rail-button")).toBe(true);
  expect(tools?.classList.contains("is-active")).toBe(true);
  expect(container.querySelectorAll(".sidebar-rail-button.is-active")).toHaveLength(1);
  expect(container.querySelector('[aria-label="Plugins"]')).toBeNull();
});
it("moves the selected state with the selected destination", async () => {
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "tools-hub", onSelectView: select })));
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select })));
  expect(container.querySelector('[aria-label="Tools"]')?.classList.contains("is-active")).toBe(false);
  expect(container.querySelector('[aria-label="Files"]')?.classList.contains("is-active")).toBe(true);
  expect(container.querySelectorAll(".sidebar-rail-button.is-active")).toHaveLength(1);
});
it("provides keyboard navigation without changing the selected view until activated", async () => {
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select })));
  const first = container.querySelector<HTMLButtonElement>("[data-rail-button]")!; first.focus();
  await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Source control");
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })));
  expect(document.activeElement).toBe(first);
  await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Timeline");
  expect(select).not.toHaveBeenCalled();
  await act(async () => (document.activeElement as HTMLButtonElement).click());
  expect(select).toHaveBeenCalledWith("timeline");
});
it("reserves a full-size More button instead of squeezing the rail", () => {
  // The card's 8px of hairline and padding, seven 40px targets 4px apart
  // and two 9px group rules.
  expect(visibleRailSlots(330)).toBe(7);
  // One pixel short, the sixth destination gives its slot to More.
  expect(visibleRailSlots(329)).toBe(5);
  expect(visibleRailSlots(52)).toBe(0);
  expect(sidebarRailParent("sftp")).toBe("remotes");
  expect(sidebarRailParent("workflows" as SidebarViewId)).toBe("workflows");
});
it("shows the active hidden destination in More and retains access to it", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 44, height: 252 } as DOMRect);
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "timeline", onSelectView: select })));
  const more = container.querySelector<HTMLButtonElement>('[aria-label="More sections (Timeline active)"]')!;
  expect(more).not.toBeNull();
  expect(more.classList.contains("is-active")).toBe(true);
  expect(container.querySelectorAll(".sidebar-rail-button.is-active")).toHaveLength(1);
  // 252px holds the code and infrastructure groups, then More.
  expect(container.querySelectorAll("[data-rail-button]")).toHaveLength(5);
  await act(async () => more.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((node) => node.textContent === "Timeline")!;
  expect(item.getAttribute("aria-checked")).toBe("true");
  await act(async () => item.click());
  expect(select).toHaveBeenCalledWith("timeline");
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select })));
  expect(container.querySelector('[aria-label="More sections"]')?.classList.contains("is-active")).toBe(false);
  expect(container.querySelector('[aria-label="Files"]')?.classList.contains("is-active")).toBe(true);
});

it("keeps every destination available in a tall rail regardless of its narrow width", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 44, height: 600 } as DOMRect);
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn() })));
  expect(container.querySelectorAll("[data-rail-button]")).toHaveLength(7);
  expect(container.querySelector('[aria-label="More sections"]')).toBeNull();
});

it("does not indicate an open destination while the panel is collapsed", async () => {
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", panelOpen: false, onSelectView: select })));
  const files = container.querySelector<HTMLButtonElement>('[aria-label="Files"]')!;
  expect(files.getAttribute("aria-pressed")).toBe("false");
  expect(files.getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector(".is-active")).toBeNull();
  await act(async () => files.click());
  expect(select).toHaveBeenCalledExactlyOnceWith("explorer");
});

it("wraps vertical focus from first to last without opening the overflow menu", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 44, height: 252 } as DOMRect);
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn() })));
  const files = container.querySelector<HTMLButtonElement>('[aria-label="Files"]')!;
  files.focus();
  await act(async () => files.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })));
  expect(document.activeElement?.getAttribute("aria-label")).toBe("More sections");
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  expect(document.activeElement).toBe(files);
  expect(document.querySelector('[role="menu"]')).toBeNull();
});

it("preserves keyboard focus when a resize moves the focused destination into or out of More", async () => {
  let height = 600;
  let resize: (() => void) | null = null;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ width: 44, height } as DOMRect));
  // The rail's observer is the first; tooltips positioned later add their own.
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize ??= callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  await act(async () => root.render(createElement(SidebarRail, { view: "docker", onSelectView: vi.fn() })));
  container.querySelector<HTMLButtonElement>('[aria-label="Tools"]')!.focus();
  height = 200;
  await act(async () => resize!());
  expect(document.activeElement?.getAttribute("aria-label")).toBe("More sections (Tools active)");
  height = 600;
  await act(async () => resize!());
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Tools");
});

it("keeps Settings at the foot of the rail and out of More", async () => {
  expect(visibleRailSlots(373, 1)).toBe(5);
  expect(visibleRailSlots(374, 1)).toBe(7);
  const settings = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn(), onOpenSettings: settings, settingsActive: true })));
  const buttons = [...container.querySelectorAll<HTMLButtonElement>("[data-rail-button]")];
  const last = buttons[buttons.length - 1];
  expect(last.getAttribute("aria-label")).toBe("Settings");
  expect(last.getAttribute("aria-pressed")).toBe("true");
  expect(last.classList.contains("sidebar-rail-settings")).toBe(true);
  await act(async () => last.click());
  expect(settings).toHaveBeenCalledOnce();
});

it("starts the rail with Home, outside More, and opens it only when chosen", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 44, height: 338 } as DOMRect);
  const home = vi.fn();
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select, onOpenHome: home, onOpenSettings: vi.fn() })));
  const buttons = [...container.querySelectorAll<HTMLButtonElement>("[data-rail-button]")];
  expect(buttons[0].getAttribute("aria-label")).toBe("Home");
  expect(buttons[0].getAttribute("aria-pressed")).toBe("false");
  // Home and Settings are both reserved, and a rule sets Home apart: 338px
  // holds the code and infrastructure groups and More.
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Home", "Files", "Source control", "Remotes", "Tools", "More sections", "Settings"]);
  expect(home).not.toHaveBeenCalled();
  await act(async () => buttons[0].click());
  expect(home).toHaveBeenCalledOnce();
  expect(select).not.toHaveBeenCalled();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select, onOpenHome: home, homeActive: true })));
  const active = container.querySelector('[aria-label="Home"]')!;
  expect(active.getAttribute("aria-pressed")).toBe("true");
  expect(active.classList.contains("is-active")).toBe(true);
});

it("sets the three destination groups and Home apart with quiet rules", async () => {
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn(), onOpenHome: vi.fn() })));
  const sequence = [...container.querySelector("nav")!.children].filter((node) => !node.classList.contains("sidebar-rail-indicator"))
    .map((node) => node.classList.contains("sidebar-rail-rule") ? "|" : node.getAttribute("aria-label"));
  expect(sequence).toEqual(["Home", "|", "Files", "Source control", "|", "Remotes", "Tools", "|", "Workflows", "Notes", "Timeline"]);
  expect([...container.querySelectorAll(".sidebar-rail-rule")].every((rule) => rule.getAttribute("aria-hidden") === "true")).toBe(true);
});

it("draws every destination at one icon size, with no activity badge it has no state for", async () => {
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn(), onOpenSettings: vi.fn() })));
  expect(new Set([...container.querySelectorAll("[data-rail-button] svg")].map((icon) => icon.getAttribute("width")))).toEqual(new Set(["20"]));
  // No shared Git state reaches the rail, so it shows no count rather than a guess.
  expect(container.querySelector(".sidebar-rail-badge")).toBeNull();
  expect(container.querySelector('[aria-label="Source control"]')?.hasAttribute("aria-description")).toBe(false);
});

it("names the sidebar shortcut on the current destination only, in its tooltip and to assistive tech", async () => {
  const { IS_MAC } = await import("@/lib/platform");
  await act(async () => root.render(createElement(SidebarRail, { view: "vault", onSelectView: vi.fn() })));
  expect([...container.querySelectorAll("[aria-keyshortcuts]")].map((button) => [button.getAttribute("aria-label"), button.getAttribute("aria-keyshortcuts")]))
    .toEqual([["Notes", IS_MAC ? "Meta+B" : "Control+B"]]);
  const notes = container.querySelector<HTMLButtonElement>('[aria-label="Notes"]')!;
  await act(async () => notes.focus());
  const tip = document.body.querySelector(".sidebar-rail-tip")!;
  expect(tip.querySelector(".sidebar-rail-tip-label")?.textContent).toBe("Notes");
  expect(tip.querySelector("kbd")?.textContent).toBe(IS_MAC ? "⌘B" : "Ctrl+B");
});

it("gives each destination its identity hue and leaves the utilities slate", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 48, height: 252 } as DOMRect);
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn(), onOpenHome: vi.fn(), onOpenSettings: vi.fn() })));
  const hues = [...container.querySelectorAll<HTMLElement>("[data-rail-button]")].map((button) => [button.getAttribute("aria-label"), button.dataset.hue ?? null]);
  // 252px holds Home, the code group, More and Settings.
  expect(hues).toEqual([["Home", "glyph"], ["Files", "files"], ["Source control", "scm"], ["More sections", null], ["Settings", null]]);
  await act(async () => container.querySelector<HTMLElement>('[aria-label="More sections"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const menu = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].map((item) => [item.textContent, item.querySelector<SVGElement>(".sidebar-rail-menu-icon")?.dataset.hue ?? null]);
  expect(menu).toEqual([["Remotes", "connect"], ["Tools", null], ["Workflows", "flow"], ["Notes", "notes"], ["Timeline", null]]);
});

it("draws the rail as one floating card whose footprint the fold and the sidebar share", () => {
  const rail = readFileSync(resolve("src/sidebar/SidebarRail.css"), "utf8");
  const host = readFileSync(resolve("src/shell/SidebarHost.css"), "utf8");
  const geometry = readFileSync(resolve("src/styles/geometry.css"), "utf8");
  const card = rail.match(/\n\.sidebar-rail \{([^}]*)\}/)![1];
  expect(card).toContain(`flex: 0 0 ${RAIL_WIDTH}px;`);
  expect(card).toContain(`width: ${RAIL_WIDTH}px;`);
  // A hairline and 3px of padding: 40px targets, and 12 − 4 = 8px corners.
  expect(card).toMatch(/padding: 3px;[\s\S]*border: var\(--glyph-border-width, 1px\) solid var\(--rail-edge\);[\s\S]*border-radius: var\(--glyph-radius-lg\);/);
  expect(RAIL_WIDTH - 2 * 4).toBe(40);
  expect(card).toContain("margin: 0 var(--glyph-surface-gap);");
  expect(geometry).toContain(`--glyph-surface-gap: ${RAIL_GAP}px;`);
  expect(host).toContain(`--sidebar-rail-edge: calc(var(--glyph-surface-gap) + ${RAIL_WIDTH}px);`);
  expect(RAIL_EDGE).toBe(RAIL_GAP + RAIL_WIDTH);
  // A material step and a hairline carry the card; it casts no shadow.
  expect(rail).not.toMatch(/box-shadow|drop-shadow|backdrop-filter/);
  // One ring: focus comes from glyph.css, never restated here.
  expect(rail).not.toMatch(/outline/);
});

it("marks the open destination by its fill and icon alone, with no accent key", () => {
  const rail = readFileSync(resolve("src/sidebar/SidebarRail.css"), "utf8");
  // The strip beside the selected button is gone; the fill carries the state.
  expect(rail).not.toMatch(/is-active::before/);
  expect(rail).not.toMatch(/content: "";/);
  // The selection a step deeper, from the shared selection token and accent.
  expect(rail).toContain("--rail-selected: color-mix(in srgb, var(--glyph-accent, var(--chrome-accent, var(--primary))) 8%, var(--glyph-selection, var(--glyph-side-row-selected)));");
  // A destination's fill is the one indicator's; Home and Settings keep their
  // own, fading in over the change timing. Nothing else restates the rail's
  // selection (Pitch Black's older rule is gone).
  expect(rail.match(/\n\.sidebar-rail-indicator \{([^}]*)\}/)?.[1]).toContain("background: var(--rail-selected);");
  const active = rail.match(/\n:root \.sidebar-rail \.sidebar-rail-button\.is-active \{([^}]*)\}/)?.[1];
  expect(active).toContain("background-color: var(--rail-selected);");
  expect(active).toContain("transition: background-color var(--glyph-change) var(--glyph-ease)");
  expect(rail).toMatch(/\n:root \.sidebar-rail \.sidebar-rail-button:is\(\[data-rail-slot\], \[data-rail-more\]\)\.is-active \{\s*background-color: transparent;/);
  expect(readFileSync(resolve("src/styles/appearanceThemes.css"), "utf8")).not.toContain(".sidebar-rail-button.is-active");
  // The open icon takes its full hue (rail-hue), so colour never stands alone:
  // the button is pressed (aria-pressed) and forced colours draw an edge.
  expect(rail).toMatch(/\.sidebar-rail-button:is\(:focus-visible, \.is-active, \[data-state="open"\]\) > svg \{\s*color: var\(--rail-hue\);\s*\}/);
  expect(rail).toMatch(/@media \(forced-colors: active\) \{\s*\.sidebar-rail-button\.is-active \{ border: 1px solid Highlight; \}\s*\.sidebar-rail-indicator \{ display: none; \}/);
});

it("magnifies only the icon under the pointer and compresses it while pressed, never the target", () => {
  const rail = readFileSync(resolve("src/sidebar/SidebarRail.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  expect(rail).toMatch(/\.sidebar-rail-button > svg \{[^}]*transition: color var\(--glyph-press\) var\(--glyph-ease\), transform var\(--glyph-press\) var\(--glyph-ease\);/);
  // Hover only where there is a pointer: the hue in full and about 1.12.
  expect(rail).toMatch(/@media \(hover: hover\) \{[^@]*\.sidebar-rail-button:hover > svg \{\s*color: var\(--rail-hue\);\s*transform: scale\(1\.12\);\s*\}/);
  // Pressed, after the hover rule so it wins under the pointer: about 0.94.
  const press = rail.indexOf(".sidebar-rail-button:active > svg { transform: scale(0.94); }");
  expect(press).toBeGreaterThan(rail.indexOf("transform: scale(1.12);"));
  // Focus takes the ring and the hue, with no scale; and no rule moves a box.
  expect(rail.match(/\.sidebar-rail-button:is\(:focus-visible[^{]*\{([^}]*)\}/)?.[1]).not.toContain("transform");
  for (const [, selector, body] of rail.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/:hover|:active/.test(selector)) expect(body, selector).not.toMatch(/\b(?:width|height|margin|padding|font-size|flex)[\w-]*\s*:/);
    if (/transform:/.test(body)) expect(selector.trim(), selector).toMatch(/> svg$|^\.sidebar-rail-indicator/);
  }
  expect(rail).not.toMatch(/will-change|infinite/);
});

it("slides one selection indicator between destinations and fades it with the panel", async () => {
  const tops: Record<string, number> = { Files: 56, "Source control": 100, Notes: 250, "More sections (Timeline active)": 200 };
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) { return tops[this.getAttribute("aria-label") ?? ""] ?? 0; });
  const select = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: select })));
  const indicators = container.querySelectorAll<HTMLElement>(".sidebar-rail-indicator");
  expect(indicators).toHaveLength(1);
  const indicator = indicators[0];
  expect(indicator.getAttribute("aria-hidden")).toBe("true");
  expect(indicator.classList.contains("is-active")).toBe(false);
  expect(indicator.hasAttribute("data-shown")).toBe(true);
  expect(indicator.style.transform).toBe("translateY(56px)");
  // Moving between destinations slides it: only its transform changes.
  await act(async () => root.render(createElement(SidebarRail, { view: "source-control", onSelectView: select })));
  expect(indicator.style.transform).toBe("translateY(100px)");
  expect(indicator.style.transition).toBe("");
  expect(indicator.hasAttribute("data-shown")).toBe(true);
  // A collapsed panel fades it out; reopening on another destination
  // brings it back there.
  await act(async () => root.render(createElement(SidebarRail, { view: "source-control", panelOpen: false, onSelectView: select })));
  expect(indicator.hasAttribute("data-shown")).toBe(false);
  await act(async () => root.render(createElement(SidebarRail, { view: "vault", panelOpen: true, onSelectView: select })));
  expect(indicator.style.transform).toBe("translateY(250px)");
  expect(indicator.style.transition).toBe("");
  expect(indicator.hasAttribute("data-shown")).toBe(true);
  expect(container.querySelector("nav")!.firstElementChild).toBe(indicator);
});

it("moves the indicator to More while it holds the open destination", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 48, height: 252 } as DOMRect);
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) { return this.hasAttribute("data-rail-more") ? 208 : 0; });
  await act(async () => root.render(createElement(SidebarRail, { view: "timeline", onSelectView: vi.fn() })));
  const indicator = container.querySelector<HTMLElement>(".sidebar-rail-indicator")!;
  expect(indicator.style.transform).toBe("translateY(208px)");
  expect(indicator.hasAttribute("data-shown")).toBe(true);
});

it("names each destination beside its icon while navigation labels are shown, with a toggle above Settings", async () => {
  const toggle = vi.fn();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn(), onOpenHome: vi.fn(), onOpenSettings: vi.fn(), onToggleLabels: toggle })));
  const nav = container.querySelector<HTMLElement>("nav")!;
  expect(nav.hasAttribute("data-labels")).toBe(false);
  expect(container.querySelector(".sidebar-rail-label")).toBeNull();
  const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("[data-rail-button]")].map((button) => button.getAttribute("aria-label"));
  expect(buttons().slice(-2)).toEqual(["Show navigation labels", "Settings"]);
  const show = container.querySelector<HTMLButtonElement>('[aria-label="Show navigation labels"]')!;
  expect(show.classList.contains("sidebar-rail-labels-toggle")).toBe(true);
  await act(async () => show.click());
  expect(toggle).toHaveBeenCalledOnce();
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn(), onOpenHome: vi.fn(), onOpenSettings: vi.fn(), labels: true, onToggleLabels: toggle })));
  expect(nav.hasAttribute("data-labels")).toBe(true);
  // The same button, renamed: focus on it survives the change.
  const hide = container.querySelector<HTMLButtonElement>('[aria-label="Hide navigation labels"]')!;
  expect(hide).toBe(show);
  expect([...container.querySelectorAll("[data-rail-button]")].map((button) => button.querySelector(".sidebar-rail-label")?.textContent ?? null))
    .toEqual(["Home", "Files", "Source control", "Remotes", "Tools", "Workflows", "Notes", "Timeline", null, "Settings"]);
  // The label is in the name, and the destination keeps its pressed state.
  expect(container.querySelector('[aria-label="Files"]')?.getAttribute("aria-pressed")).toBe("true");
  // No toggle without the callback (the compact overlay never expands).
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn(), onOpenSettings: vi.fn() })));
  expect(container.querySelector(".sidebar-rail-labels-toggle")).toBeNull();
});

it("keeps tooltips closed while the labels name every destination", async () => {
  await act(async () => root.render(createElement(SidebarRail, { view: "vault", onSelectView: vi.fn(), labels: true, onToggleLabels: vi.fn() })));
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Notes"]')!.focus());
  expect(document.body.querySelector(".sidebar-rail-tip")).toBeNull();
  // Hiding the labels does not pop the held tooltip open; the next request does.
  await act(async () => root.render(createElement(SidebarRail, { view: "vault", onSelectView: vi.fn(), onToggleLabels: vi.fn() })));
  expect(document.body.querySelector(".sidebar-rail-tip")).toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Show navigation labels"]')!.focus());
  expect(document.body.querySelector(".sidebar-rail-tip .sidebar-rail-tip-label")?.textContent).toBe("Show navigation labels");
});

it("reserves the labels toggle's 28px when folding destinations into More", () => {
  expect(visibleRailSlots(358, 0, false, true)).toBe(7);
  expect(visibleRailSlots(357, 0, false, true)).toBe(5);
  expect(visibleRailSlots(358)).toBe(7);
});

it("widens the card by a fixed amount for labels, in row type at medium weight with the hue on the icon only", () => {
  const rail = readFileSync(resolve("src/sidebar/SidebarRail.css"), "utf8");
  const labels = rail.match(/\n\.sidebar-rail\[data-labels\] \{([^}]*)\}/)![1];
  expect(labels).toContain(`flex-basis: ${RAIL_LABELS_WIDTH}px;`);
  expect(labels).toContain(`width: ${RAIL_LABELS_WIDTH}px;`);
  expect(RAIL_LABELS_WIDTH).toBeGreaterThanOrEqual(150);
  expect(RAIL_LABELS_WIDTH).toBeLessThanOrEqual(170);
  const label = rail.match(/\n\.sidebar-rail-label \{([^}]*)\}/)![1];
  expect(label).toContain("font: var(--glyph-weight-medium, 500) var(--glyph-type-row, 13px)/18px var(--font-sans);");
  expect(label).not.toMatch(/color|--rail-hue/);
  // Never a hover effect: no :hover rule reaches the card's width.
  expect(rail).not.toMatch(/:hover[^{]*\{[^}]*(?:width|flex-basis)/);
});

it("offers the Command Center at the foot of the More menu, with its shortcut", async () => {
  const { IS_MAC } = await import("@/lib/platform");
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 48, height: 252 } as DOMRect);
  const open = vi.fn();
  // App provides the opener around the workspace (menuShortcuts.ts), as for every menu.
  await act(async () => root.render(createElement(CommandCenterContext.Provider, { value: open },
    createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn() }))));
  await act(async () => container.querySelector<HTMLElement>('[aria-label="More sections"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"], [role="separator"]')];
  // 252px folds the work group into More: its three destinations, then the Command Center.
  expect(items.map((item) => item.getAttribute("role"))).toEqual(["menuitemradio", "menuitemradio", "menuitemradio", "separator", "menuitem"]);
  const command = items[items.length - 1];
  expect(command.textContent).toBe(`Command Center…${IS_MAC ? "⌘K" : "Ctrl+K"}`);
  expect(command.getAttribute("aria-keyshortcuts")).toBe(IS_MAC ? "Meta+K" : "Control+K");
  // The chord is drawn but kept out of the entry's name, as in every other menu.
  expect(command.querySelector('[data-slot="dropdown-menu-shortcut"]')?.getAttribute("aria-hidden")).toBe("true");
  expect(command.querySelector("svg.sidebar-rail-menu-icon")?.hasAttribute("data-hue")).toBe(false);
  await act(async () => command.click());
  expect(open).toHaveBeenCalledOnce();
});

it("leaves the More menu to its destinations outside the workspace's Command Center provider", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 48, height: 252 } as DOMRect);
  await act(async () => root.render(createElement(SidebarRail, { view: "explorer", onSelectView: vi.fn() })));
  await act(async () => container.querySelector<HTMLElement>('[aria-label="More sections"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] [role="separator"]')).toHaveLength(0);
});
