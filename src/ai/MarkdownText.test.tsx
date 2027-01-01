// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MarkdownText } from "./MarkdownText";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (text: string) => act(() => root.render(createElement(MarkdownText, { text })));
const items = () => [...container.querySelectorAll(".wb-md-li")].map((item) => ({
  marker: item.querySelector(".wb-md-marker")?.textContent ?? null,
  mark: item.querySelector(".wb-md-task-mark") ? (item.classList.contains("is-done") ? "done" : "to do") : null,
  text: item.querySelector(".wb-md-li-text")?.textContent,
}));

it("draws checklist items with a mark instead of literal brackets", () => {
  render("Plan:\n- [x] Read the **failing** test\n- [ ] Fix the parser\n* [X] Run the suite\n1. [x] Numbered step\n- plain bullet\n- [link] is not a checkbox\n- [] neither is this");
  expect(items()).toEqual([
    { marker: null, mark: "done", text: "Read the failing test (done)" },
    { marker: null, mark: "to do", text: "Fix the parser" },
    { marker: null, mark: "done", text: "Run the suite (done)" },
    { marker: "1.", mark: "done", text: "Numbered step (done)" },
    { marker: "•", mark: null, text: "plain bullet" },
    { marker: "•", mark: null, text: "[link] is not a checkbox" },
    { marker: "•", mark: null, text: "[] neither is this" },
  ]);
  expect(container.querySelector(".wb-md-task strong")?.textContent).toBe("failing");
  expect(container.textContent).not.toContain("[x]");
  expect(container.querySelector(".wb-md-task-mark")?.getAttribute("aria-hidden")).toBe("true");
});

it("reads _emphasis_ at a word's edge and leaves underscores inside words alone", () => {
  const ems = () => [...container.querySelectorAll("em")].map((em) => em.textContent);
  render("_Glyph status: Edit to src/ledger.js is ready for review._");
  expect(ems()).toEqual(["Glyph status: Edit to src/ledger.js is ready for review."]);
  expect(container.textContent).not.toContain("_");
  render("Saved before: _Husk status: Run queued._ (see _note_)");
  expect(ems()).toEqual(["Husk status: Run queued.", "note"]);
  for (const literal of ["snake_case_name", "call __init__ first", "open my_file_v2.txt", "a _ b _ c", "_ spaced_", "_spaced _", "rename tmp_file_ later", "use _private_var here"]) {
    render(literal);
    expect(ems()).toEqual([]);
    expect(container.textContent).toBe(literal);
  }
});

it("draws a pipe table with its header, alignment and rows, in a scrollable, focusable frame", () => {
  render("Sizes:\n| Name | Size | Note |\n| :--- | ---: | :---: |\n| `a.txt` | 12 KB | **new** |\n| b\\|c | 3 KB |\nAfter the table.");
  const frame = container.querySelector(".wb-md-table")!;
  expect(frame.getAttribute("role")).toBe("region");
  expect(frame.getAttribute("tabindex")).toBe("0");
  expect([...frame.querySelectorAll("th")].map((cell) => [cell.textContent, cell.getAttribute("data-align")])).toEqual([["Name", "left"], ["Size", "right"], ["Note", "center"]]);
  expect([...frame.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent))).toEqual([
    ["a.txt", "12 KB", "new"],
    // An escaped pipe stays text; a short row is padded to the header.
    ["b|c", "3 KB", ""],
  ]);
  expect(frame.querySelector("td .wb-inline-code")?.textContent).toBe("a.txt");
  expect(frame.querySelector("td strong")?.textContent).toBe("new");
  expect(container.querySelector(".wb-md-p:last-child")?.textContent).toBe("After the table.");
  expect(container.textContent).not.toContain("---");
});

it("keeps a pipe without a delimiter row, and markup inside cells, as plain text", () => {
  render("a | b\nplain line");
  expect(container.querySelector(".wb-md-table")).toBeNull();
  expect(container.textContent).toBe("a | bplain line");
  render("| x | y |\n| --- | --- |\n| <img src=x onerror=alert(1)> | <b>bold</b> |");
  expect(container.querySelector("img, b")).toBeNull();
  expect(container.querySelector("td")?.textContent).toBe("<img src=x onerror=alert(1)>");
  // A table still streaming its first row renders the header alone.
  render("| x | y |\n| --- |");
  expect(container.querySelector(".wb-md-table")).toBeNull();
  render("| x | y |\n| --- | --- |");
  expect(container.querySelectorAll(".wb-md-table th")).toHaveLength(2);
  expect(container.querySelector(".wb-md-table tbody")).toBeNull();
});

it("indents nested list items, marks deeper bullets, and draws thematic breaks as rules", () => {
  render("- Top\n  - Nested\n      - Deeper\n1. First\n   - Under first\n---\n* * *\nText");
  const depth = [...container.querySelectorAll(".wb-md-li")].map((item) => [item.querySelector(".wb-md-li-text")?.textContent, item.getAttribute("data-depth"), item.querySelector(".wb-md-marker")?.textContent]);
  expect(depth).toEqual([["Top", null, "•"], ["Nested", "1", "◦"], ["Deeper", "2", "◦"], ["First", null, "1."], ["Under first", "1", "◦"]]);
  expect(container.querySelectorAll("hr.wb-md-rule")).toHaveLength(2);
  expect(container.textContent).not.toContain("---");
});

it("sizes headings by level while naming each for assistive technology", () => {
  render("# One\n## Two\n#### Four");
  expect([...container.querySelectorAll('[role="heading"]')].map((heading) => [heading.textContent, heading.getAttribute("aria-level"), heading.getAttribute("data-level")]))
    .toEqual([["One", "3", "1"], ["Two", "3", "2"], ["Four", "3", "3"]]);
});
