import { expect, it } from "vitest";
import { KEY_STEP, SET_MIN, TREE_MIN, formatShare, keyedHeight, readSplit, shareOf, splitHeight, splitLimits } from "./workingSetLayout";

it("keeps both minimums when there is room, and takes 40% naturally", () => {
  expect(splitLimits(520)).toEqual({ min: SET_MIN, max: 520 - TREE_MIN, natural: 208 });
  // A short sidebar still gives the set its minimum before 40%.
  expect(splitLimits(200)).toEqual({ min: 88, max: 104, natural: 88 });
  // A tall one caps the natural set at 40% and lets a drag take the rest.
  expect(splitLimits(1000)).toMatchObject({ natural: 400, max: 904 });
});

it("shares a cramped space in proportion and never hides the set's heading", () => {
  expect(splitLimits(150, 34)).toEqual({ min: 60, max: 60, natural: 60 });
  expect(splitLimits(60, 34)).toEqual({ min: 34, max: 34, natural: 34 });
  expect(splitLimits(20, 34)).toEqual({ min: 20, max: 20, natural: 20 });
  expect(splitLimits(0, 34)).toEqual({ min: 0, max: 0, natural: 0 });
});

it("reads the existing key as a share, honours an earlier height in pixels, and ignores anything else", () => {
  expect(readSplit("0.35")).toEqual({ share: 0.35 });
  expect(readSplit("160")).toEqual({ px: 160 });
  for (const raw of [null, "", "  ", "0", "-3", "42", "abc", "Infinity"]) expect(readSplit(raw), String(raw)).toBeNull();
  expect(formatShare(144 / 520)).toBe("0.277");
  expect(formatShare(2)).toBe("0.999");
  expect(shareOf(130, 520)).toBe(0.25);
  expect(shareOf(130, 0)).toBe(0.4);
});

it("keeps a remembered proportion as the space changes, within the minimums", () => {
  const stored = { share: 0.25 };
  expect(splitHeight(stored, false, splitLimits(520), 520)).toBe(130);
  expect(splitHeight(stored, false, splitLimits(1040), 1040)).toBe(260);
  // Never below the set's minimum, never over the tree's.
  expect(splitHeight(stored, false, splitLimits(240), 240)).toBe(88);
  expect(splitHeight({ share: 0.95 }, false, splitLimits(520), 520)).toBe(424);
  // An earlier pixel height holds, clamped to the space.
  expect(splitHeight({ px: 300 }, false, splitLimits(520), 520)).toBe(300);
  expect(splitHeight({ px: 600 }, false, splitLimits(520), 520)).toBe(424);
  // Natural: no fixed height (the caller caps it at 40%).
  expect(splitHeight(null, false, splitLimits(520), 520)).toBeNull();
});

it("expands temporarily to all the room the tree can give, whatever is remembered", () => {
  expect(splitHeight(null, true, splitLimits(520), 520)).toBe(424);
  expect(splitHeight({ share: 0.2 }, true, splitLimits(520), 520)).toBe(424);
  expect(splitHeight({ share: 0.2 }, true, splitLimits(150, 34), 150)).toBe(60);
});

it("moves the boundary by key within the limits, and never the other way", () => {
  const limits = splitLimits(520);
  expect(keyedHeight("ArrowUp", 120, limits)).toBe(120 + KEY_STEP);
  expect(keyedHeight("ArrowDown", 120, limits)).toBe(96);
  expect(keyedHeight("ArrowDown", 100, limits)).toBe(88);
  expect(keyedHeight("Home", 300, limits)).toBe(88);
  expect(keyedHeight("End", 120, limits)).toBe(424);
  // At a limit, or below the minimum, a key that would move it back does nothing.
  expect(keyedHeight("ArrowUp", 424, limits)).toBeNull();
  expect(keyedHeight("End", 424, limits)).toBeNull();
  expect(keyedHeight("ArrowDown", 88, limits)).toBeNull();
  expect(keyedHeight("ArrowDown", 60, limits)).toBeNull();
  expect(keyedHeight("Home", 60, limits)).toBeNull();
  expect(keyedHeight("ArrowUp", 60, limits)).toBe(88);
  expect(keyedHeight("Enter", 120, limits)).toBeNull();
});
