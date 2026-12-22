import { describe, expect, it } from "vitest";
import { enterFocus, leaveFocus } from "./focusMode";

const leaf = (id: number) => ({ kind: "leaf" as const, id });
const split = { kind: "split" as const, id: 9, dir: "row" as const, ratio: 0.5, a: leaf(1), b: leaf(2) };

describe("Focus mode", () => {
  it("maximizes only a split tab that is not already maximized and remembers the sidebar", () => {
    expect(enterFocus({ id: 1, root: leaf(1), focused: 1 }, true)).toEqual({ restore: { sidebar: true, maximizedTab: null }, maximize: null });
    const tab = { id: 4, root: split, focused: 2 };
    expect(enterFocus(tab, false)).toEqual({ restore: { sidebar: false, maximizedTab: 4 }, maximize: tab });
    expect(enterFocus({ ...tab, maximized: true }, true).maximize).toBeNull();
    expect(enterFocus(undefined, true).maximize).toBeNull();
  });

  it("restores exactly what Focus changed", () => {
    const maximized = { id: 4, root: split, focused: 2, maximized: true };
    expect(leaveFocus({ sidebar: true, maximizedTab: 4 }, [maximized])).toEqual({ unmaximize: maximized, reopenSidebar: true });
    // The user already restored the panes, or closed the tab: nothing to undo.
    expect(leaveFocus({ sidebar: false, maximizedTab: 4 }, [{ ...maximized, maximized: false }])).toEqual({ unmaximize: null, reopenSidebar: false });
    expect(leaveFocus({ sidebar: true, maximizedTab: 4 }, []).unmaximize).toBeNull();
    // A maximize the user made themselves is left alone.
    expect(leaveFocus({ sidebar: false, maximizedTab: null }, [maximized]).unmaximize).toBeNull();
    expect(leaveFocus(null, [maximized])).toEqual({ unmaximize: null, reopenSidebar: false });
  });
});
