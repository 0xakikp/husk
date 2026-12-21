// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn(async () => {}) }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
import { DevToolsView } from "./DevToolsView";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
let root: Root; let host: HTMLDivElement;
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks(); host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(createElement(DevToolsView, { onBack: vi.fn() })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === text)!;
async function input(text: string) {
  const node = host.querySelector<HTMLTextAreaElement>("textarea")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(node, text); node.dispatchEvent(new Event("input", { bubbles: true })); });
}
it("exposes tool and operation selection accessibly and formats without sending or copying", async () => {
  expect(host.querySelector('[aria-label="Developer tool"] [aria-pressed="true"]')?.textContent).toContain("JSON");
  await input('{"ok":true}'); await act(async () => button("Format JSON").click());
  expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Output"]')?.value).toBe('{\n  "ok": true\n}');
  expect(writeText).not.toHaveBeenCalled();
  await act(async () => button("minify").click()); expect(button("minify").getAttribute("aria-pressed")).toBe("true");
  await act(async () => button("Minify JSON").click());
  expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Output"]')?.value).toBe('{"ok":true}');
  await act(async () => button("Copy").click()); expect(writeText).toHaveBeenCalledWith('{"ok":true}');
});
it("announces invalid input and clears it without leaving stale output", async () => {
  await input("not json"); await act(async () => button("Format JSON").click());
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  await act(async () => button("Clear").click());
  expect(host.querySelector('[role="alert"]')).toBeNull(); expect(host.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("");
});
