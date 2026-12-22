// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";

const KEY = "husk:clipboard-history";
const FAKE_TOKEN = "ghp_" + "C".repeat(36);
let root: Root;
let host: HTMLDivElement;

async function mount(saved: unknown[]) {
  localStorage.setItem(KEY, JSON.stringify(saved));
  const { vi } = await import("vitest");
  vi.resetModules();
  const { ClipboardPrivacySettings } = await import("./ClipboardPrivacySettings");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ClipboardPrivacySettings />));
}
const button = (text: string) => [...host.querySelectorAll("button")].find(b => b.textContent === text)!;

beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); localStorage.clear(); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("shows saved secrets masked, and removes only after the user asks", async () => {
  await mount([{ id: "a", text: "npm test", createdAt: 2 }, { id: "b", text: `export TOKEN=${FAKE_TOKEN}`, createdAt: 1 }]);
  expect(host.textContent).toContain("1 stored item looks like a key, token or password");
  expect(host.textContent).not.toContain(FAKE_TOKEN);
  await act(async () => button("Review").click());
  const listed = host.querySelector('[aria-label="Clipboard items that look sensitive"]')!;
  expect(listed.textContent).toContain("expo••••••••");
  expect(listed.textContent).not.toContain(FAKE_TOKEN);
  // Nothing has been removed by opening the review.
  expect(JSON.parse(localStorage.getItem(KEY)!)).toHaveLength(2);
  await act(async () => button("Remove all listed").click());
  expect(JSON.parse(localStorage.getItem(KEY)!).map((c: { id: string }) => c.id)).toEqual(["a"]);
  expect(host.textContent).toContain("Removed 1 item.");
});

it("clears history only after confirmation", async () => {
  await mount([{ id: "a", text: "npm test", createdAt: 2 }]);
  expect(host.textContent).toContain("1 item saved on this device.");
  await act(async () => button("Clear clipboard history").click());
  expect(localStorage.getItem(KEY)).not.toBeNull();
  await act(async () => button("Confirm clear history").click());
  expect(localStorage.getItem(KEY)).toBeNull();
});
