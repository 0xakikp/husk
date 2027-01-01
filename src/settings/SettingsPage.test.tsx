// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigStatus } from "./nativeConfig";

const fixture = vi.hoisted(() => ({
  status: { ready: true, path: "/fixture/config.toml", phase: "saved", error: null, dirty: false, saving: false } as ConfigStatus,
  drafts: [] as { label: string; busy: boolean }[],
  confirm: vi.fn(), flush: vi.fn(), retry: vi.fn(), close: vi.fn(),
}));
vi.mock("./nativeConfig", () => ({
  useNativeConfigStatus: () => fixture.status,
  flushNativeConfig: fixture.flush, retryNativeConfig: fixture.retry,
  persistNativeConfigSection: vi.fn(), subscribeNativeConfigDocument: vi.fn(() => () => {}),
}));
vi.mock("./settingsDrafts", () => ({ confirmSettingsNavigation: fixture.confirm, useSettingsDraftState: () => fixture.drafts }));
vi.mock("./files/AgentsFile", async () => {
  const { useState } = await import("react");
  return { AgentsFile: () => {
    const [editing, setEditing] = useState(false);
    return editing ? <div data-agent-editor>Editing agent draft</div> : <div>
      <button onClick={() => setEditing(true)}>Edit fixture agent</button>
      <div data-setting-key="responseStyle" tabIndex={-1}><select aria-label="Response style"><option>Concise</option></select></div>
    </div>;
  } };
});
vi.mock("./files/AppearanceFile", () => ({ AppearanceFile: () => <div data-appearance>Appearance content</div> }));
vi.mock("./files/ModelsFile", () => ({
  ModelsFile: () => <div data-setting-key="defaultModel"><input aria-label="Default model" /></div>,
  useProviderAvailability: () => ({ ready: false, state: "fixture CLI not found" }),
}));
// The previews' xterm and Monaco are covered by their own tests; here they only
// have to take their place beside the controls.
vi.mock("./studio/TerminalPreview", () => ({ TerminalPreview: () => <div data-terminal-preview>Terminal preview</div> }));
vi.mock("./studio/EditorPreview", () => ({ EditorPreview: () => <div data-editor-preview>Editor preview</div> }));
vi.mock("./files/CrashFile", () => ({ CrashFile: () => <div data-privacy>Crash reporting privacy</div> }));

import { SettingsPage } from "./SettingsPage";
import { SETTINGS_FOCUS_EVENT } from "./settingsNavigation";
import { searchSettings } from "./settingsSearch";
import { getPrefs, hydratePrefsFromNative } from "./preferences";
const originalPrefs = getPrefs();
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  fixture.status = { ready: true, path: "/fixture/config.toml", phase: "saved", error: null, dirty: false, saving: false };
  fixture.drafts = [];
  hydratePrefsFromNative(originalPrefs, []);
  fixture.confirm.mockReset().mockResolvedValue(true);
  fixture.flush.mockReset().mockResolvedValue(undefined);
  fixture.retry.mockReset().mockResolvedValue(undefined);
  fixture.close.mockReset().mockResolvedValue(undefined);
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); });
async function render(props: Partial<Parameters<typeof SettingsPage>[0]> = {}) {
  await act(async () => { root.render(<SettingsPage onClose={fixture.close} {...props} />); await vi.dynamicImportSettled(); });
  await vi.waitFor(async () => {
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(host.querySelector("[data-settings-loading]")).toBeNull();
  });
}
function button(text: string) {
  const result = [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent?.includes(text));
  expect(result, `button containing ${text}`).toBeDefined();
  return result!;
}
async function click(node: HTMLElement) {
  await act(async () => { node.click(); await vi.dynamicImportSettled(); });
  // A lazy section can introduce another imported component after React's first
  // commit. Wait for the real form, not the transient Suspense placeholder.
  await vi.waitFor(async () => {
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(host.querySelector("[data-settings-loading]")).toBeNull();
  });
}
async function search(value: string) {
  const input = host.querySelector<HTMLInputElement>('[aria-label="Search settings"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function status() { return host.querySelector(".settings-save-status")?.textContent; }

describe("settings page navigation and persistence", () => {
  it("shows six primary sections, utility links, and readable initial status", async () => {
    await render();
    expect(host.querySelector("h1")?.textContent).toBe("General");
    expect(host.querySelector('nav[aria-label="Settings areas"]')).not.toBeNull();
    expect(button("General").getAttribute("aria-current")).toBe("page");
    const close = host.querySelector<HTMLButtonElement>('button[aria-label="Close settings"]')!;
    expect(close.classList.contains("compact-icon-button")).toBe(true);
    expect(close.querySelector("svg")?.getAttribute("width")).toBe("16");
    expect([...host.querySelectorAll('.settings-area-navigation button')].map(node => node.textContent)).toEqual(["General", "Appearance", "Terminal", "Editor & Files", "AI", "Privacy & Data"]);
    expect([...host.querySelectorAll('.settings-utilities button')].map(node => node.textContent)).toEqual(["Command tools", "About Glyph"]);
    expect(status()).toBe("Saved locally");
    expect(host.querySelector('[aria-label="Close settings"]')).not.toBeNull();
  });

  it("does not discard drafts when a category change is cancelled", async () => {
    await render(); fixture.confirm.mockResolvedValue(false);
    await click(button("Appearance"));
    expect(fixture.confirm).toHaveBeenCalledOnce();
    expect(host.querySelector("h1")?.textContent).toBe("General");
    fixture.confirm.mockResolvedValue(true);
    await click(button("Appearance"));
    expect(host.querySelector("h1")?.textContent).toBe("Appearance");
    expect(host.querySelector("[data-appearance]")).not.toBeNull();
  });

  it("deduplicates category actions while a draft decision is pending", async () => {
    let decide!: (value: boolean) => void;
    fixture.confirm.mockReturnValue(new Promise(resolve => { decide = resolve; }));
    await render();
    await act(async () => { button("Appearance").click(); button("AI").click(); });
    expect(fixture.confirm).toHaveBeenCalledOnce();
    await act(async () => { decide(true); await vi.dynamicImportSettled(); });
    expect(host.querySelector("h1")?.textContent).toBe("Appearance");
  });

  it("restores each category's scroll position", async () => {
    await render();
    host.querySelector("main")!.scrollTop = 350;
    await click(button("Appearance"));
    host.querySelector("main")!.scrollTop = 120;
    await click(button("General"));
    expect(host.querySelector("main")!.scrollTop).toBe(350);
  });

  it("confirms and saves before close, and cancels safely", async () => {
    await render(); fixture.confirm.mockResolvedValue(false);
    await click(host.querySelector('[aria-label="Close settings"]')!);
    expect(fixture.flush).not.toHaveBeenCalled(); expect(fixture.close).not.toHaveBeenCalled();
    fixture.confirm.mockResolvedValue(true);
    let finish!: () => void;
    fixture.flush.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
    await click(host.querySelector('[aria-label="Close settings"]')!);
    expect(fixture.close).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(fixture.close).toHaveBeenCalledOnce();
  });

  it("keeps the page open on failed persistence and exposes retry feedback", async () => {
    fixture.flush.mockRejectedValue(new Error("Disk full"));
    await render(); await click(host.querySelector('[aria-label="Close settings"]')!);
    expect(fixture.close).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Disk full");
    await click(button("Retry"));
    expect(fixture.retry).toHaveBeenCalledOnce();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(fixture.close).not.toHaveBeenCalled();
  });

  it.each([
    [{ phase: "loading", ready: false }, [], "Loading…"],
    [{ phase: "dirty", dirty: true }, [], "Changes pending"],
    [{ phase: "saving", saving: true, dirty: true }, [], "Saving…"],
    [{ phase: "error", error: "Failed", dirty: true }, [], "Not saved"],
    [{}, [{ label: "Agent", busy: false }], "Unsaved draft"],
    [{}, [{ label: "Agent", busy: true }], "Saving…"],
  ])("reports status truthfully for %j", async (config, drafts, expected) => {
    fixture.status = { ...fixture.status, ...config } as ConfigStatus;
    fixture.drafts = drafts;
    await render(); expect(status()).toBe(expected);
  });
});

describe("settings search navigation", () => {
  it("keeps one responsive navigation tree and switches between categories and bounded search results", async () => {
    await render();
    const navigation = host.querySelector<HTMLElement>('.settings-area-navigation')!;
    expect(host.querySelectorAll('nav[aria-label="Settings areas"]')).toHaveLength(1);
    expect(host.querySelector(".settings-body")).not.toBeNull();
    expect(navigation.classList.contains("is-searching")).toBe(false);
    expect(navigation.querySelectorAll("button")).toHaveLength(6);

    await search("terminal font");
    expect(navigation.classList.contains("is-searching")).toBe(true);
    expect(navigation.querySelector(".settings-search-result")).not.toBeNull();
    expect(navigation.querySelector(".cfgx-nav-group")).toBeNull();

    await search("");
    expect(navigation.classList.contains("is-searching")).toBe(false);
    expect(navigation.querySelectorAll("button")).toHaveLength(6);
    expect(navigation.querySelector('[aria-current="page"]')?.textContent).toContain("General");
  });

  it("finds scrollback, expands Advanced terminal, highlights and focuses the actual control", async () => {
    await render();
    await click(button("Terminal"));
    expect(host.querySelector("h1")?.textContent).toBe("Terminal");
    expect(host.querySelector('.cfg-section[aria-label="Terminal"]')).toBeNull();
    const row = host.querySelector<HTMLElement>('[data-setting-key="scrollback"]')!;
    const details = row.closest("details")!;
    expect(details.open).toBe(false);
    await search("scrollback"); await click(button("Terminal scrollback"));
    expect(details.open).toBe(true);
    expect(row.classList.contains("settings-search-highlight")).toBe(true);
    // Short choices are a segmented group: focus lands on the chosen option.
    expect(document.activeElement).toBe(row.querySelector('[role="radio"][aria-checked="true"]'));
    expect(row.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(row.querySelector('[role="radiogroup"]')?.getAttribute("aria-labelledby")).toBeTruthy();
  });

  it("targets terminal font size rather than the identically named editor control", async () => {
    await render(); await search("terminal fontsize"); await click(button("Terminal font size"));
    expect(document.activeElement?.closest("[data-setting-key]")?.getAttribute("data-setting-key")).toBe("terminal.fontSize");
    expect(host.querySelector('[data-setting-key="editor.fontSize"]')).toBeNull();
  });

  it("searches categories and shows an accessible no-results state", async () => {
    await render(); await search("privacy telemetry"); await click(button("Privacy"));
    expect(host.querySelector("[data-privacy]")).not.toBeNull();
    await search("unmatched-fixture-8391839");
    expect(host.querySelector(".settings-search-empty")?.textContent).toContain("No settings match");
    expect(host.querySelector(".cfgx-sidebar-kicker")?.textContent).toBe("0 results");
  });

  it("finds a target after a lazily loaded area appears", async () => {
    await render(); await search("default model"); await click(button("Default model"));
    expect(host.querySelector("h1")?.textContent).toBe("AI");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Default model");
  });

  it("guards a same-area search that would leave an agent editor, then reveals overview", async () => {
    await render(); await click(button("AI")); await click(button("Agents"));
    await click(button("Edit fixture agent"));
    expect(host.querySelector("[data-agent-editor]")).not.toBeNull();
    await search("response style");
    fixture.confirm.mockClear().mockResolvedValue(false);
    await click(button("Response style"));
    expect(fixture.confirm).toHaveBeenCalledOnce();
    expect(host.querySelector("[data-agent-editor]")).not.toBeNull();
    fixture.confirm.mockResolvedValue(true);
    await click(button("Response style"));
    expect(host.querySelector("[data-agent-editor]")).toBeNull();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Response style");
  });
});

describe("Precision settings sections", () => {
  it("shows only general controls initially and preserves the actual moved preferences", async () => {
    await render();
    expect(host.querySelector('[data-setting-key="restoreSession"]')).not.toBeNull();
    expect(host.querySelector('[data-setting-key="terminal.fontSize"]')).toBeNull();
    expect(host.querySelector('[data-setting-key="showHiddenFiles"]')).toBeNull();
    expect(host.querySelector('[data-setting-key="terminalRestoreScrollback"]')).toBeNull();
    await click(button("Terminal"));
    const fontSize = host.querySelector<HTMLSelectElement>('[data-setting-key="terminal.fontSize"] select')!;
    await act(async () => { fontSize.value = "16"; fontSize.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(getPrefs().terminalFontSize).toBe(16);
    await click(button("Editor & Files"));
    const before = getPrefs().showHidden;
    await click(host.querySelector<HTMLButtonElement>('[data-setting-key="showHiddenFiles"] button')!);
    expect(getPrefs().showHidden).toBe(!before);
    expect(getPrefs().terminalFontSize).toBe(16);
    expect(host.querySelector('[data-setting-key="terminal.fontSize"]')).toBeNull();
  });

  it("moves global AI grants into Permissions without bypassing draft checks", async () => {
    await render(); await click(button("AI")); await click(button("Agents"));
    fixture.confirm.mockClear().mockResolvedValue(false);
    await click(button("Permissions"));
    expect(fixture.confirm).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-setting-key="workspaceFileTools"]')).toBeNull();
    fixture.confirm.mockResolvedValue(true);
    await click(button("Permissions"));
    const before = getPrefs().aiFileToolsEnabled;
    await click(host.querySelector<HTMLButtonElement>('[data-setting-key="workspaceFileTools"] button')!);
    expect(getPrefs().aiFileToolsEnabled).toBe(!before);
    expect(host.querySelector('[data-setting-key="includeTerminal"]')).not.toBeNull();
    expect(host.querySelector('.settings-subnavigation [aria-current="page"]')?.textContent).toBe("Permissions");
  });

  it("searches global AI permissions and saved output in their new pages", async () => {
    await render(); await search("workspace file tools"); await click(button("Workspace file tools"));
    expect(document.activeElement?.closest("[data-setting-key]")?.getAttribute("data-setting-key")).toBe("workspaceFileTools");
    expect(host.querySelector("h1")?.textContent).toBe("AI");
    await search("terminal retention"); await click(button("Terminal history retention"));
    expect(document.activeElement?.closest("[data-setting-key]")?.getAttribute("data-setting-key")).toBe("terminalScrollbackRetentionDays");
    expect(host.querySelector("h1")?.textContent).toBe("Privacy & Data");
    expect(host.textContent).toContain("plain text, not encrypted");
    expect(button("Backup & transfer")).toBeDefined();
  });

  it("opens a legacy control link in its relocated section", async () => {
    await render({ initialArea: "config", initialTarget: "editor.cursorStyle" });
    expect(host.querySelector("h1")?.textContent).toBe("Editor & Files");
    const row = host.querySelector<HTMLElement>('[data-setting-key="editor.cursorStyle"]')!;
    expect(row.closest("details")?.open).toBe(true);
    expect(document.activeElement).toBe(row.querySelector('[role="radio"][aria-checked="true"]'));
  });
});

describe("Settings Studio asides", () => {
  it("sets a live preview beside the Terminal and Editor controls, never as a search target", async () => {
    await render(); await click(button("Terminal"));
    const terminal = host.querySelector<HTMLElement>('aside[aria-label="Terminal preview"]')!;
    expect(terminal.querySelector("[data-terminal-preview]")).not.toBeNull();
    expect(terminal.querySelector("[data-setting-key]")).toBeNull();
    // Stacked, the preview leads the controls it shows.
    const split = terminal.closest(".settings-split")!;
    expect(split.getAttribute("data-aside")).toBe("first");
    expect(split.querySelector('.settings-split-main [data-setting-key="terminal.fontSize"]')).not.toBeNull();
    await click(button("Editor & Files"));
    const editor = host.querySelector<HTMLElement>('aside[aria-label="Editor preview"]')!;
    expect(editor.querySelector("[data-editor-preview]")).not.toBeNull();
    expect(editor.querySelector("[data-setting-key]")).toBeNull();
  });

  it("follows the AI and Privacy controls with a summary of real state", async () => {
    await render(); await click(button("AI"));
    const ai = host.querySelector<HTMLElement>('aside[aria-label="AI at a glance"]')!;
    expect(ai.closest(".settings-split")?.getAttribute("data-aside")).toBe("last");
    expect(ai.querySelector("[data-setting-key]")).toBeNull();
    expect(ai.textContent).toContain("fixture CLI not found");
    await search("terminal retention"); await click(button("Terminal history retention"));
    const privacy = host.querySelector<HTMLElement>('aside[aria-label="Privacy at a glance"]')!;
    expect(privacy.querySelector("[data-setting-key]")).toBeNull();
    expect(privacy.textContent).toContain("Terminal output");
    // Search still lands on the control itself, not on its summary.
    expect(document.activeElement?.closest("aside")).toBeNull();
  });
});

describe("Phase 08A settings shell", () => {
  it("moves keyboard focus into the current section when opened, but not over a deep-link target", async () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    await render();
    expect(document.activeElement?.textContent).toBe("General");
    expect(document.activeElement?.closest(".settings-sidebar")).not.toBeNull();
    await act(async () => root.unmount()); root = createRoot(host);
    await render({ initialArea: "config", initialTarget: "editor.cursorStyle" });
    expect(document.activeElement?.closest("[data-setting-key]")?.getAttribute("data-setting-key")).toBe("editor.cursorStyle");
  });

  it("moves focus back into Settings when its workspace tab becomes active again", async () => {
    await render({ active: false });
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    await render({ active: false });
    expect(document.activeElement).toBe(outside);
    outside.remove(); // the hidden layer's previous focus is gone, as when the terminal layer hides
    await render({ active: true });
    expect(document.activeElement?.textContent).toBe("General");
  });

  it("lists the best match first, so Return opens the result shown at the top", async () => {
    await render();
    const input = host.querySelector<HTMLInputElement>('[aria-label="Search settings"]')!;
    expect(input.getAttribute("autocapitalize")).toBe("off");
    expect(input.getAttribute("spellcheck")).toBe("false");
    for (const query of ["density", "spacing", "cursor", "font"]) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, query);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const best = searchSettings(query)[0];
      expect(host.querySelector(".settings-search-result")?.textContent, query).toContain(best.label);
    }
  });

  it("keeps Command-F working when focus has fallen to the document body", async () => {
    await render();
    (document.activeElement as HTMLElement).blur();
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: true, bubbles: true })); });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Search settings");
  });

  it("takes focus when Open settings runs while its tab is already active", async () => {
    await render();
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    await act(async () => { window.dispatchEvent(new Event(SETTINGS_FOCUS_EVENT)); });
    expect(document.activeElement?.textContent).toBe("General");
  });

  it("groups navigation, moves with arrow keys, and has no duplicate Settings toolbar", async () => {
    await render();
    expect(host.querySelector(".settings-toolbar")).toBeNull();
    expect([...host.querySelectorAll(".settings-navigation-group")].map(node => node.textContent)).toEqual(["Workspace", "Intelligence", "Data"]);
    expect(host.querySelectorAll(".settings-area-navigation svg")).toHaveLength(6);
    const items = [...host.querySelectorAll<HTMLButtonElement>(".settings-sidebar .cfgx-tree-item")];
    expect(items.filter(item => item.tabIndex === 0).map(item => item.textContent)).toEqual(["General"]);
    items[0].focus();
    await act(async () => items[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    expect(document.activeElement).toBe(items[1]);
    await act(async () => items[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
    expect(document.activeElement).toBe(items[items.length - 1]);
    await act(async () => items[items.length - 1].dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })));
    expect(document.activeElement).toBe(items[0]);
  });

  it("focuses search with Command-F, clears it with Escape, and groups results by section", async () => {
    await render();
    const input = host.querySelector<HTMLInputElement>('[aria-label="Search settings"]')!;
    await act(async () => host.querySelector(".settings-shell")!.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: true, bubbles: true })));
    expect(document.activeElement).toBe(input);
    await search("cursor");
    const groups = [...host.querySelectorAll(".settings-search-group .settings-navigation-group")].map(node => node.textContent);
    expect(groups).toEqual(expect.arrayContaining(["Terminal", "Editor & Files"]));
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    expect(document.activeElement?.classList.contains("settings-search-result")).toBe(true);
    input.focus();
    await search("interface density");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await vi.dynamicImportSettled(); });
    await vi.waitFor(() => expect(host.querySelector("h1")?.textContent).toBe("Appearance"));
    await search("cursor");
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(input.value).toBe("");
    expect(host.querySelector(".settings-area-navigation")?.classList.contains("is-searching")).toBe(false);
  });

  it("offers every area in the narrow-width area picker and respects drafts", async () => {
    await render();
    const select = host.querySelector<HTMLSelectElement>(".settings-area-select select")!;
    expect([...select.options].map(option => option.value).sort()).toEqual(["agents", "appearance", "config", "connections", "crash", "editor", "languageServers", "manifest", "mcp", "models", "permissions", "prompts", "sync", "terminal", "tools"]);
    fixture.confirm.mockClear().mockResolvedValue(false);
    await act(async () => { select.value = "appearance"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(fixture.confirm).toHaveBeenCalledOnce();
    expect(host.querySelector("h1")?.textContent).toBe("General");
  });
});
