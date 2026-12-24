import { beforeEach, expect, it } from "vitest";
import { MAX_TAB_VISITS, noteTabVisit, resetTabVisits, tabVisitRank } from "./tabHistory";

beforeEach(() => resetTabVisits());

it("ranks the most recently active tab highest and never-visited tabs at zero", () => {
  noteTabVisit("term:1");
  noteTabVisit("file:/a");
  noteTabVisit("term:1");
  expect(tabVisitRank("term:1")).toBeGreaterThan(tabVisitRank("file:/a"));
  expect(tabVisitRank("file:/a")).toBeGreaterThan(0);
  expect(tabVisitRank("settings")).toBe(0);
});

it("does not reorder when the current tab is noted again", () => {
  noteTabVisit("term:1");
  noteTabVisit("term:2");
  const rank = tabVisitRank("term:2");
  noteTabVisit("term:2");
  expect(tabVisitRank("term:2")).toBe(rank);
});

it("forgets the oldest visits first beyond its bound", () => {
  for (let index = 0; index <= MAX_TAB_VISITS; index++) noteTabVisit(`file:/f${index}`);
  expect(tabVisitRank("file:/f0")).toBe(0);
  expect(tabVisitRank("file:/f1")).toBeGreaterThan(0);
  // A revisit counts as recent, so it is kept over older ones.
  noteTabVisit("file:/f1");
  noteTabVisit("file:/new");
  expect(tabVisitRank("file:/f1")).toBeGreaterThan(0);
  expect(tabVisitRank("file:/f2")).toBe(0);
});
