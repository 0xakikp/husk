import { expect, it, vi } from "vitest";
import { askAboutFocusedTerminal, focusComposer, openComposer, registerComposerFocus, registerComposerOpen } from "./bubbleStore";

it("passes attach requests to registered composers and never sends", () => {
  const open = vi.fn();
  const stop = registerComposerOpen(open);
  openComposer("Explain");
  askAboutFocusedTerminal();
  expect(open.mock.calls).toEqual([["Explain", undefined], [undefined, { attachTerminal: true }]]);
  stop();
  askAboutFocusedTerminal();
  expect(open).toHaveBeenCalledTimes(2);
});

it("passes focus requests to registered composers until they unregister", () => {
  const focus = vi.fn();
  const stop = registerComposerFocus(focus);
  focusComposer();
  expect(focus).toHaveBeenCalledOnce();
  stop();
  focusComposer();
  expect(focus).toHaveBeenCalledOnce();
});
