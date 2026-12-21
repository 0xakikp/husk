// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ copy: vi.fn(), deleteClip: vi.fn(), deleteSession: vi.fn(), select: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: mocks.copy }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
vi.mock("../settings/preferences", () => ({ getPrefs: () => ({ fontFamily: "Iosevka" }) }));
vi.mock("../clipboard/store", () => ({
  useClipHistory: () => [{ id: "clip", text: "Sample clipboard entry", createdAt: 1 }],
  deleteClip: mocks.deleteClip,
  clearClips: vi.fn(),
}));
vi.mock("./sessionStore", () => ({
  useSessions: () => [{ id: "chat", name: "Sample conversation", updatedAt: 1, messages: [] }],
  deleteSession: mocks.deleteSession,
  setActiveSessionId: mocks.select,
  isTabSessionId: () => false,
}));

import { ClipboardPanel } from "../clipboard/ClipboardPanel";
import { AiSessionsPanel } from "./AiSessionsPanel";

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  mocks.copy.mockResolvedValue(undefined);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

function action(label: string) {
  const button = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  expect(button, label).not.toBeNull();
  expect(button.tabIndex).toBe(0);
  expect(button.querySelector("svg")?.getAttribute("width")).toBe("16");
  return button;
}

it("makes clipboard deletion a separate native action without copying or closing the entry", async () => {
  const close = vi.fn();
  await act(async () => root.render(<ClipboardPanel onClose={close} />));
  expect(document.querySelector("button button, button [role='button']")).toBeNull();
  const remove = action("Delete clipboard item"); remove.focus();
  expect(document.activeElement).toBe(remove);
  await act(async () => remove.click());
  expect(mocks.deleteClip).toHaveBeenCalledWith("clip");
  expect(mocks.copy).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
  await act(async () => document.querySelector<HTMLButtonElement>(".husk-popover-select")!.click());
  expect(mocks.copy).toHaveBeenCalledWith("Sample clipboard entry"); expect(close).toHaveBeenCalledOnce();
  action("Close");
});

it("keeps session deletion keyboard reachable and confirmation separate from selecting the session", async () => {
  const close = vi.fn();
  await act(async () => root.render(<AiSessionsPanel open onClose={close} />));
  expect(document.querySelector("button button, button [role='button']")).toBeNull();
  await act(async () => action("Delete session").click());
  expect(mocks.select).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
  const confirmation = document.querySelector<HTMLButtonElement>(".husk-popover-delete-confirm button")!;
  expect(confirmation.closest(".husk-popover-select")).toBeNull();
  expect(confirmation.tabIndex).toBe(0);
  await act(async () => confirmation.click());
  expect(mocks.deleteSession).toHaveBeenCalledWith("chat");
  expect(mocks.select).not.toHaveBeenCalled();
  await act(async () => document.querySelector<HTMLButtonElement>(".husk-popover-select")!.click());
  expect(mocks.select).toHaveBeenCalledWith("chat"); expect(close).toHaveBeenCalledOnce();
  action("Close");
});
