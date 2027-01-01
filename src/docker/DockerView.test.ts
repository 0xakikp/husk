// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./client", async (importOriginal) => ({ ...(await importOriginal<typeof import("./client")>()), checkDocker: vi.fn(), resolveDockerTarget: vi.fn(), listContainers: vi.fn(), listImages: vi.fn() }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
vi.mock("./DockerDetailPanel", () => ({ DockerDetailPanel: () => null }));
vi.mock("../components/Modal", () => ({ Modal: ({ children, headerActions }: { children: ReactNode; headerActions: ReactNode }) => createElement("div", {}, headerActions, children) }));
import { checkDocker, listContainers, listImages, resolveDockerTarget, type DockerTarget } from "./client";
const local: DockerTarget = { context: "default", host: "unix:///fixture/docker.sock" };
const prod: DockerTarget = { context: "prod", host: "ssh://deploy@prod.example.test" };
import { DockerView } from "./DockerView";
let container: HTMLDivElement; let root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  vi.mocked(checkDocker).mockReset().mockResolvedValue(true);
  vi.mocked(resolveDockerTarget).mockReset().mockResolvedValue(local);
  vi.mocked(listContainers).mockReset().mockResolvedValue([]); vi.mocked(listImages).mockReset().mockResolvedValue([]);
  vi.useFakeTimers(); container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });
const inspect = vi.fn();
async function render(active = true) { await act(async () => root.render(createElement(DockerView, { inline: true, active, onInspectResource: inspect }))); }
it("keeps local connection scope available without an expanded explanation", async () => {
  await render(false);
  const scope = container.querySelector("details");
  expect(scope?.open).toBe(false);
  expect(scope?.querySelector("summary")?.textContent).toBe("Docker context");
  expect(scope?.textContent).toContain("not the active SSH terminal");
  expect(scope?.textContent).toContain("daemon it uses may be remote");
  expect(checkDocker).not.toHaveBeenCalled();
});
it("names the context and endpoint it read, and hands each row over with them", async () => {
  vi.mocked(resolveDockerTarget).mockResolvedValue(prod);
  vi.mocked(listContainers).mockResolvedValue([{ id: "f".repeat(64), name: "api", image: "api:1", status: "Up", state: "running", ports: "" }]);
  inspect.mockClear(); await render();
  expect(listContainers).toHaveBeenCalledWith(prod);
  expect(listImages).toHaveBeenCalledWith(prod);
  const scope = container.querySelector("details")!;
  expect(scope.querySelector("summary")?.textContent).toBe("Docker context prod");
  expect(scope.textContent).toContain("ssh://deploy@prod.example.test");
  await act(async () => [...container.querySelectorAll("button")].find((node) => node.textContent?.includes("api:1"))!.click());
  expect(inspect).toHaveBeenCalledExactlyOnceWith({ kind: "container", id: "f".repeat(64), name: "api", target: prod });
});
it("asks a daemon that may be another machine a quarter as often, and this computer's engine every 5 s", async () => {
  await render(); await act(async () => vi.advanceTimersByTimeAsync(20000));
  expect(listContainers).toHaveBeenCalledTimes(5);
  await render(false); vi.mocked(listContainers).mockClear(); vi.mocked(resolveDockerTarget).mockResolvedValue(prod);
  await render(); await act(async () => vi.advanceTimersByTimeAsync(20000));
  expect(listContainers).toHaveBeenCalledTimes(2);
});
it("does not poll hidden panels or a hidden window", async () => {
  await render(false); await act(async () => vi.advanceTimersByTimeAsync(15000)); expect(checkDocker).not.toHaveBeenCalled();
  await render(); expect(checkDocker).toHaveBeenCalledTimes(1);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  await act(async () => vi.advanceTimersByTimeAsync(15000)); expect(checkDocker).toHaveBeenCalledTimes(1);
});
it("does not overlap refreshes or accept a hidden panel's late response", async () => {
  let resolve!: (value: boolean) => void;
  vi.mocked(checkDocker).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  await render(); await act(async () => vi.advanceTimersByTimeAsync(15000)); expect(checkDocker).toHaveBeenCalledTimes(1);
  await render(false); await act(async () => resolve(true)); expect(listContainers).not.toHaveBeenCalled();
  await render(); expect(listContainers).toHaveBeenCalledTimes(1);
});
it("shows failed refresh as an error rather than swallowing it", async () => {
  vi.mocked(listContainers).mockRejectedValueOnce(new Error("daemon disconnected")); await render();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("daemon disconnected");
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Refresh"]')!.click());
  expect(container.querySelector('[role="alert"]')).toBeNull();
});
it("waits for all native refresh calls even after one fails", async () => {
  let resolve!: (value: []) => void;
  vi.mocked(listContainers).mockRejectedValueOnce(new Error("containers failed"));
  vi.mocked(listImages).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  await render(); await act(async () => vi.advanceTimersByTimeAsync(15000));
  expect(checkDocker).toHaveBeenCalledTimes(1);
  await act(async () => resolve([]));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("containers failed");
});
it("explains an unreachable daemon without empty lists and keeps the raw error in details", async () => {
  vi.mocked(listContainers).mockRejectedValueOnce(new Error("dial unix /fixture/docker.sock: no such file")); await render();
  const alert = container.querySelector('[role="alert"]')!;
  expect(alert.textContent).toContain("Docker is not responding");
  expect(alert.querySelector("details pre")?.textContent).toContain("/fixture/docker.sock");
  expect(container.textContent).not.toContain("No containers");
  expect(container.textContent).not.toContain("stale");
});
