import { expect, it } from "vitest";
import { classifyPreviewRequest } from "./previewRequests";

it("opens web addresses without credentials and local hosts over http", () => {
  expect(classifyPreviewRequest("https://user:pw@example.com/a")).toMatchObject({ kind: "web", source: { url: "https://example.com/a" } });
  expect(classifyPreviewRequest("localhost:5173")).toMatchObject({ kind: "web", source: { url: "http://localhost:5173/" } });
  expect(classifyPreviewRequest("127.0.0.1:8000/docs")).toMatchObject({ kind: "web", source: { url: "http://127.0.0.1:8000/docs" } });
  expect(classifyPreviewRequest("example.com")).toMatchObject({ kind: "web", source: { url: "https://example.com/" } });
});

it("treats absolute and home paths as local pages, never hidden ones", () => {
  expect(classifyPreviewRequest("/site/index.html")).toMatchObject({ kind: "local", source: { path: "/site/index.html" } });
  expect(classifyPreviewRequest("~/site/index.html", "/home/fixture")).toMatchObject({ kind: "local", source: { path: "/home/fixture/site/index.html" } });
  expect(classifyPreviewRequest("/site/.git/config").kind).toBe("unsupported");
  expect(classifyPreviewRequest("~/.ssh/id_ed25519", "/home/fixture").kind).toBe("unsupported");
});

it("asks for a full path instead of guessing the folder of a relative one", () => {
  expect(classifyPreviewRequest("index.html")).toEqual({ kind: "relative", shown: "index.html" });
  expect(classifyPreviewRequest("dist/report.pdf").kind).toBe("relative");
});

it("refuses other schemes and shows the request without controls or direction overrides", () => {
  for (const raw of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "ssh://host", "tauri://localhost", "ftp://x.example.invalid/"]) {
    expect(classifyPreviewRequest(raw).kind, raw).toBe("unsupported");
  }
  const shown = classifyPreviewRequest("evil\u202egnp.html\u0007").shown;
  expect(shown).not.toMatch(/[\u202e\u0007]/);
  expect(classifyPreviewRequest("x".repeat(400)).shown.length).toBeLessThanOrEqual(160);
});
