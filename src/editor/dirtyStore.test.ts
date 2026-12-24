import { afterEach, expect, it } from "vitest";
import { clearState, getFileState, markDeleted, markModified, markNew, markSaved, subscribeDirty, unsavedKind } from "./dirtyStore";

const path = "/vault/dirty-store-test.md";
afterEach(() => clearState(path));

it("returns to clean when undo reaches the latest saved version", () => {
  markSaved(path, 1);
  markModified(path, 2);
  expect(getFileState(path)).toBe("modified");
  markModified(path, 1);
  expect(getFileState(path)).toBe("clean");
  markSaved(path, 3);
  markModified(path, 1);
  expect(getFileState(path)).toBe("modified");
  markModified(path, 3);
  expect(getFileState(path)).toBe("clean");
});

it("records the persisted baseline without marking newer edits clean", () => {
  markSaved(path, 1);
  markModified(path, 3);
  markSaved(path, 2, 3);
  expect(getFileState(path)).toBe("modified");
  markModified(path, 2);
  expect(getFileState(path)).toBe("clean");
});

it("keeps new and deleted markers until a real save", () => {
  markNew(path);
  markModified(path, 2);
  expect(getFileState(path)).toBe("new");
  markSaved(path, 2);
  expect(getFileState(path)).toBe("clean");
  markDeleted(path);
  markModified(path, 3);
  expect(getFileState(path)).toBe("deleted");
  markSaved(path, 3);
  expect(getFileState(path)).toBe("clean");
});

it("says what closing would lose without the editor: edits, a deleted file's text, or a new file once typed into", () => {
  const changes: number[] = [];
  const stop = subscribeDirty(() => changes.push(1));
  markSaved(path, 1);
  expect(unsavedKind(path)).toBeNull();
  markModified(path, 2);
  expect(unsavedKind(path)).toBe("modified");
  markDeleted(path);
  expect(unsavedKind(path)).toBe("deleted");
  // A file that could not be opened shows a placeholder: nothing to lose until typed into.
  markNew(path);
  expect(unsavedKind(path)).toBeNull();
  const before = changes.length;
  markModified(path, 2);
  expect(unsavedKind(path)).toBe("new");
  markModified(path, 3);
  expect(changes.length).toBe(before + 1);
  // Undone back to the placeholder: nothing to lose again.
  markModified(path, 1);
  expect(unsavedKind(path)).toBeNull();
  expect(getFileState(path)).toBe("new");
  expect(unsavedKind("/vault/never-opened.md")).toBeNull();
  stop();
});
