// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));
vi.mock("@/components/Modal", () => ({ Modal: ({ children }: { children: ReactNode }) => createElement("div", {}, children) }));
vi.mock("./api", () => ({ getPrefs: vi.fn(), setPrefs: vi.fn(), testConnection: vi.fn() }));
vi.mock("@/toast", () => ({ toast: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
import { getPrefs, setPrefs, testConnection } from "./api";
import { TailscaleSettingsDialog } from "./TailscaleSettingsDialog";
import { toast } from "@/toast";
import { openUrl } from "@tauri-apps/plugin-opener";

let host: HTMLDivElement; let root: Root;
const close = vi.fn(); const saved = vi.fn();
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent === label)!;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks();
  vi.mocked(getPrefs).mockResolvedValue({ has_key: true, tailnet: "example.ts.net" });
  vi.mocked(setPrefs).mockResolvedValue(); vi.mocked(testConnection).mockResolvedValue(true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render() { await act(async () => root.render(createElement(TailscaleSettingsDialog, { onClose: close, onSaved: saved }))); }

it("uses shared theme controls and makes the test persistence explicit", async () => {
  await render();
  expect(host.querySelectorAll(".compact-control")).toHaveLength(2);
  // The page is never given the key back; an empty field keeps it.
  expect(host.querySelector<HTMLInputElement>('[type="password"]')?.value).toBe("");
  expect(host.querySelector<HTMLInputElement>('[type="password"]')?.placeholder).toContain("Set for this session");
  expect(button("Save & test")).toBeDefined();
  expect(button("Save").disabled).toBe(false);
  expect(host.textContent).toContain("stores these settings before checking API access");
  expect(host.textContent).toContain("in memory until you quit; it is never written to disk");
});

it("opens the admin console in the system browser itself, never in Glyph's window", async () => {
  vi.mocked(openUrl).mockResolvedValue();
  await render();
  const link = host.querySelector<HTMLAnchorElement>("a")!;
  expect(link.target).toBe("");
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  await act(async () => { link.dispatchEvent(click); });
  expect(click.defaultPrevented).toBe(true);
  expect(openUrl).toHaveBeenCalledWith("https://login.tailscale.com/admin/settings/keys");
  vi.mocked(openUrl).mockRejectedValueOnce(new Error("refused"));
  await act(async () => { link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
  expect(toast).toHaveBeenCalledWith({ title: "Could not open the Tailscale admin console", variant: "error" });
});

it("disables simultaneous save and test operations", async () => {
  let resolve!: (value: boolean) => void;
  vi.mocked(testConnection).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  await render();
  await act(async () => { button("Save & test").click(); button("Save").click(); });
  expect(setPrefs).toHaveBeenCalledOnce(); expect(button("Save").disabled).toBe(true);
  await act(async () => resolve(true)); expect(saved).toHaveBeenCalledOnce(); expect(close).not.toHaveBeenCalled();
});

it("handles settings-load errors without an unhandled rejection", async () => {
  vi.mocked(getPrefs).mockRejectedValueOnce(new Error("unavailable"));
  await render(); expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not load Tailscale settings" }));
  expect(host.querySelector<HTMLInputElement>("input")?.disabled).toBe(false);
});
