// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("./store", () => ({
  ensureNotesDirectory: vi.fn(async () => "/notes"),
  loadNotesTree: vi.fn(async () => [{ name: "Test.md", path: "/notes/Test.md", isDirectory: false }]),
  getLastViewedNote: () => null, getAllTemplates: () => [], getPinnedNotes: vi.fn((): string[] => []),
  getRecentNoteEntries: () => [], isNotePinned: () => false, isNoteFile: () => true,
  searchNotesContent: vi.fn(async () => []),
  setLastViewedNote: vi.fn(), touchRecentNote: vi.fn(),
}));
vi.mock("./notesAi", () => ({ expandVaultLensQuery: vi.fn(async () => []), organizeNoteWithAi: vi.fn() }));
vi.mock("./NoteOrganizeReview", () => ({ NoteOrganizeReview: () => null }));
vi.mock("../fs", () => ({ readFile: vi.fn(async () => "") }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
vi.mock("../explorer/iconResolver", () => ({ folderIconUrl: () => "" }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));

import { NotesView } from "./NotesView";
import { CommandCenterContext, commandCenterShortcut } from "../shell/menuShortcuts";
import { getPinnedNotes, searchNotesContent } from "./store";
import { expandVaultLensQuery } from "./notesAi";

let root: Root; let host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const input = () => host.querySelector<HTMLInputElement>(".notes-search-input")!;
const lens = () => host.querySelector<HTMLButtonElement>(".notes-search-lens")!;
const toggle = () => host.querySelector<HTMLButtonElement>('button[aria-label="Search notes"]')!;
async function openSearch() {
  await act(async () => root.render(createElement(NotesView, { inline: true })));
  await act(async () => toggle().click());
}

it("keeps empty search open when keyboard focus moves to Lens", async () => {
  await openSearch();
  expect(document.activeElement).toBe(input());
  expect(input().getAttribute("aria-label")).toBe("Search notes");
  await act(async () => lens().focus());
  expect(input()).not.toBeNull();
  expect(document.activeElement).toBe(lens());
  expect(lens().getAttribute("aria-pressed")).toBe("false");
  await act(async () => lens().click());
  expect(lens().getAttribute("aria-pressed")).toBe("true");
  expect(input().placeholder).toBe("Ask Vault Lens…");
  expect(expandVaultLensQuery).not.toHaveBeenCalled();
  await act(async () => lens().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(input()).toBeNull();
  expect(document.activeElement).toBe(toggle());
  expect(toggle().getAttribute("aria-expanded")).toBe("false");
});

it("closes empty search only when focus leaves the search group", async () => {
  await openSearch();
  await act(async () => host.querySelector<HTMLButtonElement>('button[title="New note"]')!.focus());
  expect(input()).toBeNull();
});

it("keeps a typed query, and refocuses it from the header search button", async () => {
  await openSearch();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), "deployment");
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(searchNotesContent).toHaveBeenCalledWith("/notes", "deployment");
  await act(async () => toggle().focus());
  expect(input().value).toBe("deployment");
  await act(async () => toggle().click());
  expect(document.activeElement).toBe(input());
  expect(expandVaultLensQuery).not.toHaveBeenCalled();
});

it("resets native input chrome and only suppresses the inner input focus ring", () => {
  // DOM tests do not lay out CSS; protect the scoped reset and focus contract.
  const css = readFileSync(resolve("src/notes/NotesView.css"), "utf8");
  const field = css.match(/\.notes-search-field\s*\{([^}]+)\}/)![1];
  const control = css.match(/\.notes-search-input\s*\{([^}]+)\}/)![1];
  expect(field).toContain("height: 32px");
  expect(field).toContain("box-sizing: border-box");
  expect(control).toContain("border: 0");
  expect(control).toContain("min-width: 0");
  expect(control).toContain("appearance: none");
  // The field draws focus once (glyph.css data-field); the input draws no ring of its own.
  expect(readFileSync(resolve("src/notes/NotesView.tsx"), "utf8")).toMatch(/className="notes-search-field" data-field=""/);
  expect(css).not.toContain("!important");
  expect(css).toMatch(/\.notes-search-field:focus-within\s*\{\s*border-color:/);
  expect(css).toMatch(/\.notes-search-lens\s*\{[^}]*flex-shrink: 0;[^}]*border: 1px solid transparent/);
  expect(css).not.toMatch(/\.notes-search-lens:focus-visible|\*:focus-visible/);
});

it("routes note selection to the dedicated dock callback instead of the generic file opener", async () => {
  const onOpenNote = vi.fn(); const onOpenFile = vi.fn();
  await act(async () => root.render(createElement(NotesView, { inline: true, onOpenNote, onOpenFile })));
  const label = [...host.querySelectorAll("span")].find((node) => node.textContent === "Test")!;
  expect(label).toBeTruthy();
  await act(async () => label.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  expect(onOpenNote).toHaveBeenCalledExactlyOnceWith("/notes/Test.md", "Test.md", undefined);
  expect(onOpenFile).not.toHaveBeenCalled();
});

it("names vault rows in full and marks notes in the Notes hue, keeping rows as buttons the keyboard reaches", async () => {
  await act(async () => root.render(createElement(NotesView, { inline: true })));
  const row = host.querySelector<HTMLButtonElement>("button.notes-tree-row[data-vault-item]")!;
  expect(row.type).toBe("button");
  expect(row.getAttribute("title")).toBe("Test.md");
  expect(row.style.paddingLeft).toBe("calc(var(--glyph-side-row-pad-inline, 6px) + 0px)");
  expect(row.querySelector(".notes-entry-icon")?.getAttribute("data-hue")).toBe("notes");
  await act(async () => row.focus());
  expect(document.activeElement).toBe(row);
});

it("gives Notes header actions readable glyphs and explicit shared icon-control geometry", async () => {
  await act(async () => root.render(createElement(NotesView, { inline: true })));
  const actions = [...host.querySelectorAll<HTMLButtonElement>(".panel-header-action")];
  expect(actions).toHaveLength(4);
  for (const action of actions) {
    expect(action.classList.contains("notes-icon-action")).toBe(true);
    expect(action.getAttribute("aria-label")).toBeTruthy();
    const icon = action.querySelector("svg")!;
    expect(icon.getAttribute("width")).toBe("16");
    expect(icon.getAttribute("height")).toBe("16");
  }
  for (const action of host.querySelectorAll<HTMLButtonElement>(".notes-item-actions button")) {
    expect(action.classList.contains("notes-icon-action")).toBe(true);
    expect(action.getAttribute("aria-label")).toBeTruthy();
    expect(action.querySelector("svg")!.getAttribute("width")).toBe("16");
  }
});

it("keeps new-note dialog close controls labelled and the same usable size", async () => {
  await act(async () => root.render(createElement(NotesView, { inline: true })));
  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="New note"]')!.click());
  const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close new note"]')!;
  expect(close).toBeTruthy();
  expect(close.classList.contains("notes-icon-action")).toBe(true);
  expect(close.querySelector("svg")!.getAttribute("width")).toBe("16");
  await act(async () => close.click());
  expect(document.querySelector('button[aria-label="Close new note"]')).toBeNull();
});

it("opens name and content search results from the keyboard", async () => {
  const onOpenNote = vi.fn();
  vi.mocked(searchNotesContent).mockResolvedValueOnce([{ path: "/notes/Test.md", name: "Test.md", preview: "rollout steps", matchesContent: true }]);
  await act(async () => root.render(createElement(NotesView, { inline: true, onOpenNote })));
  await act(async () => toggle().click());
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), "rollout");
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
  const result = host.querySelector<HTMLButtonElement>("button[data-vault-item]")!;
  expect(result.type).toBe("button");
  expect(result.textContent).toContain("rollout steps");
  expect(result.querySelector("div, p")).toBeNull();
  await act(async () => result.focus());
  expect(document.activeElement).toBe(result);
  await act(async () => result.click());
  expect(onOpenNote).toHaveBeenCalledExactlyOnceWith("/notes/Test.md", "Test.md", undefined);
});

it("lets the keyboard open a pinned note, with the pin as a separate control", async () => {
  vi.mocked(getPinnedNotes).mockReturnValue(["/notes/Test.md"]);
  try {
    const onOpenNote = vi.fn();
    await act(async () => root.render(createElement(NotesView, { inline: true, onOpenNote })));
    const open = host.querySelector<HTMLButtonElement>("[data-vault-item] > button.notes-quick-open")!;
    expect(open.type).toBe("button");
    expect(open.querySelector("button")).toBeNull();
    const pin = open.parentElement!.querySelector<HTMLButtonElement>(':scope > button[aria-label="Unpin Test"]');
    expect(pin).not.toBeNull();
    // The row names the note in full; its icon takes the Notes hue and the pin shows it is pinned.
    expect(open.getAttribute("title")).toBe("Test.md");
    expect(open.querySelector(".notes-entry-icon")?.getAttribute("data-hue")).toBe("notes");
    expect(pin!.hasAttribute("data-pinned")).toBe(true);
    await act(async () => open.focus());
    expect(document.activeElement).toBe(open);
    await act(async () => open.click());
    expect(onOpenNote).toHaveBeenCalledExactlyOnceWith("/notes/Test.md", "Test.md", undefined);
  } finally {
    vi.mocked(getPinnedNotes).mockReturnValue([]);
  }
});

it("ends the vault menu with the Command Center when the workspace offers it, and never with Recall", async () => {
  const open = vi.fn();
  await act(async () => root.render(createElement(CommandCenterContext.Provider, { value: open }, createElement(NotesView, { inline: true }))));
  const row = host.querySelector<HTMLElement>("[data-vault-item]");
  expect(row).not.toBeNull();
  await act(async () => row!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 30, clientY: 40 })));
  // The label without the shortcut hint, which is aria-hidden.
  const label = (node: Element) => [...node.childNodes]
    .filter((child) => !(child instanceof Element && child.getAttribute("aria-hidden") === "true")).map((child) => child.textContent).join("").trim();
  const items = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')];
  const labels = items.map(label);
  expect(labels[0]).toBe("Edit note");
  expect(labels.slice(-1)[0]).toBe("Command Center…");
  expect(labels.filter((entry) => entry === "Command Center…")).toHaveLength(1);
  expect(labels).not.toContain("Search command history…");
  const center = items.slice(-1)[0];
  expect(center.previousElementSibling?.className).toBe("husk-context-menu-separator");
  expect(center.getAttribute("aria-keyshortcuts")).toBe(commandCenterShortcut().aria);
  expect(center.querySelector('[data-slot="context-menu-shortcut"]')?.textContent).toBe(commandCenterShortcut().label);
  await act(async () => center.click());
  expect(open).toHaveBeenCalledExactlyOnceWith();
  expect(document.querySelector('[role="menu"]')).toBeNull();
});
