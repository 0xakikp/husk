import { expect, it } from "vitest";
import {
  BODY_MAX_CHARS, bodyProblem, parseReviewers,
  blockText, checkStateDetail, count, decisionLabel, externalLink, isStale, isoTime, lineText, mergeText, objectName, personLogin,
  pullRequestAdapter, readAge, reviewNoun, reviewStateLabel, stateLabel, threadPlace, timeAgo, STALE_AFTER_MS,
  type PullRequestDetail,
} from "./pullRequests";
import { githubPullRequests } from "./githubPullRequests";
import { providerFromRemote } from "./review";

const isGitHub = (host: string) => host === "github.com";

it("keeps provider text on one line and shows hidden characters instead of obeying them", () => {
  expect(lineText("  Fix\tthe \r\n parser  ")).toBe("Fix the parser");
  expect(lineText("safe\u202Etxt.exe")).toBe("safe\ufffdtxt.exe");
  expect(lineText("a\u200Bb\u2066c\ufeffd\u0007e\u009ff")).toBe("a\ufffdb\ufffdc\ufffdd\ufffde\ufffdf");
  expect(lineText("x".repeat(500), 20)).toHaveLength(20);
  expect(lineText("")).toBe("");
  for (const value of [null, undefined, 4, {}, ["a"]]) expect(lineText(value)).toBeNull();
});

it("keeps a block's paragraphs, bounds it and says when it was cut", () => {
  expect(blockText("one\r\ntwo\rthree\n\n\tindented\n\n", 100)).toEqual({ text: "one\ntwo\nthree\n\n\tindented", limited: false });
  expect(blockText("left\u202Eright\u0000", 100).text).toBe("left\ufffdright\ufffd");
  expect(blockText("abcdef", 3)).toEqual({ text: "abc", limited: true });
  expect(blockText(null, 10)).toEqual({ text: "", limited: false });
});

it("accepts only a login the provider could have written", () => {
  for (const login of ["octocat", "fixture-work", "a", "Team.Member_1", "app/dependabot", "dependabot[bot]"]) expect(personLogin(login)).toBe(login);
  for (const login of ["", "-lead", "two words", "a/b", "app/", "x".repeat(101), "name\u202E", "<b>", 7, null]) expect(personLogin(login)).toBeNull();
});

it("reads times, counts and object names strictly", () => {
  expect(isoTime("2026-12-20T10:00:00Z")).toBe("2026-12-20T10:00:00Z");
  // Go's zero time: the provider has no value.
  expect(isoTime("0001-01-01T00:00:00Z")).toBeNull();
  for (const value of ["yesterday", "2026-12-20", "2026-13-40T99:00:00Z", 5, null]) expect(isoTime(value)).toBeNull();
  expect(count(0)).toBe(0);
  expect(count(12)).toBe(12);
  for (const value of [-1, 1.5, "3", null, Number.NaN]) expect(count(value)).toBeNull();
  expect(objectName("a".repeat(40))).toBe("a".repeat(40));
  expect(objectName("b".repeat(64))).toBe("b".repeat(64));
  for (const value of ["a".repeat(39), "A".repeat(40), "g".repeat(40), "HEAD", null]) expect(objectName(value)).toBeNull();
});

it("keeps an outside link only when it is plain https, and names its host", () => {
  expect(externalLink("https://ci.example.test/runs/7?job=2")).toEqual({ url: "https://ci.example.test/runs/7?job=2", host: "ci.example.test" });
  expect(externalLink("https://ci.example.test:8443/x")?.host).toBe("ci.example.test:8443");
  for (const value of ["http://ci.example.test/x", "javascript:alert(1)", "file:///etc/hosts", "https://user:secret@ci.example.test/x", "https://user@ci.example.test/x", "not a url", `https://ci.example.test/${"x".repeat(2000)}`, null]) {
    expect(externalLink(value)).toBeNull();
  }
});

it("says how old a read is and when it may be out of date", () => {
  const now = Date.UTC(2026, 11, 25, 12, 0, 0);
  expect(isStale(now - STALE_AFTER_MS + 1, now)).toBe(false);
  expect(isStale(now - STALE_AFTER_MS, now)).toBe(true);
  expect(readAge(now - 20_000, now)).toBe("just now");
  expect(readAge(now - 4 * 60_000, now)).toBe("4 min ago");
  expect(readAge(now - 3 * 3_600_000, now)).toBe("3 h ago");
  expect(readAge(now - 30 * 3_600_000, now)).toBe("2026-12-24");
  expect(readAge(now + 5_000, now)).toBe("just now");
  expect(timeAgo("2026-12-25T11:59:40Z", now)).toBe("now");
  expect(timeAgo("2026-12-25T11:20:00Z", now)).toBe("40 min ago");
  expect(timeAgo("2026-12-25T02:00:00Z", now)).toBe("10 h ago");
  expect(timeAgo("2026-12-20T12:00:00Z", now)).toBe("5 d ago");
  expect(timeAgo("2026-10-01T12:00:00Z", now)).toBe("2026-10-01");
  expect(timeAgo(null, now)).toBe("");
  expect(timeAgo("soon", now)).toBe("");
});

it("words states, decisions and reviews", () => {
  expect(stateLabel({ state: "open", draft: false })).toBe("Open");
  expect(stateLabel({ state: "open", draft: true })).toBe("Draft");
  expect(stateLabel({ state: "merged", draft: true })).toBe("Merged");
  expect(stateLabel({ state: "closed", draft: false })).toBe("Closed");
  expect([decisionLabel("approved"), decisionLabel("changes-requested"), decisionLabel("review-required"), decisionLabel(null)])
    .toEqual(["Approved", "Changes requested", "Review required", "No review decision"]);
  expect((["approved", "changes-requested", "commented", "dismissed", "pending"] as const).map(reviewStateLabel))
    .toEqual(["Approved", "Requested changes", "Commented", "Dismissed", "Pending"]);
});

it("says a check's state only when its bucket does not already say it", () => {
  expect(checkStateDetail("fail", "FAILURE")).toBeNull();
  expect(checkStateDetail("fail", "failed")).toBeNull();
  expect(checkStateDetail("fail", "TIMED_OUT")).toBe("timed out");
  expect(checkStateDetail("fail", "action_required")).toBe("action required");
  expect(checkStateDetail("pass", "SUCCESS")).toBeNull();
  expect(checkStateDetail("pending", "IN_PROGRESS")).toBeNull();
  expect(checkStateDetail("pending", "QUEUED")).toBe("queued");
  expect(checkStateDetail("skipping", "SKIPPED")).toBeNull();
  expect(checkStateDetail("skipping", "NEUTRAL")).toBe("neutral");
  expect(checkStateDetail("cancel", "CANCELLED")).toBeNull();
  expect(checkStateDetail("cancel", "")).toBeNull();
});

it("says about merging only what the provider said", () => {
  const merge = (value: Partial<Pick<PullRequestDetail, "state" | "draft" | "mergeable" | "mergeStatus">>) =>
    mergeText({ state: "open", draft: false, mergeable: "mergeable", mergeStatus: "clean", ...value });
  expect(merge({})).toEqual({ tone: "ok", text: "Can merge: no conflicts, and the repository’s requirements are met." });
  expect(merge({ state: "merged" }).text).toBe("Merged.");
  expect(merge({ state: "closed" }).text).toBe("Closed without merging.");
  // Not reported is unavailable, never "can merge".
  expect(merge({ mergeable: null, mergeStatus: null })).toEqual({ tone: "muted", text: "Unavailable: the provider did not report whether this can merge." });
  expect(merge({ mergeable: "conflicting", mergeStatus: "dirty" }).tone).toBe("warn");
  expect(merge({ mergeable: "conflicting", mergeStatus: null }).text).toMatch(/^Conflicts with the base branch/);
  // Conflicts are said first, even on a draft.
  expect(merge({ draft: true, mergeable: "conflicting", mergeStatus: "draft" }).text).toMatch(/^Conflicts/);
  expect(merge({ draft: true, mergeStatus: "draft" }).text).toMatch(/^A draft/);
  expect(merge({ mergeStatus: "blocked" })).toMatchObject({ tone: "warn", text: expect.stringMatching(/^Blocked by the repository’s rules/) });
  expect(merge({ mergeStatus: "behind" }).text).toMatch(/^Behind the base branch/);
  expect(merge({ mergeStatus: "unstable" }).text).toMatch(/not required has failed or is still running/);
  expect(merge({ mergeStatus: "has-hooks" }).tone).toBe("ok");
  // "Unknown" stays unknown.
  expect(merge({ mergeable: "unknown", mergeStatus: "unknown" })).toEqual({ tone: "muted", text: "The provider has not worked out yet whether this can merge. Refresh in a moment." });
  expect(merge({ mergeable: "mergeable", mergeStatus: "unknown" }).text).toMatch(/^No conflicts with the base branch\. The provider has not said/);
  expect(merge({ mergeable: "mergeable", mergeStatus: null }).tone).toBe("muted");
});

it("gives GitHub its adapter and other providers none", () => {
  const github = providerFromRemote("git@github.com:team/app.git", "origin", isGitHub);
  expect(pullRequestAdapter(github)).toBe(githubPullRequests);
  expect(reviewNoun(github)).toBe("pull request");
  const gitlab = providerFromRemote("git@gitlab.com:team/app.git", "origin", isGitHub);
  expect(gitlab.kind).toBe("gitlab");
  expect(pullRequestAdapter(gitlab)).toBeNull();
  expect(reviewNoun(gitlab)).toBe("merge request");
  expect(pullRequestAdapter(providerFromRemote("git@code.example.test:team/app.git", "origin", isGitHub))).toBeNull();
  expect(pullRequestAdapter(null)).toBeNull();
  expect(reviewNoun(null)).toBe("pull request");
});

it("takes reviewers only as logins or org/team names, each once", () => {
  expect(parseReviewers("octo, @team/core\nOcto  fixture-lead,")).toEqual({ names: ["octo", "team/core", "fixture-lead"], invalid: null });
  for (const word of ["--add-assignee", "a/b/c", "team/", "/core", "octo;", "$(id)", "ø"]) expect(parseReviewers(`octo ${word}`)).toEqual({ names: ["octo"], invalid: word });
  expect(parseReviewers("  ")).toEqual({ names: [], invalid: null });
});

it("says why a text cannot be published, by the same limits as the native command", () => {
  expect(bodyProblem("Fine.", true)).toBeNull();
  expect(bodyProblem("", false)).toBeNull();
  expect(bodyProblem("  \n", true)).toBe("Write something to continue.");
  expect(bodyProblem("a\u0000b", false)).toContain("U+0000");
  expect(bodyProblem("x".repeat(BODY_MAX_CHARS), true)).toBeNull();
  expect(bodyProblem("x".repeat(BODY_MAX_CHARS + 1), true)).toContain("65,537 characters of 65,536");
  // Characters, not UTF-16 units; and the byte limit for one argument.
  expect(bodyProblem("😀".repeat(30_000), true)).toBeNull();
  expect(bodyProblem("😀".repeat(30_001), true)).toContain("longer than GitHub takes");
  expect(bodyProblem("é".repeat(50_000), true)).toBeNull();
});

it("places a conversation on the side and lines it was written on", () => {
  const at = { path: "src/queue.ts", line: 6, originalLine: 6, startLine: null, side: "RIGHT" as const };
  expect(threadPlace(at)).toBe("src/queue.ts, line 6");
  expect(threadPlace({ ...at, startLine: 4 })).toBe("src/queue.ts, lines 4–6");
  // The old side counts the base's lines: line 8 there is not line 8 here.
  expect(threadPlace({ ...at, line: 8, originalLine: 8, side: "LEFT" })).toBe("src/queue.ts, old line 8");
  expect(threadPlace({ ...at, line: 8, startLine: 7, side: "LEFT" })).toBe("src/queue.ts, old lines 7–8");
  // Outdated: GitHub has no line now, so the one it was written on.
  expect(threadPlace({ ...at, line: null, originalLine: 11 })).toBe("src/queue.ts, line 11");
  expect(threadPlace({ ...at, line: null, originalLine: null })).toBe("src/queue.ts");
});
