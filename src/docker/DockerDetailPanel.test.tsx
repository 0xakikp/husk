// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));
vi.mock("./client", () => ({ describeContainer: vi.fn(), getContainerStats: vi.fn(), describeImage: vi.fn(), startContainer: vi.fn(), stopContainer: vi.fn(), removeContainer: vi.fn() }));
vi.mock("../tools-hub/stageLocalToolCommand", () => ({ stageLocalToolCommandWithNotice: vi.fn() }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
import * as client from "./client";
import { DockerDetailPanel } from "./DockerDetailPanel";
import { toast } from "../toast";

let host: HTMLDivElement;
let root: Root;
const close = vi.fn();
const detail = (id = "first"): client.DockerContainerDetail => ({ id, name: `service-${id}`, image: "registry.example.test/production/customer-notifications:release-with-long-name", imageId: "sha256:1234", state: "exited", status: "exited", created: "", started: "", finished: "", command: "node /app/customer-notifications/server.js --production", entrypoint: "docker-entrypoint.sh", env: [], labels: { "app.kubernetes.io/name": "customer-notifications" }, ports: [], mounts: [], networks: ["production-network"], ip: "172.18.0.2", restartPolicy: "unless-stopped", logs: "first line\n  keep indentation <literal>\n", inspect: "{\n  \"Name\": \"service\"\n}" });
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  vi.mocked(client.describeContainer).mockImplementation(async (id) => detail(id));
  vi.mocked(client.getContainerStats).mockResolvedValue(null);
  vi.mocked(client.removeContainer).mockResolvedValue("");
  vi.mocked(client.startContainer).mockResolvedValue("");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === text)!;
async function render(id = "first") { await act(async () => root.render(createElement(DockerDetailPanel, { selection: { kind: "container", id }, onClose: close }))); }
async function click(text: string) { await act(async () => button(text).click()); }

it("keeps long diagnostic values in semantic, selectable facts without truncation", async () => {
  await render();
  const image = [...host.querySelectorAll("dt")].find((node) => node.textContent === "Image")!.nextElementSibling!;
  expect(image.tagName).toBe("DD");
  expect(image.textContent).toBe(detail().image);
  expect(image.className).not.toMatch(/truncate|ellipsis/);
  expect(image.getAttribute("data-code")).toBe("true");
});

it("marks selected sections and preserves keyboard-scrollable raw logs", async () => {
  await render(); await click("Logs");
  expect(button("Logs").getAttribute("aria-pressed")).toBe("true");
  expect(button("Overview").getAttribute("aria-pressed")).toBe("false");
  const logs = host.querySelector("pre")!;
  expect(logs.textContent).toBe(detail().logs);
  expect(logs.tabIndex).toBe(0);
});

it("requires confirmation before removing a container and supports cancellation", async () => {
  await render(); await click("Remove");
  expect(client.removeContainer).not.toHaveBeenCalled();
  expect(host.querySelector('[aria-label="Confirm container removal"]')?.textContent).toContain("service-first");
  await click("Cancel");
  expect(client.removeContainer).not.toHaveBeenCalled();
  await click("Remove"); await click("Remove container");
  expect(client.removeContainer).toHaveBeenCalledExactlyOnceWith("first");
  expect(close).toHaveBeenCalledOnce();
});

it("reports failed native actions without closing the inspector", async () => {
  vi.mocked(client.removeContainer).mockRejectedValueOnce(new Error("permission denied"));
  await render(); await click("Remove"); await click("Remove container");
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Docker action failed", message: "permission denied" }));
  expect(close).not.toHaveBeenCalled();
});

it("does not let a late previous resource response replace the selected container", async () => {
  let resolve!: (value: client.DockerContainerDetail) => void;
  vi.mocked(client.describeContainer).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await render("old");
  expect(button("Start").disabled).toBe(true);
  await render("current");
  await act(async () => resolve(detail("old")));
  expect(host.textContent).toContain("service-current");
  expect(host.textContent).not.toContain("service-old");
  await click("Start");
  expect(client.startContainer).toHaveBeenCalledWith("current");
});

it("prevents duplicate operations while an action is pending", async () => {
  let resolve!: (value: string) => void;
  vi.mocked(client.startContainer).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await render();
  await act(async () => { button("Start").click(); button("Start").click(); });
  expect(client.startContainer).toHaveBeenCalledOnce();
  expect(button("Remove").disabled).toBe(true);
  await act(async () => resolve(""));
  expect(button("Remove").disabled).toBe(false);
});
