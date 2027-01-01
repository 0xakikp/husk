// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ mac: true }));
vi.mock("@/lib/platform", () => ({
  get IS_MAC() { return platform.mac; },
  get USE_CUSTOM_WINDOW_CONTROLS() { return !platform.mac; },
}));
vi.mock("./AppHeader", () => ({ WindowControls: () => createElement("div", { className: "husk-window-controls" }) }));
vi.mock("../explorer/iconResolver", () => ({ fileIconUrl: (name: string) => `icon:${name}`, folderIconUrl: (name: string) => `folder:${name}` }));

import { FocusBar } from "./FocusBar";

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  platform.mac = true;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
});

type Props = ComponentProps<typeof FocusBar>;
const handlers = () => ({ onOpenNavigator: vi.fn(), onExit: vi.fn(), onReview: vi.fn() });
async function render(props: Partial<Props> = {}) {
  const all: Props = { target: { kind: "term", title: "relay", panes: 3 }, ...handlers(), ...props };
  await act(async () => root.render(createElement(FocusBar, all)));
  return all;
}
const bar = () => host.querySelector<HTMLElement>(".glyph-focus-bar")!;
const capsule = () => host.querySelector<HTMLButtonElement>(".glyph-focus-capsule")!;
const state = () => host.querySelector<HTMLElement>(".glyph-focus-state");
const exit = () => host.querySelector<HTMLButtonElement>(".glyph-focus-exit")!;
const review = () => host.querySelector<HTMLButtonElement>(".glyph-focus-review");

describe("Focus Capsule", () => {
  it("names the active tab, its panes and a running command, and opens the Tab Navigator", async () => {
    const props = await render({ target: { kind: "term", title: "relay", panes: 3, indicator: "running" } });
    expect(capsule().getAttribute("aria-label")).toBe("relay, 3 panes, running. Show all tabs");
    expect(capsule().textContent).toBe("relay3 panes");
    expect(capsule().getAttribute("aria-haspopup")).toBe("dialog");
    expect(capsule().getAttribute("aria-expanded")).toBe("false");
    expect(capsule().getAttribute("aria-keyshortcuts")).toBe("Meta+Shift+A");
    expect(capsule().title).toBe("relay\nShow all tabs (⌘⇧A)");
    // The strip's running dot, as a badge on the icon, out of the name it repeats.
    expect(state()!.getAttribute("data-state")).toBe("running");
    expect(state()!.closest(".glyph-focus-identity")!.getAttribute("aria-hidden")).toBe("true");
    await act(async () => capsule().click());
    expect(props.onOpenNavigator).toHaveBeenCalledOnce();
    expect(props.onExit).not.toHaveBeenCalled();
  });

  it("says when the Tab Navigator it opened is showing", async () => {
    await render({ navigatorOpen: true });
    expect(capsule().getAttribute("aria-expanded")).toBe("true");
  });

  it("leaves out the pane count for one pane and the dot when nothing runs, and shows a file's own icon and state", async () => {
    await render({ target: { kind: "term", title: "api", panes: 1 } });
    expect(capsule().getAttribute("aria-label")).toBe("api. Show all tabs");
    expect(host.querySelector(".glyph-focus-panes")).toBeNull();
    expect(state()).toBeNull();
    await render({ target: { kind: "file", title: "index.ts", fileName: "index.ts", indicator: "modified" } });
    expect(capsule().getAttribute("aria-label")).toBe("index.ts, unsaved changes. Show all tabs");
    // The tab's own icon: the Explorer's type icon in the Files hue, its artwork in Pitch Black.
    const icon = host.querySelector<HTMLElement>(".glyph-focus-icon.explorer-entry-icon")!;
    expect(icon.dataset.entryIcon).toBe("code");
    expect(icon.getAttribute("style")).toContain("icon:index.ts");
    expect(icon.closest(".glyph-focus-identity")!.getAttribute("data-hue")).toBe("files");
    expect(host.querySelector("img")).toBeNull();
    expect(state()!.getAttribute("data-state")).toBe("modified");
  });

  it("names a remote shell as its tab does, with the Remotes icon in cyan", async () => {
    await render({ target: { kind: "term", title: "deploy", panes: 1, remoteHosts: ["prod-1"], indicator: "running" } });
    expect(capsule().getAttribute("aria-label")).toBe("deploy, remote: prod-1, running. Show all tabs");
    expect(host.querySelector(".glyph-focus-identity")!.getAttribute("data-hue")).toBe("connect");
    await render({ target: { kind: "term", title: "deploy", panes: 2, remoteHosts: [] } });
    expect(capsule().getAttribute("aria-label")).toBe("deploy, 2 panes, remote. Show all tabs");
    await render({ target: { kind: "term", title: "api", panes: 1 } });
    expect(host.querySelector(".glyph-focus-identity")!.hasAttribute("data-hue")).toBe(false);
    await render({ target: { kind: "ai", title: "Ask Glyph" } });
    expect(host.querySelector(".glyph-focus-identity")!.getAttribute("data-hue")).toBe("glyph");
  });

  it("keeps a long title whole for its tooltip and accessible name while the pill shortens it", async () => {
    const title = "production-database-migration-runbook-relay-west-2";
    await render({ target: { kind: "term", title, panes: 2 } });
    expect(host.querySelector(".glyph-focus-title")!.textContent).toBe(title);
    expect(capsule().getAttribute("aria-label")).toBe(`${title}, 2 panes. Show all tabs`);
    expect(capsule().title.split("\n")[0]).toBe(title);
  });

  it("offers a minimal, named Exit Focus with its shortcut", async () => {
    const props = await render();
    expect(exit().getAttribute("aria-label")).toBe("Exit Focus Mode");
    expect(exit().getAttribute("aria-keyshortcuts")).toBe("Meta+Shift+Enter");
    expect(exit().title).toBe("Exit Focus Mode (⌘⇧↩)");
    expect(exit().textContent).toBe("");
    await act(async () => exit().click());
    expect(props.onExit).toHaveBeenCalledOnce();
    expect(props.onOpenNavigator).not.toHaveBeenCalled();
  });

  it("keeps a waiting review in sight, and opening it is the user's choice", async () => {
    await render({ reviewCount: 0 });
    expect(review()).toBeNull();
    const props = await render({ reviewCount: 2 });
    expect(review()!.getAttribute("aria-label")).toBe("Needs you: 2 pending reviews. Exit Focus and open Ask Glyph");
    expect(review()!.textContent).toBe("2");
    await act(async () => review()!.click());
    expect(props.onReview).toHaveBeenCalledOnce();
    expect(props.onExit).not.toHaveBeenCalled();
    await render({ reviewCount: 1 });
    expect(review()!.getAttribute("aria-label")).toBe("Needs you: 1 pending review. Exit Focus and open Ask Glyph");
    await render({ reviewCount: 3, onReview: undefined });
    expect(review()).toBeNull();
  });

  it("carries the window's drag region on its empty space, and the window controls off macOS", async () => {
    await render();
    expect(bar().getAttribute("data-tauri-drag-region")).toBe("");
    expect(host.querySelector(".glyph-focus-end")!.getAttribute("data-tauri-drag-region")).toBe("");
    for (const button of host.querySelectorAll("button")) expect(button.hasAttribute("data-tauri-drag-region")).toBe(false);
    expect(bar().getAttribute("role")).toBe("group");
    expect(bar().getAttribute("aria-label")).toBe("Focus Mode");
    expect(host.querySelector(".husk-window-controls")).toBeNull();
    platform.mac = false;
    await render();
    expect(host.querySelector(".glyph-focus-end .husk-window-controls")).not.toBeNull();
    expect(capsule().getAttribute("aria-keyshortcuts")).toBe("Control+Shift+A");
    expect(capsule().title).toBe("relay\nShow all tabs (Ctrl+Shift+A)");
  });
});

describe("Focus row stylesheet", () => {
  const css = readFileSync(resolve("src/shell/FocusBar.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), (m) => ({ selectors: m[1].split(",").map((s) => s.trim()), body: m[2] }));
  const rule = (selector: string) => rules.find((r) => r.selectors.includes(selector))?.body ?? "";
  const props = (body: string) => body.split(";").map((d) => d.split(":")[0].trim()).filter(Boolean);

  it("never animates; the Tab Navigator's drop is the only motion, on CORE tokens elsewhere", () => {
    expect(css).not.toMatch(/transition|animation|@keyframes/);
  });

  it("hides the rest of the tab bar while Focus is on, without unmounting it", () => {
    expect(rule(".husk-tab-bar[data-focus-mode] > :not(.glyph-focus-bar)")).toMatch(/^\s*display:\s*none !important;\s*$/);
  });

  it("centres a pill on the window, not on the row the traffic lights shorten", () => {
    expect(rule(".husk-tab-bar[data-focus-mode]")).toMatch(/position:\s*relative;/);
    expect(props(rule(".glyph-focus-bar"))).not.toContain("position");
    const pill = rule(".glyph-focus-capsule");
    expect(pill).toMatch(/position:\s*absolute;/);
    expect(pill).toMatch(/left:\s*50%;/);
    expect(pill).toMatch(/transform:\s*translateX\(-50%\);/);
    expect(pill).toMatch(/border-radius:\s*999px;/);
    expect(pill).toMatch(/max-width:\s*min\(\d+%, \d+px\);/);
    const core = rule(":root[data-glyph] .glyph-focus-capsule");
    expect(core).toMatch(/top:\s*var\(--glyph-capsule-inset\);/);
    expect(core).toMatch(/height:\s*var\(--glyph-capsule-size\);/);
    expect(core).toMatch(/box-shadow:\s*var\(--glyph-capsule-edge\), var\(--glyph-capsule-lift\);/);
    expect(rule(":root[data-glyph] .husk-tab-bar[data-focus-mode]")).toMatch(/height:\s*calc\(var\(--glyph-capsule-size\) \+ 2 \* var\(--glyph-capsule-inset\)\);/);
  });

  it("makes the capsule one opaque, lifted surface in CORE: no veil, glass or blur", () => {
    const core = rule(":root[data-glyph] .glyph-focus-capsule");
    expect(core).toMatch(/background:\s*var\(--glyph-capsule\);/);
    expect(core).toMatch(/padding:\s*0 1\dpx 0 1\dpx;/);
    expect(core).toMatch(/gap:\s*10px;/);
    expect(core).toMatch(/max-width:\s*min\(\d+%, \d+px\);/);
    expect(css).not.toMatch(/backdrop-filter|filter:|blur\(/);
  });

  it("keeps the capsule shown and still: no rule hides it, and its states only change its fill", () => {
    const own = rules.filter((r) => r.selectors.some((s) => /^(:root\[data-glyph\] )?\.glyph-focus-capsule(:|\[|$)/.test(s)));
    expect(own.length).toBeGreaterThanOrEqual(4);
    for (const r of own) {
      expect(r.body, r.selectors.join()).not.toMatch(/display:\s*none|visibility:\s*hidden|opacity:/);
      if (r.selectors.every((s) => /:hover|:active|aria-expanded/.test(s))) expect(props(r.body), r.selectors.join()).toEqual(["background"]);
    }
  });

  it("gives the row on macOS the title bar's traffic-light inset in CORE", () => {
    const inset = (file: string, selector: string) =>
      new RegExp(`^${selector.replace(/[.[\]]/g, "\\$&")}\\s*\\{[^}]*?padding-left:\\s*(\\d+)px`, "m").exec(readFileSync(resolve(file), "utf8"))?.[1];
    const header = inset("src/shell/GlyphCarbonShell.css", ":root[data-glyph] .husk-app-header-mac");
    expect(Number(header)).toBeGreaterThanOrEqual(78);
    expect(inset("src/shell/FocusBar.css", ":root[data-glyph] .husk-tab-bar[data-focus-mode].husk-tab-bar-focus-mac")).toBe(header);
  });

  it("restyles pane headers only inside Focus Mode, and leaves the normal tab strip's sizing alone", () => {
    for (const r of rules) for (const selector of r.selectors) {
      if (/\.pane-/.test(selector)) expect(selector, selector).toContain(".precision-app[data-focus-mode]");
      if (/\.husk-tab-(bar|chip)/.test(selector)) expect(selector, selector).toContain("[data-focus-mode]");
    }
  });
});

describe("Focus row wiring", () => {
  const app = readFileSync(resolve("src/App.tsx"), "utf8");

  it("tells the tab bar about Focus and the Tab Navigator, and drops the palette from the capsule in Focus", () => {
    const tabBar = app.slice(app.indexOf("<TabBar"), app.indexOf("/>", app.indexOf("<TabBar")));
    expect(tabBar).toContain("focusMode={focusMode}");
    expect(tabBar).toContain('focusNavigatorOpen={paletteOpen && parseQuery(paletteInput).kind === "tab"}');
    expect(tabBar).toContain("onShowAllTabs={() => showAllTabs()}");
    expect(app).toContain("paletteAnchored={focusMode}");
    // The dialog host hands the anchor on to the palette it mounts.
    const host = readFileSync(resolve("src/shell/DialogHost.tsx"), "utf8");
    const palette = host.slice(host.indexOf("<CommandPalette"), host.indexOf("/>", host.indexOf("<CommandPalette")));
    expect(palette).toContain("anchored={paletteAnchored}");
  });
});
