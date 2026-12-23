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
