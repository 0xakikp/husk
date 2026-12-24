import { beforeEach, expect, it } from "vitest";
import { noteObservedHead, observedHeadFor, resetObservedHeads } from "./observedHeads";

beforeEach(() => resetObservedHeads());

it("answers from the deepest repository already read that holds the path", () => {
  noteObservedHead("/work/mono/", "main");
  noteObservedHead("/work/mono/vendor/lib", "v2");
  expect(observedHeadFor("/work/mono/src/app.ts")).toEqual({ root: "/work/mono", label: "main" });
  expect(observedHeadFor("/work/mono/vendor/lib/x.c")).toEqual({ root: "/work/mono/vendor/lib", label: "v2" });
  expect(observedHeadFor("/work/mono")).toEqual({ root: "/work/mono", label: "main" });
  // A sibling with a shared prefix is not inside.
  expect(observedHeadFor("/work/monorepo/a")).toBeNull();
});

it("forgets a folder read as no repository, and never guesses one", () => {
  expect(observedHeadFor("/elsewhere")).toBeNull();
  noteObservedHead("/work/app", "feature/x");
  noteObservedHead("/work/app", null);
  expect(observedHeadFor("/work/app/file")).toBeNull();
  noteObservedHead("/", "root");
  expect(observedHeadFor("/anything")).toBeNull();
});
