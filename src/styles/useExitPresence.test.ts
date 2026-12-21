// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useExitPresence } from "./useExitPresence";

let root: Root;
let container: HTMLDivElement;
function Surface({ open }: { open: boolean }) {
  const present = useExitPresence(open);
  return present ? createElement("div", { "data-state": open ? "open" : "closed" }) : null;
}
async function render(open: boolean) {
  await act(async () => root.render(createElement(StrictMode, null, createElement(Surface, { open }))));
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  document.documentElement.dataset.motion = "on";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  delete document.documentElement.dataset.motion;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("does not mount or schedule an exit for a never-opened surface", async () => {
  await render(false);
  expect(container.childElementCount).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it("opens immediately and retains a closed visual shell for the bounded exit", async () => {
  await render(true);
  expect(container.firstElementChild?.getAttribute("data-state")).toBe("open");
  await render(false);
  expect(container.firstElementChild?.getAttribute("data-state")).toBe("closed");
  await act(async () => vi.advanceTimersByTime(119));
  expect(container.childElementCount).toBe(1);
  await act(async () => vi.advanceTimersByTime(1));
  expect(container.childElementCount).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it("cancels a pending exit when reopened and starts a fresh deadline on the next close", async () => {
  await render(true);
  await render(false);
  await act(async () => vi.advanceTimersByTime(80));
  await render(true);
  await act(async () => vi.advanceTimersByTime(100));
  expect(container.firstElementChild?.getAttribute("data-state")).toBe("open");
  expect(vi.getTimerCount()).toBe(0);
  await render(false);
  await act(async () => vi.advanceTimersByTime(120));
  expect(container.childElementCount).toBe(0);
});

it("removes its pending fallback when the owner unmounts", async () => {
  await render(true);
  await render(false);
  expect(vi.getTimerCount()).toBe(1);
  await act(async () => root.render(null));
  expect(vi.getTimerCount()).toBe(0);
});

it("closes immediately when app motion is disabled, including during an exit", async () => {
  await render(true);
  await render(false);
  document.documentElement.dataset.motion = "off";
  await render(false);
  expect(container.childElementCount).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  await render(true);
  await render(false);
  expect(container.childElementCount).toBe(0);
});

it("does not retain an exit when the live OS setting requests reduced motion", async () => {
  await render(true);
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  await render(false);
  expect(container.childElementCount).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});
