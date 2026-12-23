// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { TaskModePlan } from "./TaskModePlan";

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

it("shows each step, what the AI reports as done, and nothing without a plan", () => {
  act(() => root.render(createElement(TaskModePlan, { plan: { at: 1, steps: [{ text: "Find the failing test", done: true }, { text: "Fix the parser", done: false }] } })));
  expect(container.querySelector(".task-mode-plan-head")?.textContent).toBe("Plan 1 of 2 done");
  const steps = [...container.querySelectorAll("li")];
  expect(steps.map((step) => step.textContent)).toEqual(["Find the failing test (done)", "Fix the parser"]);
  expect(steps.map((step) => step.classList.contains("is-done"))).toEqual([true, false]);
  expect(container.querySelector("ol")?.getAttribute("aria-label")).toBe("Plan");

  act(() => root.render(createElement(TaskModePlan, { plan: undefined })));
  expect(container.innerHTML).toBe("");
});

it("keeps the first step still to do in view and lets the keyboard reach a plan that scrolls", () => {
  // happy-dom has no layout: give each step a 20px row and the list room for five.
  const names = ["scrollHeight", "clientHeight", "offsetTop"] as const;
  const saved = names.map((name) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, name));
  const rowsOf = (element: HTMLElement) => element.children.length;
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get(this: HTMLElement) { return this.tagName === "OL" ? rowsOf(this) * 20 : 0; } });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get(this: HTMLElement) { return this.tagName === "OL" ? Math.min(rowsOf(this) * 20, 100) : 0; } });
  Object.defineProperty(HTMLElement.prototype, "offsetTop", { configurable: true, get(this: HTMLElement) { return this.parentElement ? [...this.parentElement.children].indexOf(this) * 20 : 0; } });
  try {
    const steps = (done: number, total: number) => Array.from({ length: total }, (_, index) => ({ text: `Step ${index + 1}`, done: index < done }));
    act(() => root.render(createElement(TaskModePlan, { plan: { at: 1, steps: steps(3, 7) } })));
    const list = container.querySelector("ol")!;
    expect(list.scrollTop).toBe(40);
    expect(list.tabIndex).toBe(0);

    act(() => root.render(createElement(TaskModePlan, { plan: { at: 2, steps: steps(0, 7) } })));
    expect(list.scrollTop).toBe(0);

    act(() => root.render(createElement(TaskModePlan, { plan: { at: 3, steps: steps(1, 4) } })));
    expect(list.scrollTop).toBe(0);
    expect(list.hasAttribute("tabindex")).toBe(false);
  } finally {
    names.forEach((name, index) => {
      const descriptor = saved[index];
      if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
    });
  }
});
