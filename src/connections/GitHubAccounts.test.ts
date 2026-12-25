import { expect, it } from "vitest";
import { removalText } from "./GitHubAccounts";

it("says what removing an account changes, in agreement with the count", () => {
  expect(removalText({ repositories: 0, workspaces: 0 })).toBe("Glyph forgets it and its label. The GitHub CLI keeps its sign-in, and nothing outside Glyph changes.");
  expect(removalText({ repositories: 1, workspaces: 0 })).toContain(", and the 1 repository that uses it goes back to a workspace default or gh’s active account.");
  expect(removalText({ repositories: 0, workspaces: 1 })).toContain("the 1 workspace default that uses it goes back");
  expect(removalText({ repositories: 2, workspaces: 0 })).toContain("the 2 repositories that use it go back");
  expect(removalText({ repositories: 1, workspaces: 1 })).toContain("the 1 repository and 1 workspace default that use it go back");
});
