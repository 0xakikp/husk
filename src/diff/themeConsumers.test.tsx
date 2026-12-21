// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiffDialog } from "./DiffDialog";
import { NoteOrganizeReview } from "../notes/NoteOrganizeReview";

const state = vi.hoisted(() => ({
  prefs: {
    theme: "dark" as "dark" | "light",
    darkTheme: "graphite" as "graphite" | "pitch-black",
    editorWallpaperOpacity: 0,
    fontFamily: "jetbrains",
  },
  subscribers: new Set<() => void>(),
  setTheme: vi.fn(),
  createModel: vi.fn((value: string, language: string) => ({
    value, language, dispose: vi.fn(),
    setValue: vi.fn(function (this: { value: string }, next: string) { this.value = next; }),
  })),
  createDiffEditor: vi.fn((_host: HTMLElement, _options: Record<string, unknown>) => ({
    setModel: vi.fn(), dispose: vi.fn(), selection: { lineNumber: 1, column: 1 },
  })),
  resolveTheme: vi.fn((prefs: { theme: string; darkTheme: string; editorWallpaperOpacity: number }) =>
    `${prefs.theme}:${prefs.darkTheme}:${prefs.editorWallpaperOpacity}`),
}));

vi.mock("../editor/monacoEnv", () => ({
  huskEditorTheme: state.resolveTheme,
  monaco: { editor: {
    createModel: state.createModel,
    createDiffEditor: state.createDiffEditor,
    setTheme: state.setTheme,
  } },
}));
vi.mock("../settings/preferences", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    getPrefs: () => state.prefs,
    usePrefs: () => useSyncExternalStore((listener) => {
      state.subscribers.add(listener);
      return () => { state.subscribers.delete(listener); };
    }, () => state.prefs),
  };
});
vi.mock("../styles/fonts", () => ({ fontStack: () => "monospace" }));
vi.mock("../fs", () => ({ readFile: vi.fn(async () => "file contents") }));

let root: Root;
let container: HTMLDivElement;
const onClose = vi.fn();
const onApply = vi.fn();

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  state.prefs = { theme: "dark", darkTheme: "graphite", editorWallpaperOpacity: 0, fontFamily: "jetbrains" };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  expect(state.subscribers.size).toBe(0);
});

async function render(component: ReactNode) {
  await act(async () => root.render(component));
}
async function setPrefs(patch: Partial<typeof state.prefs>) {
  await act(async () => {
    state.prefs = { ...state.prefs, ...patch };
    for (const listener of state.subscribers) listener();
  });
}
function review(applying = false) {
  return <NoteOrganizeReview name="Runbook.md" original="# Original" organized="# Organized" applying={applying} onApply={onApply} onClose={onClose} />;
}

describe.each([
  { label: "editable diff", component: () => <DiffDialog onClose={onClose} />, readOnly: false },
  { label: "note organization review", component: () => review(), readOnly: true },
])("$label theme", ({ component, readOnly }) => {
  it("uses the shared theme at creation and updates in place for every appearance preference", async () => {
    await render(component());
    const editor = state.createDiffEditor.mock.results[0].value;
    const models = state.createModel.mock.results.map((result) => result.value);
    expect(state.createDiffEditor.mock.calls[0][1].theme).toBe("dark:graphite:0");
    expect(state.resolveTheme).toHaveBeenCalledWith(state.prefs);
    expect(state.createDiffEditor.mock.calls[0][1].originalEditable).toBe(!readOnly);
    if (readOnly) expect(state.createDiffEditor.mock.calls[0][1].readOnly).toBe(true);
    else models[1].setValue("unsaved pasted text");
    const values = models.map((model) => model.value);
    editor.selection = { lineNumber: 9, column: 4 };
    const selection = editor.selection;

    for (const patch of [
      { darkTheme: "pitch-black" as const },
      { editorWallpaperOpacity: 20 },
      { theme: "light" as const },
      { theme: "dark" as const, darkTheme: "graphite" as const, editorWallpaperOpacity: 0 },
    ]) {
      await setPrefs(patch);
      expect(state.setTheme).toHaveBeenLastCalledWith(state.resolveTheme(state.prefs));
      expect(state.createDiffEditor).toHaveBeenCalledTimes(1);
      expect(state.createModel).toHaveBeenCalledTimes(2);
      expect(editor.setModel).toHaveBeenCalledTimes(1);
      expect(editor.dispose).not.toHaveBeenCalled();
      expect(models.map((model) => model.value)).toEqual(values);
      expect(editor.selection).toBe(selection);
      for (const model of models) expect(model.dispose).not.toHaveBeenCalled();
    }
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => root.render(null));
    expect(editor.dispose).toHaveBeenCalledTimes(1);
    for (const model of models) expect(model.dispose).toHaveBeenCalledTimes(1);
  });
});

it("keeps note review read-only and applying controls locked across appearance changes", async () => {
  await render(review(true));
  await setPrefs({ darkTheme: "pitch-black" });
  const dialog = document.querySelector('[role="dialog"]')!;
  const buttons = [...dialog.querySelectorAll("button")];
  expect(buttons).toHaveLength(3);
  expect(buttons.every((button) => button.disabled)).toBe(true);
  await act(async () => {
    for (const button of buttons) button.click();
    (dialog.parentElement as HTMLElement).click();
  });
  expect(onApply).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(state.createDiffEditor.mock.calls[0][1]).toMatchObject({ readOnly: true, originalEditable: false });

  await render(review(false));
  const apply = [...dialog.querySelectorAll("button")].find((button) => button.textContent === "Apply organized note")!;
  await act(async () => apply.click());
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(state.createDiffEditor).toHaveBeenCalledTimes(1);
});
