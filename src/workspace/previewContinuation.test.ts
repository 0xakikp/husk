// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import { MAX_PREVIEWS, PREVIEW_CONTINUATION_KEY, cleanSource, readPreviews, writePreviews } from "./previewContinuation";

beforeEach(() => localStorage.clear());

const store = (value: unknown) => localStorage.setItem(PREVIEW_CONTINUATION_KEY, JSON.stringify(value));

it("reopens only http, https and visible local paths, without credentials or secret values", () => {
  expect(cleanSource({ kind: "web", url: "https://user:pass@example.com/a?token=abc&x=1#access_token=y" })).toEqual({ kind: "web", url: "https://example.com/a?x=1" });
  for (const url of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "tauri://localhost/", "not a url"]) {
    expect(cleanSource({ kind: "web", url }), url).toBeNull();
  }
  expect(cleanSource({ kind: "local", path: "/site/index.html" })).toEqual({ kind: "local", path: "/site/index.html" });
  for (const path of ["relative/index.html", "/site/.git/config", "/site/.env", "/a\u0000b.html", "/x".repeat(3000)]) {
    expect(cleanSource({ kind: "local", path }), path.slice(0, 20)).toBeNull();
  }
  expect(cleanSource({ kind: "start" })).toEqual({ kind: "start" });
  expect(cleanSource({ kind: "window" })).toBeNull();
});

it("drops malformed, duplicate and excess entries, and keeps one preview beside the workspace", () => {
  store({
    previews: [
      { id: "aaa", source: { kind: "web", url: "http://localhost:5173/" }, title: "App\u0007", quick: true, side: true, viewport: { preset: "mobile", width: 1, height: 99999 } },
      { id: "aaa", source: { kind: "web", url: "http://localhost:1/" } },
      { id: "BAD ID", source: { kind: "web", url: "http://localhost:2/" } },
      { id: "bbb", source: { kind: "web", url: "javascript:1" } },
      { id: "ccc", source: { kind: "local", path: "/site/index.html" }, side: true, viewport: { preset: "huge" } },
      ...Array.from({ length: 20 }, (_, index) => ({ id: `p${index}`, source: { kind: "start" } })),
    ],
    recent: [{ source: { kind: "web", url: "https://example.com/?code=1" }, title: "Ex", at: 5 }, { source: { kind: "start" } }],
  });
  const { previews, recent } = readPreviews();
  expect(previews).toHaveLength(MAX_PREVIEWS);
  expect(previews[0]).toEqual({ id: "aaa", source: { kind: "web", url: "http://localhost:5173/" }, title: "App", quick: true, side: true, viewport: { preset: "mobile", width: 200, height: 4320 } });
  expect(previews[1]).toMatchObject({ id: "ccc", side: false, viewport: { preset: "fill", width: 1280, height: 800 } });
  expect(recent).toEqual([{ source: { kind: "web", url: "https://example.com/" }, title: "Ex", at: 5 }]);
});

it("survives a corrupt record and never writes page content", () => {
  localStorage.setItem(PREVIEW_CONTINUATION_KEY, "{not json");
  expect(readPreviews()).toEqual({ previews: [], recent: [] });
  writePreviews({ previews: [{ id: "abc", source: { kind: "web", url: "http://localhost:5173/" }, title: "T", quick: false, side: false, viewport: { preset: "fill", width: 1280, height: 800 } }], recent: [] });
  expect(Object.keys(JSON.parse(localStorage.getItem(PREVIEW_CONTINUATION_KEY)!).previews[0]).sort()).toEqual(["id", "quick", "side", "source", "title", "viewport"]);
});
