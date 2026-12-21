// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { COMPACT_WORKSPACE_QUERY, useCompactWorkspace } from "./useCompactWorkspace";

it("tracks the zoom-aware viewport breakpoint and removes its listener", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  let listener: (() => void) | undefined;
  const media = { matches: false, addEventListener: vi.fn((_event, callback) => { listener = callback; }), removeEventListener: vi.fn() };
  const match = vi.spyOn(window, "matchMedia").mockReturnValue(media as unknown as MediaQueryList);
  const host = document.createElement("div");
  const root = createRoot(host);
  function Harness() { return <output>{useCompactWorkspace() ? "compact" : "wide"}</output>; }
  try {
    await act(async () => root.render(<Harness />));
    expect(match).toHaveBeenCalledWith(COMPACT_WORKSPACE_QUERY);
    expect(host.textContent).toBe("wide");
    await act(async () => { media.matches = true; listener?.(); });
    expect(host.textContent).toBe("compact");
    await act(async () => { media.matches = false; listener?.(); });
    expect(host.textContent).toBe("wide");
  } finally {
    await act(async () => root.unmount());
    expect(media.removeEventListener).toHaveBeenCalledWith("change", listener);
    match.mockRestore();
  }
});
