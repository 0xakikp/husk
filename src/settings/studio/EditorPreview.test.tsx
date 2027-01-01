// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type FakeEditor = { host: HTMLElement; options: Record<string, unknown>; updateOptions: ReturnType<typeof vi.fn>; setPosition: ReturnType<typeof vi.fn>; layout: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> };
type FakeModel = { value: string; language: string; uri?: unknown; updateOptions: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> };
// The same shape as the Monaco mocks in EditorArea.test and themeConsumers.test.
const fixture = vi.hoisted(() => ({
  editors: [] as FakeEditor[],
  models: [] as FakeModel[],
  setTheme: vi.fn(),
  resolveTheme: vi.fn((prefs: { theme: string; darkTheme: string }) => (prefs.theme === "light" ? "husk-light" : `husk-${prefs.darkTheme}`)),
}));
vi.mock("../../editor/monacoEnv", () => ({
  huskEditorTheme: fixture.resolveTheme,
  monaco: {
    editor: {
      create: vi.fn((host: HTMLElement, options: Record<string, unknown>) => {
        const editor = { host, options, updateOptions: vi.fn(), setPosition: vi.fn(), layout: vi.fn(), dispose: vi.fn() };
        fixture.editors.push(editor);
        return editor;
      }),
      createModel: vi.fn((value: string, language: string, uri?: unknown) => {
        const model = { value, language, uri, updateOptions: vi.fn(), dispose: vi.fn() };
        fixture.models.push(model);
        return model;
      }),
      setTheme: fixture.setTheme,
    },
  },
}));

import { EDITOR_SAMPLE, EditorPreview, editorPreviewOptions } from "./EditorPreview";
import { monaco } from "../../editor/monacoEnv";
import { getPrefs, type Prefs } from "../preferences";

const defaults = getPrefs();
let root: Root, host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  fixture.editors.length = 0;
  fixture.models.length = 0;
  fixture.setTheme.mockClear();
  vi.mocked(monaco.editor.create).mockClear();
  vi.mocked(monaco.editor.createModel).mockClear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = async (prefs: Prefs) => {
  await act(async () => { root.render(<EditorPreview prefs={prefs} />); await vi.dynamicImportSettled(); });
};
const stage = () => host.querySelector<HTMLElement>(".settings-editor-stage")!;

it("draws one read-only editor over a sample model that is never a file", async () => {
  await render({ ...defaults, editorTabSize: 4, editorMinimap: true, editorWordWrap: "off", editorLineNumbers: "relative" });
  expect(monaco.editor.createModel).toHaveBeenCalledOnce();
  const [model] = fixture.models;
  expect([model.value, model.language, model.uri]).toEqual([EDITOR_SAMPLE, "typescript", undefined]);
  expect(model.updateOptions).toHaveBeenCalledWith({ tabSize: 4, insertSpaces: true });
  expect(fixture.editors).toHaveLength(1);
  const [editor] = fixture.editors;
  expect(editor.host).toBe(host.querySelector(".settings-editor-host"));
  expect(editor.options).toMatchObject({
    model, theme: "husk-carbon", readOnly: true, domReadOnly: true, tabFocusMode: true, contextmenu: false,
    minimap: { enabled: true }, wordWrap: "off", lineNumbers: "relative",
  });
  expect(stage().dataset.state).toBe("ready");
  // Nothing in the preview is a search target.
  expect(host.querySelector("[data-setting-key]")).toBeNull();
});

it("follows each setting in place, theme included, without creating another editor", async () => {
  await render(defaults);
  await render({ ...defaults, editorFontSize: 18, editorTabSize: 8, editorCursorStyle: "block", theme: "light" });
  expect(fixture.editors).toHaveLength(1);
  const [editor] = fixture.editors;
  expect(editor.updateOptions).toHaveBeenLastCalledWith(expect.objectContaining({ fontSize: 18, cursorStyle: "block", readOnly: true }));
  expect(fixture.models[0].updateOptions).toHaveBeenLastCalledWith({ tabSize: 8, insertSpaces: true });
  expect(fixture.setTheme).toHaveBeenLastCalledWith("husk-light");
  expect(host.querySelector(".settings-panel-detail")?.textContent).toContain("18px · tab 8");
});

it("disposes the editor and its model when the page closes", async () => {
  await render(defaults);
  const [editor] = fixture.editors;
  const [model] = fixture.models;
  await act(async () => root.render(<div />));
  expect(editor.dispose).toHaveBeenCalledOnce();
  expect(model.dispose).toHaveBeenCalledOnce();
});

it("says so when the editor cannot start, and keeps nothing alive", async () => {
  vi.mocked(monaco.editor.create).mockImplementationOnce(() => { throw new Error("fixture: no editor"); });
  await render(defaults);
  expect(stage().dataset.state).toBe("failed");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("could not load");
  expect(fixture.models[0].dispose).toHaveBeenCalledOnce();
});

it("keeps EditorArea's preference-driven options, so the preview draws what files will", () => {
  const source = readFileSync(resolve("src/editor/EditorArea.tsx"), "utf8");
  const body = source.slice(source.indexOf("function editorOptions("), source.indexOf("\n}\n", source.indexOf("function editorOptions(")));
  const keys = [...body.matchAll(/^ {4}(\w+):/gm)].map((match) => match[1]);
  expect(keys.length).toBeGreaterThan(10);
  // Paste formatting changes text; a read-only sample has none to change.
  const drawn = keys.filter((key) => key !== "formatOnPaste");
  expect(Object.keys(editorPreviewOptions(defaults))).toEqual(expect.arrayContaining(drawn));
});
