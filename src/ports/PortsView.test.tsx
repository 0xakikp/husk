// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./api", () => ({ listPorts: vi.fn(), stopPortProcess: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn(async () => {}) }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
import { PortsView } from "./PortsView";
import { listPorts, stopPortProcess } from "./api";
let root: Root; let host: HTMLDivElement;
const stage = vi.fn(); const openBrowser = vi.fn();
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks();
  vi.mocked(listPorts).mockResolvedValue([{ port: 3000, pid: 42, command: "node", address: "127.0.0.1" }]);
  vi.mocked(stopPortProcess).mockResolvedValue(undefined);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(createElement(PortsView, { onBack: vi.fn(), onTypeCommand: stage, onOpenBrowser: openBrowser })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === text)!;
async function expand() { await act(async () => host.querySelector<HTMLButtonElement>(".ports-listener-toggle")!.click()); }
it("reports expanded state and keeps opening and staging explicit", async () => {
  expect(host.querySelector(".ports-listener-toggle")?.getAttribute("aria-expanded")).toBe("false");
  await expand(); expect(host.querySelector(".ports-listener-toggle")?.getAttribute("aria-expanded")).toBe("true");
  expect(stage).not.toHaveBeenCalled(); expect(openBrowser).not.toHaveBeenCalled(); expect(stopPortProcess).not.toHaveBeenCalled();
  await act(async () => button("Open").click()); expect(openBrowser).toHaveBeenCalledWith("http://localhost:3000");
  await act(async () => button("Stage curl").click()); expect(stage).toHaveBeenCalledWith("curl -I http://localhost:3000");
});
it("focuses cancellation and restores focus on Escape without stopping a process", async () => {
  await expand(); await act(async () => button("Stop").click());
  expect(document.activeElement).toBe(button("Cancel"));
  await act(async () => button("Cancel").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(host.querySelector(".ports-confirm")).toBeNull(); expect(document.activeElement).toBe(button("Stop"));
  expect(stopPortProcess).not.toHaveBeenCalled();
});
it("requires explicit confirmation and cancels delayed refresh when leaving", async () => {
  vi.useFakeTimers(); await expand(); await act(async () => button("Stop").click());
  await act(async () => button("Stop process").click()); expect(stopPortProcess).toHaveBeenCalledWith(42, 3000);
  await act(async () => root.render(null)); await act(async () => vi.advanceTimersByTime(500));
  expect(listPorts).toHaveBeenCalledTimes(1);
});
