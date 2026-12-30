import { describe, expect, it } from "vitest";
import { couldNameParent, expandBraces, hasGlob, patternNamesSample, patternReaches, sample, segmentMatches } from "./glob";

/* Production Guard patterns (Phase 10C). Patterns are compared with names;
 * nothing is expanded against the file system. Folders are synthetic. */

describe("patterns", () => {
  it("finds the characters a shell expands", () => {
    expect(hasGlob("/srv/pro?")).toBe(true);
    expect(hasGlob("/srv/*/x")).toBe(true);
    expect(hasGlob("/srv/[pq]rod")).toBe(true);
    expect(hasGlob("/srv/prod")).toBe(false);
    expect(hasGlob("/srv/pro\\?")).toBe(false);
  });

  it("spells out brace lists and sequences, within a limit", () => {
    expect(expandBraces("/srv/{prod,stage}/x")).toEqual(["/srv/prod/x", "/srv/stage/x"]);
    expect(expandBraces("a{1..3}")).toEqual(["a1", "a2", "a3"]);
    expect(expandBraces("v{01..03}")).toEqual(["v01", "v02", "v03"]);
    expect(expandBraces("{a,b}{c,d}")).toEqual(["ac", "ad", "bc", "bd"]);
    expect(expandBraces("x{1..1000}", 64)).toBeNull();
    expect(expandBraces("plain")).toEqual(["plain"]);
  });

  it("matches one name the way the shells do", () => {
    expect(segmentMatches("pro?", "prod")).toBe(true);
    expect(segmentMatches("*", ".ssh", { dots: true })).toBe(false);
    expect(segmentMatches(".*", ".ssh", { dots: true })).toBe(true);
    expect(segmentMatches("PROD", "prod", { ignoreCase: true })).toBe(true);
    expect(segmentMatches("[a-z]", "x")).toBe(true);
  });
});

describe("could a pattern reach an assigned folder", () => {
  it("inside the folder, or the folder itself", () => {
    expect(patternReaches("/srv/pro?/app.conf", "/srv/prod")).toBe(true);
    expect(patternReaches("/srv/*", "/srv/prod")).toBe(true);
    expect(patternReaches("/srv/**/x", "/srv/prod/deep")).toBe(true);
    expect(patternReaches("/srv/{prod,stage}/x", "/srv/prod")).toBe(true);
    expect(patternReaches("/srv/sta?e/x", "/srv/prod")).toBe(false);
  });

  it("a folder that contains it only when asked", () => {
    expect(patternReaches("/s?v", "/srv/prod")).toBe(false);
    expect(patternReaches("/s?v", "/srv/prod", { above: true })).toBe(true);
  });

  it("ignores case only when asked", () => {
    expect(patternReaches("/SRV/pro?", "/srv/prod")).toBe(false);
    expect(patternReaches("/SRV/pro?", "/srv/prod", { ignoreCase: true })).toBe(true);
  });
});

describe("could a pattern name a sensitive file", () => {
  const samples = [sample(".zshrc"), sample(".ssh", true), sample("/etc/sudoers")];
  it.each(["~/.zshr?", "~/.z?hrc", "~/.ssh/*", "~/.s[sp]h/config", "/etc/sudo*", "**/.zshrc"])("%s could", (pattern) => {
    expect(patternNamesSample(pattern, samples)).toBe(true);
  });

  it.each(["~/notes/*.md", "~/*", "/var/sudo*"])("%s could not", (pattern) => {
    expect(patternNamesSample(pattern, samples)).toBe(false);
  });

  it("a part such as .* can leave the folder", () => {
    expect(couldNameParent("./.*/cache")).toBe(true);
    expect(couldNameParent(".?/x")).toBe(true);
    expect(couldNameParent("./*/cache")).toBe(false);
    expect(couldNameParent(".env*")).toBe(false);
  });
});
