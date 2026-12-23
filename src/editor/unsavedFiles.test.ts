import { beforeEach, describe, expect, it, vi } from "vitest";

type FakeModel = { uri: { scheme: string; fsPath: string }; text: string; version: number; disposed: boolean };
const fake = vi.hoisted(() => ({ models: [] as FakeModel[], writeFile: vi.fn(async () => {}), sshWriteFile: vi.fn(async () => {}), saved: vi.fn(), timeline: vi.fn(async () => true) }));
vi.mock("./monacoEnv", () => {
  // One wrapper per model, so identity checks behave as in Monaco.
  const wrappers = new WeakMap<FakeModel, object>();
  const wrap = (model: FakeModel) => {
    if (!wrappers.has(model)) wrappers.set(model, { uri: model.uri, getAlternativeVersionId: () => model.version, getValue: () => model.text, isDisposed: () => model.disposed });
    return wrappers.get(model)!;
  };
  return { monaco: { editor: {
    getModels: () => fake.models.map(wrap),
    getModel: (uri: { fsPath: string }) => {
      const model = fake.models.find((candidate) => candidate.uri.fsPath === uri.fsPath);
      return model ? wrap(model) : null;
    },
  } } };
});
vi.mock("../fs", () => ({ writeFile: fake.writeFile }));
vi.mock("../remote/remoteFs", () => ({ sshWriteFile: fake.sshWriteFile }));
vi.mock("../lsp/editorHooks", () => ({ lspModelSaved: fake.saved }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: fake.timeline }));

import { clearState, getFileState, markDeleted, markModified, markNew, markSaved } from "./dirtyStore";
import { saveEditorFile, unsavedStateOf } from "./unsavedFiles";

const model = (fsPath: string, text: string, version: number): FakeModel => ({ uri: { scheme: "file", fsPath }, text, version, disposed: false });

beforeEach(() => {
  vi.clearAllMocks();
  fake.models = [];
  for (const path of ["/w/a.ts", "/w/missing.ts", "/w/typed.ts", "/w/gone.ts"]) clearState(path);
});

describe("unsaved editor files", () => {
  it("reports only text that closing would lose", () => {
    fake.models = [model("/w/a.ts", "edited", 3), model("/w/missing.ts", "// could not open file", 1), model("/w/typed.ts", "new text", 2), model("/w/gone.ts", "only copy", 1)];
    expect(unsavedStateOf("/w/a.ts")).toBeNull();
    markSaved("/w/a.ts", 2, 2); markModified("/w/a.ts", 3);
    expect(unsavedStateOf("/w/a.ts")).toBe("modified");
    // A file that could not be opened shows a placeholder: nothing to lose until something is typed.
    markNew("/w/missing.ts");
    expect(unsavedStateOf("/w/missing.ts")).toBeNull();
    markNew("/w/typed.ts");
    expect(unsavedStateOf("/w/typed.ts")).toBe("new");
    markSaved("/w/gone.ts", 1, 1); markDeleted("/w/gone.ts");
    expect(unsavedStateOf("/w/gone.ts")).toBe("deleted");
  });

  it("saves as Cmd+S does, locally or over SSH", async () => {
    fake.models = [model("/w/a.ts", "edited", 3)];
    markSaved("/w/a.ts", 2, 2); markModified("/w/a.ts", 3);
    await saveEditorFile("/w/a.ts");
    expect(fake.writeFile).toHaveBeenCalledWith("/w/a.ts", "edited");
    expect(getFileState("/w/a.ts")).toBe("clean");
    expect(fake.saved).toHaveBeenCalledTimes(1);
    expect(fake.timeline).toHaveBeenCalledWith("file", "Edited a.ts", { path: "/w/a.ts" });

    await saveEditorFile("/w/a.ts", "build-host");
    expect(fake.sshWriteFile).toHaveBeenCalledWith("build-host", "/w/a.ts", "edited");
    await expect(saveEditorFile("/w/closed.ts")).rejects.toThrow("no longer open");
  });
});
