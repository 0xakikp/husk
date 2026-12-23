import { expect, it } from "vitest";
import type { Pane } from "../terminalPanes";
import { paneOrigin, restorePane } from "./paneRestore";
import { leafIds } from "./paneUtils";

const leaf = (id: number): Pane => ({ kind: "leaf", id });
const split = (id: number, dir: "row" | "col", ratio: number, a: Pane, b: Pane): Pane => ({ kind: "split", id, dir, ratio, a, b });
const shape = (node: Pane): unknown => node.kind === "leaf" ? node.id : [node.dir, node.ratio, shape(node.a), shape(node.b)];

// 1 | (2 / 3): closing 3 leaves 1 | 2.
const tree = split(10, "row", 0.4, leaf(1), split(11, "col", 0.7, leaf(2), leaf(3)));

it("records the sibling, direction, ratio and side of a closed pane", () => {
  expect(paneOrigin(tree, 3, 7)).toEqual({ tabId: 7, sibling: [2], dir: "col", ratio: 0.7, side: "b" });
  expect(paneOrigin(tree, 1, 7)).toEqual({ tabId: 7, sibling: [2, 3], dir: "row", ratio: 0.4, side: "a" });
  expect(paneOrigin(leaf(1), 1, 7)).toBeNull();
});

it("returns a pane to its exact position when its sibling is intact", () => {
  const origin = paneOrigin(tree, 3, 7)!;
  const after = split(10, "row", 0.4, leaf(1), leaf(2));
  const restored = restorePane(after, origin, leaf(3))!;
  expect(restored.exact).toBe(true);
  expect(shape(restored.root)).toEqual(shape(tree));
  // A whole-side subtree comes back on its original side, too.
  const left = restorePane(split(11, "col", 0.7, leaf(2), leaf(3)), paneOrigin(tree, 1, 7)!, leaf(1))!;
  expect(shape(left.root)).toEqual(shape(tree));
});

it("splits back in beside a surviving sibling when the layout changed", () => {
  const origin = paneOrigin(tree, 1, 7)!; // sibling was 2 and 3
  const changed = split(20, "col", 0.5, leaf(2), leaf(9)); // 3 closed, 9 added
  const restored = restorePane(changed, origin, leaf(1))!;
  expect(restored.exact).toBe(false);
  expect(shape(restored.root)).toEqual(["col", 0.5, ["row", 0.5, 1, 2], 9]);
});

it("falls back to a new tab when nothing from the old position survives, and never duplicates", () => {
  const origin = paneOrigin(tree, 3, 7)!;
  expect(restorePane(split(30, "row", 0.5, leaf(1), leaf(8)), origin, leaf(3))).toBeNull();
  expect(restorePane(split(10, "row", 0.4, leaf(1), leaf(2)), origin, leaf(2))).toBeNull();
  // Reconstructed panes (fresh ids) restore the same way.
  const fresh = restorePane(split(10, "row", 0.4, leaf(1), leaf(2)), origin, leaf(77))!;
  expect(leafIds(fresh.root)).toEqual([1, 2, 77]);
});
