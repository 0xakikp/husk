import { expect, it, vi } from "vitest";
import { askAboutFocusedTerminal, openComposer, registerComposerOpen } from "./bubbleStore";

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
