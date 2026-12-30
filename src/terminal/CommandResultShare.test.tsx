// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/* Production Guard (Phase 10C, review M2): the only way a held command result
   joins the chat. The follow-up store and toasts are mocked. */
const fixtures = vi.hoisted(() => ({ held: true, shared: true }));
vi.mock("../ai/commandFollowup", () => ({
  useCommandResultHeld: () => fixtures.held,
  shareCommandResult: vi.fn(() => fixtures.shared),
}));
vi.mock("../toast", () => ({ toast: vi.fn() }));
import { shareCommandResult } from "../ai/commandFollowup";
import { toast } from "../toast";
import { CommandResultShare } from "./CommandResultShare";

let root: Root;
let container: HTMLDivElement;
const render = (messageId: string | undefined) =>
  act(async () => root.render(createElement(CommandResultShare, { sessionId: "chat", messageId })));
const share = () => [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Share with AI");

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.assign(fixtures, { held: true, shared: true });
  vi.mocked(shareCommandResult).mockClear(); vi.mocked(toast).mockClear();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

it("offers Share with AI only for a held result, and shares only on a click", async () => {
  await render("command-result-run-1");
  expect(share()).toBeDefined();
  expect(share()!.getAttribute("type")).toBe("button");
  expect(shareCommandResult).not.toHaveBeenCalled();
  await act(async () => share()!.click());
  expect(shareCommandResult).toHaveBeenCalledExactlyOnceWith("chat", "command-result-run-1");
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Output added to this chat" }));
});

it("shows nothing for a result that is not held, or has no id", async () => {
  fixtures.held = false;
  await render("command-result-run-1");
  expect(share()).toBeUndefined();
  fixtures.held = true;
  await render(undefined);
  expect(share()).toBeUndefined();
});

it("says so when the held output is gone", async () => {
  fixtures.shared = false;
  await render("command-result-run-1");
  await act(async () => share()!.click());
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "The output is no longer available" }));
});
