// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));
vi.mock("./client", async (importOriginal) => ({ ...(await importOriginal<typeof import("./client")>()), describeContainer: vi.fn(), getContainerStats: vi.fn(), describeImage: vi.fn(), runContainerAction: vi.fn() }));
vi.mock("../guard/assignments", () => ({ useProtectionAssignments: vi.fn(() => []) }));
vi.mock("../tools-hub/stageLocalToolCommand", () => ({ stageLocalToolCommandWithNotice: vi.fn() }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
import * as client from "./client";
import { DockerDetailPanel } from "./DockerDetailPanel";
import { toast } from "../toast";
import { useProtectionAssignments } from "../guard/assignments";
import { stageLocalToolCommandWithNotice } from "../tools-hub/stageLocalToolCommand";

let host: HTMLDivElement;
let root: Root;
const close = vi.fn();
const local: client.DockerTarget = { context: "default", host: "unix:///fixture/docker.sock" };
const prod: client.DockerTarget = { context: "prod", host: "ssh://deploy@prod.example.test" };
const full = (id: string) => id.padEnd(64, "0");
const detail = (id = "first", state = "exited"): client.DockerContainerDetail => ({ id: full(id), name: `service-${id}`, image: "registry.example.test/production/customer-notifications:release-with-long-name", imageId: "sha256:1234", state, status: state, created: "", started: "", finished: "", command: "node /app/customer-notifications/server.js --production", entrypoint: "docker-entrypoint.sh", env: [], labels: { "app.kubernetes.io/name": "customer-notifications" }, ports: [], mounts: [], networks: ["production-network"], ip: "172.18.0.2", restartPolicy: "unless-stopped", logs: "first line\n  keep indentation <literal>\n", inspect: "{\n  \"Name\": \"service\"\n}" });
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  vi.mocked(client.describeContainer).mockImplementation(async (_target, id) => detail(id));
  vi.mocked(client.getContainerStats).mockResolvedValue(null);
  vi.mocked(client.runContainerAction).mockResolvedValue();
  vi.mocked(useProtectionAssignments).mockReturnValue([]);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === text)!;
async function render(id = "first", target = local) { await act(async () => root.render(createElement(DockerDetailPanel, { selection: { kind: "container", id, target }, onClose: close }))); }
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
  expect(client.runContainerAction).not.toHaveBeenCalled();
  expect(host.querySelector('[aria-label="Confirm remove"]')?.textContent).toContain("service-first");
  await click("Cancel");
  expect(client.runContainerAction).not.toHaveBeenCalled();
  await click("Remove"); await click("Remove container");
  expect(client.runContainerAction).toHaveBeenCalledExactlyOnceWith(local, full("first"), "remove");
  expect(close).toHaveBeenCalledOnce();
});

it("asks before starting or stopping too, naming the daemon the action reaches and its Guard level", async () => {
  vi.mocked(client.describeContainer).mockImplementation(async (_target, id) => detail(id, "running"));
  await render("first", prod);
  expect(host.querySelector(".docker-target")?.textContent).toBe("Context prod · ssh://deploy@prod.example.test");
  await click("Stop");
  expect(client.runContainerAction).not.toHaveBeenCalled();
  const ask = host.querySelector('[aria-label="Confirm stop"]')!;
  expect(ask.textContent).toContain("Stop service-first on Docker context prod at ssh://deploy@prod.example.test?");
  // Unassigned, and not this computer's engine: unknown infrastructure.
  expect(ask.textContent).toContain("Reviewed execution");
  await click("Stop container");
  expect(client.runContainerAction).toHaveBeenCalledExactlyOnceWith(prod, full("first"), "stop");
});

it("shows an assigned level for the context, and none for this computer's engine", async () => {
  vi.mocked(useProtectionAssignments).mockReturnValue([{ kind: "other", scope: "docker-context", value: "prod", level: "protected" }]);
  await render("first", prod); await click("Start");
  expect(host.querySelector('[aria-label="Confirm start"]')?.textContent).toContain("Production protected");
  await click("Cancel");
  await render("second", local); await click("Start");
  const ask = host.querySelector('[aria-label="Confirm start"]')!;
  expect(ask.textContent).toContain("(this computer’s engine)");
  expect(ask.querySelector(".guard-level")).toBeNull();
});

it("stages commands that name the context the container was listed from", async () => {
  await render("first", prod); await click("Stage logs");
  expect(stageLocalToolCommandWithNotice).toHaveBeenCalledWith("docker --context prod logs --tail 500 -f 'service-first'");
});

it("reports a refused or failed action, reloads what it shows, and keeps the inspector open", async () => {
  vi.mocked(client.runContainerAction).mockRejectedValueOnce(new Error("Docker context prod now points at ssh://deploy@other.example.test, not ssh://deploy@prod.example.test. Nothing ran."));
  await render("first", prod); await click("Remove"); await click("Remove container");
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Docker action failed", message: expect.stringContaining("Nothing ran.") }));
  expect(close).not.toHaveBeenCalled();
  expect(client.describeContainer).toHaveBeenCalledTimes(2);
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
  await click("Start"); await click("Start container");
  expect(client.runContainerAction).toHaveBeenCalledWith(local, full("current"), "start");
});

it("treats the same ID on another daemon as another container", async () => {
  await render("first", local);
  await render("first", prod);
  expect(client.describeContainer).toHaveBeenLastCalledWith(prod, "first");
  expect(host.querySelector(".docker-target")?.textContent).toContain("prod");
});

it("prevents duplicate operations while an action is pending", async () => {
  let resolve!: () => void;
  vi.mocked(client.runContainerAction).mockImplementationOnce(() => new Promise<void>((done) => { resolve = done; }));
  await render(); await click("Start");
  await act(async () => { button("Start container").click(); button("Starting…")?.click(); });
  expect(client.runContainerAction).toHaveBeenCalledOnce();
  expect(button("Remove").disabled).toBe(true);
  await act(async () => resolve());
  expect(button("Remove").disabled).toBe(false);
});
