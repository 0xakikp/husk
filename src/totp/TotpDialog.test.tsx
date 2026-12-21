// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./store", () => ({ loadAccounts: () => [{ id: "demo", label: "Demo", issuer: "Test", secret: "fixture", order: 0 }], saveAccounts: vi.fn(), newAccountId: () => "new", reorderAccounts: (list: unknown) => list }));
vi.mock("./totp", () => ({ generateCode: () => ({ code: "123456", remaining: 20 }), generateQrDataUrl: vi.fn(), parseSecretInput: vi.fn(), parseTotpUri: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@/fs", () => ({ readFileBase64: vi.fn() }));
vi.mock("@/toast", () => ({ toast: vi.fn() }));
import { TotpDialog } from "./TotpDialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { generateQrDataUrl } from "./totp";
import { saveAccounts } from "./store";
import { toast } from "@/toast";
let root: Root; let host: HTMLDivElement;
const close = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks();
  vi.mocked(writeText).mockResolvedValue(undefined); vi.mocked(generateQrDataUrl).mockResolvedValue("data:image/png;base64,fixture");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); document.body.style.pointerEvents = ""; });
async function render(variant: "modal" | "dropdown" = "modal") { await act(async () => root.render(createElement(TotpDialog, { onClose: close, variant }))); }
const search = () => document.querySelector<HTMLInputElement>('[aria-label="Search 2FA accounts"]')!;
const named = (name: string) => document.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!;
const textButton = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent === text)!;
async function key(node: HTMLElement, key: string) { await act(async () => node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))); }
async function change(node: HTMLInputElement, value: string) { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(node, value); node.dispatchEvent(new Event("input", { bubbles: true })); }); }
it.each(["modal", "dropdown"] as const)("focuses search and supports selection/copy in the %s layout", async (variant) => {
  await render(variant); expect(document.activeElement).toBe(search());
  await key(search(), "ArrowDown"); expect(document.querySelector(".totp-item-selected")).not.toBeNull();
  await key(search(), "Enter"); expect(writeText).toHaveBeenCalledWith("123456");
  await key(search(), "Escape"); expect(close).toHaveBeenCalledTimes(1);
});
it("gives icon-only account and toolbar controls readable glyphs with explicit action geometry", async () => {
  await render();
  for (const label of ["Edit Demo label", "Show QR code for Demo", "Rename Demo", "Remove Demo", "Import accounts", "Export accounts"]) {
    const action = named(label);
    expect(action.classList.contains("totp-icon-action")).toBe(true);
    expect(action.querySelector("svg")?.getAttribute("width")).toBe("16");
    expect(action.querySelector("svg")?.getAttribute("height")).toBe("16");
  }
  await change(search(), "demo");
  expect(named("Clear search").classList.contains("totp-icon-action")).toBe(true);
});
it("does not intercept Enter while editing a label and Escape cancels edits", async () => {
  await render("dropdown"); await act(async () => named("Rename Demo").click());
  const input = document.querySelector<HTMLInputElement>('[aria-label="Account label"]')!;
  await change(input, "Renamed"); await key(input, "Enter");
  expect(saveAccounts).toHaveBeenLastCalledWith([expect.objectContaining({ label: "Renamed" })]); expect(writeText).not.toHaveBeenCalled();
  await act(async () => named("Rename Renamed").click());
  const renamed = document.querySelector<HTMLInputElement>('[aria-label="Account label"]')!;
  await change(renamed, "Cancelled"); await key(renamed, "Escape");
  expect(saveAccounts).toHaveBeenLastCalledWith([expect.objectContaining({ label: "Renamed" })]); expect(close).not.toHaveBeenCalled();
});
it("does not hijack button Enter or account form fields", async () => {
  await render("dropdown");
  await key(named("Import accounts"), "Enter"); expect(writeText).not.toHaveBeenCalled();
  await act(async () => textButton("Add accountsecret").click());
  const input = document.querySelector<HTMLInputElement>('.totp-add input')!;
  await change(input, "New label"); await key(input, "Enter"); expect(writeText).not.toHaveBeenCalled();
});
it("reports clipboard failure rather than claiming the code was copied", async () => {
  vi.mocked(writeText).mockRejectedValueOnce(new Error("clipboard unavailable")); await render();
  await act(async () => named("Copy code for Demo").click());
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not copy code", variant: "error" }));
  expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
});
it("shows a private, keyboard-closeable QR error without dismissing the account list", async () => {
  vi.mocked(generateQrDataUrl).mockRejectedValueOnce(new Error("unavailable")); await render();
  await act(async () => named("Show QR code for Demo").click());
  expect(document.querySelector('.totp-qr-dialog [role="alert"]')?.textContent).toContain("Could not display");
  expect(document.querySelector(".totp-qr-note")?.textContent).toContain("sign-in secret");
  await key(textButton("Close"), "Escape"); expect(document.querySelector(".totp-qr-dialog")).toBeNull(); expect(close).not.toHaveBeenCalled();
});
it("uses a keyboard-closeable context menu without closing the authenticator", async () => {
  await render();
  await act(async () => document.querySelector(".totp-item")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 300, clientY: 300 })));
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  expect(menu.textContent).toContain("Copy code");
  await key(menu, "Escape");
  expect(document.querySelector('[role="menu"]')).toBeNull(); expect(close).not.toHaveBeenCalled();
});
