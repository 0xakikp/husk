// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));
vi.mock("./api", () => ({ listDevices: vi.fn() }));
vi.mock("./TailscaleSettingsDialog", () => ({ TailscaleSettingsDialog: () => null }));
vi.mock("@/toast", () => ({ toast: vi.fn() }));
import { listDevices, type TailscaleDevice } from "./api";
import { TailscaleView } from "./TailscaleView";

let host: HTMLDivElement;
let root: Root;
const connect = vi.fn();
const device = (overrides: Partial<TailscaleDevice> = {}): TailscaleDevice => ({ id: "one", name: "production-customer-notifications-worker", ipv4: "100.64.10.2", ipv6: "fd7a:115c:a1e0:ab12:4843:cd96:625d:0fe2", os: "linux", online: true, user: "platform", tags: ["tag:production-customer-notifications"], ssh_enabled: true, last_seen: "2026-12-21T08:00:00Z", ...overrides });
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks();
  vi.mocked(listDevices).mockResolvedValue([device()]);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render(strict = false) { const view = createElement(TailscaleView, { inline: true, onConnect: connect }); await act(async () => root.render(strict ? createElement(StrictMode, {}, view) : view)); }
async function openDevice() { await act(async () => host.querySelector<HTMLButtonElement>(".tailscale-device-row")!.click()); }

it("renders real keyboard-operable buttons without dimming offline device text", async () => {
  vi.mocked(listDevices).mockResolvedValue([device({ online: false })]);
  await render();
  const row = host.querySelector<HTMLButtonElement>(".tailscale-device-row")!;
  expect(row.tagName).toBe("BUTTON");
  expect(row.getAttribute("aria-label")).toContain("offline");
  expect(row.className).not.toContain("opacity");
  expect(row.textContent).toContain("Offline");
  await openDevice();
  expect(host.querySelector<HTMLButtonElement>(".tailscale-stage")?.disabled).toBe(true);
  expect(connect).not.toHaveBeenCalled();
});

it("keeps IPv6 addresses and tags complete in detail facts", async () => {
  await render(); await openDevice();
  const value = [...host.querySelectorAll("dt")].find((node) => node.textContent === "IPv6")!.nextElementSibling!;
  expect(value.tagName).toBe("DD"); expect(value.textContent).toBe(device().ipv6);
  expect(value.className).not.toMatch(/truncate|ellipsis/);
  expect(value.getAttribute("data-code")).toBe("true");
  await act(async () => host.querySelector<HTMLButtonElement>(".tailscale-stage")!.click());
  expect(connect).toHaveBeenCalledExactlyOnceWith(device());
});

it("refreshes an open device detail so stale online state cannot keep SSH enabled", async () => {
  await render(); await openDevice();
  vi.mocked(listDevices).mockResolvedValueOnce([device({ online: false })]);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Refresh Tailscale"]')!.click());
  expect(host.querySelector<HTMLButtonElement>(".tailscale-stage")?.disabled).toBe(true);
  expect(host.textContent).toContain("Offline");
});

it("does not show an empty-state message while first loading devices", async () => {
  let resolve!: (value: TailscaleDevice[]) => void;
  vi.mocked(listDevices).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await render(); expect(host.textContent).toContain("Loading devices"); expect(host.textContent).not.toContain("No devices found");
  await act(async () => resolve([device()]));
  expect(host.querySelector(".tailscale-device-row")).not.toBeNull();
});

it("handles strict effect remounts without stranding the loading state", async () => {
  await render(true);
  expect(host.querySelector(".tailscale-device-row")).not.toBeNull();
  expect(host.querySelector('[aria-busy="true"]')).toBeNull();
});

it("presents a missing API key as setup, not as an error", async () => {
  vi.mocked(listDevices).mockRejectedValue(new Error("Tailscale not configured. Add API key in settings."));
  await render();
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Tailscale is not set up");
  expect(host.querySelector('[aria-label="Search Tailscale devices"]')).toBeNull();
});
