// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  closePreview,
  getPreviews,
  getRecentPreviews,
  keepPreview,
  newPreviewId,
  notePreviewPage,
  openPreview,
  resetPreviewStoreForTests,
  setPresentation,
  setViewport,
} from "./previewStore";
import { MAX_PREVIEWS, PREVIEW_CONTINUATION_KEY } from "../workspace/previewContinuation";

const web = (url: string) => ({ kind: "web" as const, url });

beforeEach(() => {
  localStorage.clear();
  resetPreviewStoreForTests();
});

describe("preview tabs", () => {
  it("give each preview an id the native label accepts", () => {
    expect(newPreviewId()).toMatch(/^[a-z0-9]{10}$/);
    expect(newPreviewId(() => 0.999999)).toBe("zzzzzzzzzz");
  });

  it("replace a quick preview with the next one, and keep others", () => {
    const first = openPreview(web("http://localhost:5173/"), { quick: true })!;
    const second = openPreview(web("http://localhost:3000/"), { quick: true })!;
    expect(second).toBe(first);
    expect(getPreviews()).toHaveLength(1);
    expect(getPreviews()[0]).toMatchObject({ quick: true, source: web("http://localhost:3000/"), sourceVersion: 1, title: "localhost:3000" });
    keepPreview(first);
    const third = openPreview(web("http://localhost:4321/"), { quick: true })!;
    expect(third).not.toBe(first);
    expect(getPreviews().map((preview) => preview.quick)).toEqual([false, true]);
  });

  it("open several kept previews at once", () => {
    openPreview(web("http://localhost:5173/"));
    openPreview(web("https://example.com/"));
    expect(getPreviews()).toHaveLength(2);
    expect(getPreviews().every((preview) => !preview.quick)).toBe(true);
  });

  it("keep a quick preview someone types an address into, sizes or moves", () => {
    const a = openPreview(web("http://localhost:1/"), { quick: true })!;
    openPreview(web("http://localhost:2/"), { into: a });
    expect(getPreviews()[0].quick).toBe(false);
    const b = openPreview(web("http://localhost:3/"), { quick: true })!;
    setViewport(b, { preset: "mobile", width: 390, height: 844 });
    expect(getPreviews().find((preview) => preview.id === b)!.quick).toBe(false);
    const c = openPreview(web("http://localhost:4/"), { quick: true })!;
    setPresentation(c, "window");
    expect(getPreviews().find((preview) => preview.id === c)!.quick).toBe(false);
  });

  it("put one preview at most beside the workspace", () => {
    const a = openPreview(web("http://localhost:1/"))!;
    const b = openPreview(web("http://localhost:2/"))!;
    setPresentation(a, "side");
    setPresentation(b, "side");
    expect(getPreviews().map((preview) => preview.presentation)).toEqual(["tab", "side"]);
  });

  it("stop at the limit, making room by dropping a quick preview first", () => {
    const quick = openPreview(web("http://localhost:1/"), { quick: true })!;
    for (let index = 1; index < MAX_PREVIEWS; index += 1) openPreview(web(`http://localhost:${index + 1}/`));
    expect(getPreviews()).toHaveLength(MAX_PREVIEWS);
    const next = openPreview(web("https://example.com/"));
    expect(next).not.toBeNull();
    expect(getPreviews().some((preview) => preview.id === quick)).toBe(false);
    expect(openPreview(web("https://example.org/"))).toBeNull();
    expect(getPreviews()).toHaveLength(MAX_PREVIEWS);
  });

  it("follow the page's own address and title without asking it to load again", () => {
    const id = openPreview(web("http://localhost:5173/"))!;
    notePreviewPage(id, { url: "http://localhost:5173/docs?token=abc123" });
    notePreviewPage(id, { title: "Docs" });
    expect(getPreviews()[0]).toMatchObject({ source: web("http://localhost:5173/docs"), title: "Docs", sourceVersion: 0 });
    expect(getRecentPreviews()[0]).toMatchObject({ source: web("http://localhost:5173/docs") });
    // A local preview follows only file addresses.
    const local = openPreview({ kind: "local", path: "/site/index.html" })!;
    notePreviewPage(local, { url: "https://example.com/" });
    expect(getPreviews().find((preview) => preview.id === local)!.source).toEqual({ kind: "local", path: "/site/index.html" });
    notePreviewPage(local, { url: "file:///site/about%20us.html" });
    expect(getPreviews().find((preview) => preview.id === local)!.source).toEqual({ kind: "local", path: "/site/about us.html" });
  });

  it("are kept across launches without secrets, and come back as tabs that load nothing yet", () => {
    const id = openPreview(web("http://localhost:5173/?token=abc123&page=2"))!;
    setPresentation(id, "window");
    const stored = localStorage.getItem(PREVIEW_CONTINUATION_KEY)!;
    expect(stored).not.toContain("abc123");
    resetPreviewStoreForTests();
    expect(getPreviews()[0]).toMatchObject({ id, presentation: "tab", source: web("http://localhost:5173/?page=2") });
  });

  it("close", () => {
    const id = openPreview(web("http://localhost:5173/"))!;
    closePreview(id);
    expect(getPreviews()).toEqual([]);
  });
});
