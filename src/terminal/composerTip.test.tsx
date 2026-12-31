// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComposerTip } from "./composerTip";

let root: Root; let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

it("works without the app's provider and leaves the control's name and click alone", async () => {
  const onClick = vi.fn();
  // The detached chat window mounts outside the app's TooltipProvider.
  await act(async () => root.render(<ComposerTip label="Attach file"><button type="button" aria-label="Attach file" onClick={onClick}>+</button></ComposerTip>));
  const button = container.querySelector("button")!;
  expect(button.getAttribute("aria-label")).toBe("Attach file");
  expect(button.hasAttribute("title")).toBe(false);
  await act(async () => button.click());
  expect(onClick).toHaveBeenCalledTimes(1);
});
