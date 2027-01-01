// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { CHAT_MAX_WIDTH, CHAT_MIN_WIDTH, DOCK_GAP, TERMINAL_MIN_WIDTH, chatLayout, countTerminalColumns, sideResizeKey, terminalMinimum } from "./chatWidth";

const auto = (rowWidth: number, viewportWidth: number, columns = 1) => chatLayout({ rowWidth, viewportWidth, columns, mode: "auto", manualWidth: 380 });

it("matches CORE's paired width, clamp(410px, 39vw, 680px), when the row has room", () => {
  // 1280 window with the explorer hidden: the row is the window minus the rail.
  expect(auto(1225, 1280)).toMatchObject({ layout: "side", width: 499 });
  expect(auto(1900, 1960)).toMatchObject({ layout: "side", width: 680 });
  expect(auto(1000, 1000)).toMatchObject({ layout: "side", width: 410 });
});

it("yields to the terminal's minimum before going below CORE's width", () => {
  // Explorer visible in a 1280 window: 990 − 8 − 480 leaves 502, enough for 499.
  expect(auto(990, 1280)).toMatchObject({ layout: "side", width: 499 });
  // 860 − 8 − 480 leaves 372, so the chat narrows below 410.
  expect(auto(860, 1000)).toMatchObject({ layout: "side", width: 372 });
});

it("keeps the shell gap between the terminal and the chat out of both", () => {
  expect(DOCK_GAP).toBe(8);
  // The row holds the terminal's minimum, the gap and the chat's minimum.
  const least = TERMINAL_MIN_WIDTH + DOCK_GAP + CHAT_MIN_WIDTH;
  expect(auto(least, 1000)).toEqual({ layout: "side", width: CHAT_MIN_WIDTH, max: CHAT_MIN_WIDTH });
  expect(auto(least - 1, 1000)).toEqual({ layout: "overlay", width: least - 1, max: least - 1 });
  // A manual width narrows so the terminal and the gap keep their room.
  const manual = chatLayout({ rowWidth: 1000, viewportWidth: 1060, columns: 1, mode: "manual", manualWidth: 600 });
  expect(manual).toMatchObject({ layout: "side", width: 1000 - DOCK_GAP - TERMINAL_MIN_WIDTH });
  expect(1000 - manual.width - DOCK_GAP).toBe(TERMINAL_MIN_WIDTH);
});

it("gives split terminals more room", () => {
  expect(terminalMinimum(1)).toBe(480);
  expect(terminalMinimum(3)).toBe(600);
  // Three columns in a 990 px row keep 600 and the gap 8; the chat takes the remaining 382.
  expect(auto(990, 1280, 3)).toMatchObject({ layout: "side", width: 382 });
});

it("becomes a dedicated full-width chat when the terminal cannot keep its minimum", () => {
  expect(auto(700, 760)).toMatchObject({ layout: "overlay", width: 700 });
  expect(chatLayout({ rowWidth: 850, viewportWidth: 900, columns: 3, mode: "manual", manualWidth: 500 })).toMatchObject({ layout: "overlay", width: 850 });
});

it("keeps a saved manual width and narrows it only when the row cannot hold it", () => {
  expect(chatLayout({ rowWidth: 1600, viewportWidth: 1660, columns: 1, mode: "manual", manualWidth: 520 })).toMatchObject({ layout: "side", width: 520 });
  expect(chatLayout({ rowWidth: 900, viewportWidth: 960, columns: 1, mode: "manual", manualWidth: 520 })).toMatchObject({ layout: "side", width: 412 });
});

it("counts side-by-side terminal columns, not stacked panes or the chat", () => {
  const row = document.createElement("div");
  const chat = document.createElement("div");
  const make = (left: number, parent: Element = row) => {
    const pane = document.createElement("div"); pane.className = "pane-leaf";
    pane.getBoundingClientRect = () => ({ left, width: 300, top: 0, height: 100, right: left + 300, bottom: 100, x: left, y: 0, toJSON() {} });
    parent.append(pane);
  };
  make(0); make(0); make(400); make(900, chat);
  row.append(chat);
  expect(countTerminalColumns(row, chat)).toBe(2);
});

describe("sideResizeKey", () => {
  it("grows toward the terminal, clamps, and returns to Auto on Enter or Space", () => {
    expect(sideResizeKey("ArrowLeft", false, "right", 499)).toBe(515);
    expect(sideResizeKey("ArrowRight", false, "right", 499)).toBe(483);
    expect(sideResizeKey("ArrowRight", true, "left", 499)).toBe(563);
    expect(sideResizeKey("ArrowLeft", true, "right", 600)).toBe(CHAT_MAX_WIDTH);
    expect(sideResizeKey("ArrowRight", true, "right", 300)).toBe(CHAT_MIN_WIDTH);
    expect(sideResizeKey("Home", false, "right", 499)).toBe(CHAT_MIN_WIDTH);
    expect(sideResizeKey("End", false, "left", 499)).toBe(CHAT_MAX_WIDTH);
    expect(sideResizeKey("Enter", false, "right", 499)).toBe("auto");
    expect(sideResizeKey(" ", false, "right", 499)).toBe("auto");
    expect(sideResizeKey("a", false, "right", 499)).toBeNull();
  });
});

it("reports the widest the panel can be and keeps keyboard widths within it", () => {
  expect(auto(1225, 1280)).toMatchObject({ layout: "side", width: 499, max: 620 });
  expect(auto(924, 1280)).toMatchObject({ layout: "side", width: 436, max: 436 });
  expect(sideResizeKey("ArrowLeft", true, "right", 436, 436)).toBe(436);
  expect(sideResizeKey("End", false, "right", 436, 436)).toBe(436);
  expect(sideResizeKey("ArrowRight", false, "right", 436, 436)).toBe(420);
});
