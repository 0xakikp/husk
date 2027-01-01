import { describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ mac: true }));
vi.mock("@/lib/platform", () => ({ get IS_MAC() { return platform.mac; } }));

import { commandCenterShortcut, historyShortcut } from "./menuShortcuts";

describe("the chords the context menus show beside Command Center and Recall", () => {
  it("writes the Command Center chord as the chrome does on each platform", () => {
    platform.mac = true;
    expect(commandCenterShortcut()).toEqual({ label: "⌘K", aria: "Meta+K" });
    platform.mac = false;
    expect(commandCenterShortcut()).toEqual({ label: "Ctrl+K", aria: "Control+K" });
    expect(commandCenterShortcut(true).label).toBe("⌘K");
  });

  it("keeps Recall on Ctrl+R everywhere, as the terminal binds it", () => {
    for (const mac of [true, false]) {
      platform.mac = mac;
      expect(historyShortcut()).toEqual({ label: "Ctrl+R", aria: "Control+R" });
    }
  });
});
