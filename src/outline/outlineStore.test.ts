// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  OUTLINE_DEFAULT_WIDTH, OUTLINE_MAX_WIDTH, OUTLINE_MIN_WIDTH, clampOutlineWidth, closeSessionOutline, getSessionOutline,
  outlineLayout, outlinePlacement, reportSessionOutlinePlacement, resetSessionOutlineForTests, setSessionOutlineView, setSessionOutlineWidth,
  showSessionOutline, showSessionOutlineView, takeSessionOutlineRequest, toggleSessionOutline,
} from "./outlineStore";

const base = { open: true, focusMode: false, composerOpen: false, composerDock: "right" as const, frameWidth: 1200, outlineWidth: 288 };

beforeEach(() => { localStorage.clear(); resetSessionOutlineForTests(); });
afterEach(() => { localStorage.clear(); resetSessionOutlineForTests(); });

describe("where the outline goes", () => {
  it("stands beside the terminal when there is room", () => {
    expect(outlinePlacement(base)).toBe("shown");
  });

  it("never shares the right column with a right-docked Ask Glyph chat", () => {
    expect(outlinePlacement({ ...base, composerOpen: true, composerDock: "right" })).toBe("yield");
  });

  it("stands right of a left-docked chat while both leave the terminal its minimum", () => {
    // 288 outline + 280 chat minimum + 8 gap + 480 terminal minimum, then narrower down to 240.
    const left = { ...base, composerOpen: true, composerDock: "left" as const };
    expect(outlineLayout({ ...left, frameWidth: 1056 })).toEqual({ placement: "shown", width: 288, maxWidth: 288 });
    expect(outlineLayout({ ...left, frameWidth: 1055 })).toEqual({ placement: "shown", width: 287, maxWidth: 287 });
    expect(outlineLayout({ ...left, frameWidth: 1008 })).toEqual({ placement: "shown", width: OUTLINE_MIN_WIDTH, maxWidth: OUTLINE_MIN_WIDTH });
    expect(outlinePlacement({ ...left, frameWidth: 1007 })).toBe("narrow");
  });

  it("keeps the terminal's minimum, more when it is split into columns, giving up its own width first", () => {
    expect(outlineLayout({ ...base, frameWidth: 768 })).toMatchObject({ placement: "shown", width: 288 });
    expect(outlineLayout({ ...base, frameWidth: 767 })).toMatchObject({ placement: "shown", width: 287 });
    expect(outlineLayout({ ...base, frameWidth: 720 })).toMatchObject({ placement: "shown", width: OUTLINE_MIN_WIDTH });
    expect(outlinePlacement({ ...base, frameWidth: 719 })).toBe("narrow");
    // Three columns need 600 px.
    expect(outlinePlacement({ ...base, frameWidth: 839, columns: 3 })).toBe("narrow");
    expect(outlineLayout({ ...base, frameWidth: 888, columns: 3 })).toMatchObject({ placement: "shown", width: 288 });
  });

  it("draws a wide saved width narrower without forgetting it, and caps a resize at the room there is", () => {
    expect(outlineLayout({ ...base, outlineWidth: OUTLINE_MAX_WIDTH, frameWidth: 1400 })).toEqual({ placement: "shown", width: OUTLINE_MAX_WIDTH, maxWidth: OUTLINE_MAX_WIDTH });
    expect(outlineLayout({ ...base, outlineWidth: OUTLINE_MAX_WIDTH, frameWidth: 800 })).toEqual({ placement: "shown", width: 320, maxWidth: 320 });
    // Aside, the saved width stands as it is.
    expect(outlineLayout({ ...base, outlineWidth: 400, focusMode: true })).toEqual({ placement: "focus", width: 400, maxWidth: OUTLINE_MAX_WIDTH });
  });

  it("claims no room before the frame is measured", () => {
    expect(outlinePlacement({ ...base, frameWidth: 0 })).toBe("narrow");
  });

  it("is hidden in Focus Mode and when closed, and otherwise stands beside whatever tab is in front", () => {
    expect(outlinePlacement({ ...base, focusMode: true })).toBe("focus");
    expect(outlinePlacement({ ...base, open: false })).toBe("closed");
    // Either view keeps the same rules: there is no placement for another tab.
    expect(outlinePlacement(base)).toBe("shown");
    expect(outlinePlacement({ ...base, open: false, focusMode: true })).toBe("closed");
  });
});

describe("what persists", () => {
  it("is off until asked for, then remembers being open", () => {
    expect(getSessionOutline().open).toBe(false);
    showSessionOutline();
    expect(localStorage.getItem("husk.sessionOutline.open")).toBe("1");
    resetSessionOutlineForTests();
    expect(getSessionOutline().open).toBe(true);
    closeSessionOutline();
    expect(localStorage.getItem("husk.sessionOutline.open")).toBe("0");
  });

  it("clamps and saves its width, and restores it", () => {
    setSessionOutlineWidth(1000);
    expect(getSessionOutline().width).toBe(OUTLINE_MAX_WIDTH);
    setSessionOutlineWidth(12);
    expect(getSessionOutline().width).toBe(OUTLINE_MIN_WIDTH);
    setSessionOutlineWidth(333.4);
    expect(localStorage.getItem("husk.sessionOutline.width")).toBe("333");
    resetSessionOutlineForTests();
    expect(getSessionOutline().width).toBe(333);
    expect(clampOutlineWidth(Number.NaN)).toBe(OUTLINE_DEFAULT_WIDTH);
  });

  it("does not save a width mid-drag", () => {
    setSessionOutlineWidth(300, false);
    expect(getSessionOutline().width).toBe(300);
    expect(localStorage.getItem("husk.sessionOutline.width")).toBeNull();
  });

  it("shows the Outline until another view is chosen, then remembers the view without opening or closing the panel", () => {
    expect(getSessionOutline().view).toBe("outline");
    setSessionOutlineView("working-set");
    expect(localStorage.getItem("husk.sessionOutline.view")).toBe("working-set");
    expect(getSessionOutline()).toMatchObject({ view: "working-set", open: false, request: 0 });
    resetSessionOutlineForTests();
    expect(getSessionOutline().view).toBe("working-set");
    setSessionOutlineView("outline");
    resetSessionOutlineForTests();
    expect(getSessionOutline().view).toBe("outline");
    // Only the two views are read back.
    localStorage.setItem("husk.sessionOutline.view", "timeline");
    resetSessionOutlineForTests();
    expect(getSessionOutline().view).toBe("outline");
    // The open state and the width keep their own keys beside it.
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "");
    expect(keys.filter((key) => key.startsWith("husk.sessionOutline.")).sort()).toEqual(["husk.sessionOutline.view"]);
  });

  it("ignores a stored width that is not a number", () => {
    localStorage.setItem("husk.sessionOutline.width", "wide");
    resetSessionOutlineForTests();
    expect(getSessionOutline().width).toBe(OUTLINE_DEFAULT_WIDTH);
  });
});

describe("the tab bar's toggle", () => {
  it("hides an outline that is showing, and otherwise asks for it once", () => {
    expect(toggleSessionOutline()).toBe(true);
    expect(getSessionOutline()).toMatchObject({ open: true, request: 1 });
    expect(takeSessionOutlineRequest()).toBe(true);
    expect(takeSessionOutlineRequest()).toBe(false);
    // Open but yielding to Ask Glyph: the toggle asks again rather than closing.
    reportSessionOutlinePlacement("yield");
    toggleSessionOutline();
    expect(getSessionOutline()).toMatchObject({ open: true, request: 2 });
    reportSessionOutlinePlacement("shown");
    expect(toggleSessionOutline()).toBe(false);
    expect(getSessionOutline().open).toBe(false);
  });

  it("opens on the remembered view, and Show Working Set asks for the panel on that view", () => {
    setSessionOutlineView("working-set");
    toggleSessionOutline();
    expect(getSessionOutline()).toMatchObject({ open: true, view: "working-set", request: 1 });
    reportSessionOutlinePlacement("shown");
    toggleSessionOutline();
    setSessionOutlineView("outline");
    showSessionOutlineView("working-set");
    expect(getSessionOutline()).toMatchObject({ open: true, view: "working-set", request: 2 });
    expect(localStorage.getItem("husk.sessionOutline.open")).toBe("1");
    expect(localStorage.getItem("husk.sessionOutline.view")).toBe("working-set");
    // Already showing, it is asked again, so a yielding panel comes forward.
    showSessionOutlineView("working-set");
    expect(getSessionOutline().request).toBe(3);
  });

  it("does not treat an outline restored at launch as a request", () => {
    localStorage.setItem("husk.sessionOutline.open", "1");
    resetSessionOutlineForTests();
    expect(getSessionOutline().open).toBe(true);
    expect(takeSessionOutlineRequest()).toBe(false);
  });
});
