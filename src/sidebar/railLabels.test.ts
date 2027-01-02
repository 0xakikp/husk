// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RAIL_LABELS_WIDTH, RAIL_WIDTH } from "./railGeometry";

const toast = vi.hoisted(() => vi.fn());
vi.mock("../toast", () => ({ toast }));

const KEY = "husk.sidebar.labels";
/** A fresh store, as on launch, reading whatever storage holds. */
async function load() {
  vi.resetModules();
  return import("./railLabels");
}

beforeEach(() => { localStorage.clear(); toast.mockClear(); });
afterEach(() => { localStorage.clear(); });

it("is off by default and remembers the choice in one UI-state key", async () => {
  const labels = await load();
  expect(labels.getRailLabels()).toEqual({ wanted: false, room: "narrow", shown: false });
  labels.reportRailLabelsRoom("fits");
  expect(labels.getRailLabels().shown).toBe(false);
  expect(labels.toggleRailLabels()).toBe(true);
  expect(labels.getRailLabels()).toEqual({ wanted: true, room: "fits", shown: true });
  expect(localStorage.getItem(KEY)).toBe("1");
  expect(labels.toggleRailLabels()).toBe(true);
  expect(labels.getRailLabels().shown).toBe(false);
  expect(localStorage.getItem(KEY)).toBe("0");
  expect(toast).not.toHaveBeenCalled();
  // A later launch reads the choice, and shows it once the room is known.
  localStorage.setItem(KEY, "1");
  const next = await load();
  expect(next.getRailLabels()).toEqual({ wanted: true, room: "narrow", shown: false });
  next.reportRailLabelsRoom("fits");
  expect(next.getRailLabels().shown).toBe(true);
  // Only that key: the sidebar's own width and view keys are untouched.
  expect(localStorage.length).toBe(1);
  expect(localStorage.key(0)).toBe(KEY);
});

it("refuses to show the labels where the terminal would lose its minimum, with the narrow-window notice", async () => {
  const labels = await load();
  labels.reportRailLabelsRoom("narrow");
  expect(labels.toggleRailLabels()).toBe(false);
  expect(labels.getRailLabels()).toEqual({ wanted: false, room: "narrow", shown: false });
  expect(localStorage.getItem(KEY)).toBeNull();
  expect(toast).toHaveBeenCalledExactlyOnceWith({
    title: "No room for navigation labels",
    message: "The terminal needs its minimum width. Widen the window or hide the sidebar to show labels beside the icons.",
    variant: "info",
  });
  // The compact overlay never expands.
  toast.mockClear();
  labels.reportRailLabelsRoom("compact");
  expect(labels.toggleRailLabels()).toBe(false);
  expect(labels.getRailLabels().wanted).toBe(false);
  expect(toast).toHaveBeenCalledOnce();
  expect(toast.mock.calls[0][0]).toMatchObject({ title: "No room for navigation labels", variant: "info" });
  expect(toast.mock.calls[0][0].message).toContain("Widen the window");
});

it("keeps a wanted choice while the room is gone and shows the labels again when it returns", async () => {
  localStorage.setItem(KEY, "1");
  const labels = await load();
  const listener = vi.fn();
  const unsubscribe = labels.subscribeRailLabels(listener);
  labels.reportRailLabelsRoom("fits");
  expect(labels.getRailLabels().shown).toBe(true);
  labels.reportRailLabelsRoom("narrow");
  expect(labels.getRailLabels()).toEqual({ wanted: true, room: "narrow", shown: false });
  expect(localStorage.getItem(KEY)).toBe("1");
  labels.reportRailLabelsRoom("narrow");
  expect(listener).toHaveBeenCalledTimes(2);
  labels.reportRailLabelsRoom("fits");
  expect(labels.getRailLabels().shown).toBe(true);
  unsubscribe();
});

it("measures the room on the well: the terminal's minimum, more when split, after the card's extra width", async () => {
  const { RAIL_LABELS_EXTRA, railLabelsRoom } = await load();
  expect(RAIL_LABELS_EXTRA).toBe(RAIL_LABELS_WIDTH - RAIL_WIDTH);
  const well = (width: number, columns = 1) => {
    const element = document.createElement("div");
    Object.defineProperty(element, "clientWidth", { configurable: true, value: width });
    const row = document.createElement("div");
    row.className = "precision-surface-row";
    for (let column = 0; column < columns; column++) {
      const pane = document.createElement("div");
      pane.className = "pane-leaf";
      pane.getBoundingClientRect = () => ({ left: column * 300, width: 300 } as DOMRect);
      row.append(pane);
    }
    element.append(row);
    return element;
  };
  // 480px for the terminal once the card has taken its extra width.
  expect(railLabelsRoom(well(480 + RAIL_LABELS_EXTRA), false)).toBe("fits");
  expect(railLabelsRoom(well(479 + RAIL_LABELS_EXTRA), false)).toBe("narrow");
  // Shown, the well has already given it.
  expect(railLabelsRoom(well(480), true)).toBe("fits");
  expect(railLabelsRoom(well(479), true)).toBe("narrow");
  // Three columns keep 200px each.
  expect(railLabelsRoom(well(600 + RAIL_LABELS_EXTRA, 3), false)).toBe("fits");
  expect(railLabelsRoom(well(599 + RAIL_LABELS_EXTRA, 3), false)).toBe("narrow");
  // Unmeasured: no claim of room.
  expect(railLabelsRoom(null, false)).toBe("narrow");
  expect(railLabelsRoom(well(0), true)).toBe("narrow");
});
