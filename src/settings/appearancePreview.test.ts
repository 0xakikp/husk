import { afterEach, expect, it, vi } from "vitest";
import { getPrefs, setPrefs } from "./preferences";
import { getEffectivePrefs, hasWindowPreview, setWindowPreview, subscribeEffectivePrefs } from "./appearancePreview";

afterEach(() => setWindowPreview(null));

it("overlays only window-level keys and never writes preferences", () => {
  const saved = getPrefs();
  setWindowPreview({ theme: "light", interfaceDensity: "compact", ...({ terminalFontSize: 30 } as object) });
  expect(getEffectivePrefs()).toMatchObject({ theme: "light", interfaceDensity: "compact", terminalFontSize: saved.terminalFontSize });
  expect(getPrefs()).toBe(saved);
  expect(hasWindowPreview()).toBe(true);
  setWindowPreview(null);
  expect(getEffectivePrefs()).toBe(getPrefs());
});

it("keeps the preview over newly saved preferences and notifies subscribers", () => {
  const listener = vi.fn();
  const stop = subscribeEffectivePrefs(listener);
  setWindowPreview({ accentColor: "#ff0000" });
  setPrefs({ vimMode: !getPrefs().vimMode });
  expect(getEffectivePrefs()).toMatchObject({ accentColor: "#ff0000", vimMode: getPrefs().vimMode });
  expect(listener).toHaveBeenCalledTimes(2);
  stop();
  setPrefs({ vimMode: !getPrefs().vimMode });
});
