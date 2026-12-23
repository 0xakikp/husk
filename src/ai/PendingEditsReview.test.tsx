// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../toast", () => ({ toast: vi.fn() }));
vi.mock("./pendingEdits", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./pendingEdits")>();
  return {
    ...actual,
    applyPendingEditSet: vi.fn(async (edits: unknown[]) => ({ ok: true, files: 2, edits: edits.length })),
    applyPendingEdit: vi.fn(async (edit: { path: string }) => ({ ok: true, path: edit.path })),
  };
});

import { PendingEditsReview } from "./PendingEditsReview";
import { addPendingEdit, applyPendingEdit, applyPendingEditSet, clearPendingEdits, getPendingEdits } from "./pendingEdits";
import { toast } from "../toast";

let root: Root;
let container: HTMLDivElement;
const sessionId = "edits-ui";

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  clearPendingEdits();
  vi.mocked(applyPendingEditSet).mockClear();
  vi.mocked(applyPendingEdit).mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  clearPendingEdits();
});

const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label)!;

it("applies a chat's local edits as one change and keeps remote edits one at a time", async () => {
  const local = [
    addPendingEdit({ sessionId, workspaceRoot: "/w", path: "/w/a.ts", operation: "edit", search: "a", replace: "b" }),
    addPendingEdit({ sessionId, workspaceRoot: "/w", path: "/w/b.ts", operation: "create", search: "", replace: "new" }),
  ];
  const remote = addPendingEdit({ sessionId, workspaceRoot: "/srv", remoteHost: "server", path: "/srv/c.ts", operation: "edit", search: "x", replace: "y" });
  act(() => root.render(createElement(PendingEditsReview, { sessionId })));
  act(() => button("review").click());
  await act(async () => { button("apply all").click(); });

  expect(applyPendingEditSet).toHaveBeenCalledTimes(1);
  expect(vi.mocked(applyPendingEditSet).mock.calls[0][0].map((edit) => edit.id)).toEqual(local.map((edit) => edit.id));
  expect(vi.mocked(applyPendingEdit).mock.calls.map(([edit]) => edit.id)).toEqual([remote.id]);
  expect(getPendingEdits()).toEqual([]);
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Applied 3 edits", variant: "success" }));
});

it("keeps every edit of a set queued when the set is refused", async () => {
  vi.mocked(applyPendingEditSet).mockResolvedValueOnce({ ok: false, reason: "a.ts changed after it was reviewed; nothing was written" });
  addPendingEdit({ sessionId, workspaceRoot: "/w", path: "/w/a.ts", operation: "edit", search: "a", replace: "b" });
  addPendingEdit({ sessionId, workspaceRoot: "/w", path: "/w/b.ts", operation: "edit", search: "c", replace: "d" });
  act(() => root.render(createElement(PendingEditsReview, { sessionId })));
  act(() => button("review").click());
  await act(async () => { button("apply all").click(); });

  expect(getPendingEdits()).toHaveLength(2);
  expect(applyPendingEdit).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error", message: expect.stringContaining("Nothing from these 2 edits was applied") }));
});
