import { describe, expect, it } from "vitest";
import { rankSuggestions } from "./engine";

const base = { session: [] as string[], history: [] as string[], saved: [] as { name: string; command: string }[], composer: false };

describe("suggestion engine", () => {
  it("ranks saved, then this session, then shell history, then Composer, without duplicates", () => {
    const out = rankSuggestions({
      ...base,
      input: "git s",
      saved: [{ name: "Short status", command: "git status --short" }],
      session: ["git stash list"],
      history: ["git status --short", "git switch main"],
      composer: true,
    });
    expect(out.map((s) => [s.source, s.command])).toEqual([
      ["saved", "git status --short"],
      ["history", "git stash list"],
      ["history", "git switch main"],
      ["composer", "git status"],
      ["composer", "git switch"],
      ["composer", "git stash"],
    ]);
    expect(out[0]).toMatchObject({ highlight: "git s", rest: "tatus --short", detail: "Short status" });
  });

  it("keeps the Phase 09 contract: exact prefix, single line, never the input itself", () => {
    const out = rankSuggestions({ ...base, input: "git", history: ["GIT status", "git pull\nrm -rf x", "git", "git log"] });
    expect(out.map((s) => s.command)).toEqual(["git log"]);
  });

  it("respects the provider switches and the overall limit", () => {
    expect(rankSuggestions({ ...base, input: "cargo b", composer: false })).toEqual([]);
    const many = Array.from({ length: 20 }, (_, i) => `ls ${i}`);
    expect(rankSuggestions({ ...base, input: "ls", history: many })).toHaveLength(4);
  });
});
