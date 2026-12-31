// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ collect: vi.fn(), request: vi.fn(), choices: vi.fn(), composer: vi.fn(), aiEnabled: true, ready: true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../workspace/store", () => ({ getWorkspaceRoot: () => "/repo" }));
vi.mock("../timeline/store", () => ({ recordTimelineEvent: vi.fn(async () => true) }));
vi.mock("../settings/preferences", () => ({ usePrefs: () => ({ aiEnabled: mock.aiEnabled }) }));
vi.mock("../ai/store", () => ({ useConfig: () => ({ providerId: "local", model: "glyph-fixture", baseURL: "" }), useKey: () => "", loadConfig: () => ({ providerId: "local", model: "glyph-fixture", baseURL: "" }), getKey: () => "" }));
vi.mock("../ai/bubbleStore", () => ({ openComposer: mock.composer }));
vi.mock("./aiReview", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./aiReview")>();
  return {
    ...actual,
    collectReview: mock.collect,
    requestReview: mock.request,
    reviewChoices: mock.choices,
    currentReviewer: () => ({ config: { provider: { id: "local", label: "Local" }, model: "glyph-fixture", apiKey: "", baseURL: "" }, label: "Local · glyph-fixture", ready: mock.ready, billing: "Sent to the endpoint you configured." }),
  };
});
import { AiReviewPanel } from "./AiReviewPanel";
import { parseReviewReply, parseUnifiedDiff, selectionFile, type ReviewFile, type ReviewSource } from "./aiReview";
import type { AiReviewRequest } from "./aiReviewRequests";
import type { GitFile, RepositorySnapshot } from "./client";

const DIFF = (path: string, line: string) => [
  `diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, "@@ -1,2 +1,3 @@", " const entry = store.get(key);", `+${line}`, " return entry;", "",
].join("\n");
const cache = parseUnifiedDiff(DIFF("src/cache.ts", "if (entry === undefined) return null;"))[0]!;
const other = parseUnifiedDiff(DIFF("src/other.ts", "export const other = compute(input);"))[0]!;
const secret: ReviewFile = { ...parseUnifiedDiff(DIFF(".env", "TOKEN=abcdefgh12345678"))[0]!, path: ".env" };
const lock: ReviewFile = { ...other, path: "package-lock.json" };
const gitFile = (path: string, index = "M", work = " "): GitFile => ({ path, index, work, staged: index !== " " && index !== "?", unstaged: work !== " ", conflicted: false });
const snapshot = (files: GitFile[] = [gitFile("src/cache.ts"), gitFile("src/other.ts"), gitFile(".env"), gitFile("package-lock.json")]): RepositorySnapshot => ({ repoRoot: "/repo", branch: "feature", detached: false, unborn: false, upstream: "origin/main", upstreamGone: false, ahead: 1, behind: 0, hasRemote: true, files });
const finding = (overrides: Record<string, unknown>) => ({ severity: "high", confidence: "high", path: "src/cache.ts", line: 2, title: "A null entry is returned", explanation: "null is no longer treated as missing.", evidence: "if (entry === undefined) return null;", suggestion: "Keep the falsy check.", ...overrides });
const result = (findings: unknown[], files: ReviewFile[] = [cache, other]) => parseReviewReply(JSON.stringify({ summary: "Fixture summary.", findings }), files);
const HEADING = { staged: "Review the staged changes on branch feature.", uncommitted: "Review all uncommitted changes on branch feature, including untracked files." } as const;
const source = (scope: "staged" | "uncommitted", files: ReviewFile[], extra: Partial<ReviewSource> = {}): ReviewSource => ({ scope, target: { scope }, files, unread: [], tooLarge: false, heading: HEADING[scope], ...extra });
const A = "a".repeat(40); const B = "b".repeat(40); const C = "c".repeat(40);

let host: HTMLDivElement; let root: Root;
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const onClose = vi.fn(); const onOpenFile = vi.fn(); const onDraftComment = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks(); mock.aiEnabled = true; mock.ready = true;
  mock.collect.mockReset().mockResolvedValue(source("staged", [cache, other, secret, lock]));
  mock.choices.mockReset().mockResolvedValue({
    commits: [{ hash: A, short: "aaaaaaaa", subject: "Return null for a missing entry" }, { hash: B, short: "bbbbbbbb", subject: "Add the cache" }],
    branches: [{ ref: "refs/heads/main", name: "main", kind: "local" }, { ref: "refs/remotes/origin/main", name: "origin/main", kind: "remote" }],
    defaultBase: "refs/remotes/origin/main",
  });
  mock.request.mockReset().mockResolvedValue(result([finding({})]));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = async (repo = snapshot(), request: AiReviewRequest | null = null) => { await act(async () => root.render(<AiReviewPanel snapshot={repo} request={request} onClose={onClose} onOpenFile={onOpenFile} onDraftComment={onDraftComment} />)); await settle(); };
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.trim() === label || node.getAttribute("aria-label") === label);
const click = async (label: string) => { const target = button(label); expect(target, label).toBeDefined(); await act(async () => target!.click()); await settle(); };
const checkbox = (path: string) => [...host.querySelectorAll<HTMLLabelElement>(".git-ai-review-file")].find((label) => label.textContent?.includes(path))!.querySelector("input")!;

it("reads the change locally and shows what is sent before anything is", async () => {
  await render();
  expect(mock.collect).toHaveBeenCalledWith(expect.objectContaining({ repoRoot: "/repo" }), { scope: "staged" });
  expect(mock.request).not.toHaveBeenCalled();
  expect(checkbox("src/cache.ts").checked).toBe(true);
  expect(checkbox(".env")).toMatchObject({ checked: false, disabled: true });
  expect(host.textContent).toContain("May contain a secret (sensitive filename, assigned secret). Not sent.");
  expect(checkbox("package-lock.json")).toMatchObject({ checked: false, disabled: false });
  expect(host.querySelector(".git-ai-review-send")?.textContent).toMatch(/^Sends 2 files · 1 KB to Local · glyph-fixture\. Sent to the endpoint you configured\.$/);
  const preview = host.querySelector<HTMLDetailsElement>(".git-ai-review-preview")!;
  expect(preview.querySelector("pre")).toBeNull();
  await act(async () => { preview.open = true; preview.dispatchEvent(new Event("toggle")); });
  expect(preview.querySelector("pre")?.textContent).toContain("=== File: src/cache.ts (modified) ===");
  expect(preview.querySelector("pre")?.textContent).not.toContain(".env");
});

it("sends only the files the person keeps selected", async () => {
  await render();
  await act(async () => checkbox("src/other.ts").click());
  await click("Review with AI");
  const [, read, branch, files, signal] = mock.request.mock.calls[0]!;
  expect([(read as ReviewSource).heading, branch]).toEqual([HEADING.staged, "feature"]);
  expect((files as ReviewFile[]).map((file) => file.path)).toEqual(["src/cache.ts"]);
  expect(signal).toBeInstanceOf(AbortSignal);
});

it("shows grounded findings with their location, evidence and correction, and opens the file at the line", async () => {
  await render(); await click("Review with AI");
  const card = host.querySelector(".git-ai-finding")!;
  expect(card.className).toContain("is-high");
  expect(card.querySelector("h3")?.textContent).toBe("A null entry is returned");
  expect(card.querySelector(".git-ai-evidence")?.textContent).toBe("    2 + if (entry === undefined) return null;\n");
  expect(card.textContent).toContain("Suggested correctionKeep the falsy check.");
  expect(card.textContent).toContain("Confidence: high");
  expect(host.querySelector(".git-ai-review-summary")?.textContent).toBe("Reviewer's summary. Fixture summary.");
  const reveal = vi.fn(); window.addEventListener("husk:reveal-line", reveal);
  await click("Open src/cache.ts:2");
  window.removeEventListener("husk:reveal-line", reveal);
  expect(onOpenFile).toHaveBeenCalledWith("/repo/src/cache.ts", "cache.ts");
  expect((reveal.mock.calls[0]![0] as CustomEvent).detail).toEqual({ path: "/repo/src/cache.ts", line: 2 });
});

it("asks Ask Glyph to fix one finding, or a selected group, without sending anything itself", async () => {
  mock.request.mockResolvedValue(result([finding({}), finding({ severity: "medium", path: "src/other.ts", title: "Input is not checked", evidence: "export const other = compute(input);" })]));
  await render(); await click("Review with AI");
  await act(async () => (host.querySelectorAll<HTMLButtonElement>(".git-ai-finding-actions button")[0]!).click());
  expect(mock.composer).toHaveBeenCalledTimes(1);
  expect(mock.composer.mock.calls[0]![0]).toMatch(/^Fix this code review finding\./);
  expect(button("Ask Glyph to fix 2 selected findings")).toBeUndefined();
  for (const box of host.querySelectorAll<HTMLInputElement>(".git-ai-finding-actions input")) await act(async () => box.click());
  await click("Ask Glyph to fix 2 selected findings");
  const text = mock.composer.mock.calls[1]![0] as string;
  expect(text).toMatch(/^Fix these 2 code review findings\./);
  expect(text).toContain("1. [High] A null entry is returned (src/cache.ts:2)");
  expect(text).toContain("2. [Medium] Input is not checked (src/other.ts:2)");
  expect(mock.request).toHaveBeenCalledTimes(1);
});

it("keeps lower-confidence findings folded, says what it did not show, and says when there is nothing", async () => {
  mock.request.mockResolvedValue(result([finding({}), finding({ confidence: "low", title: "Maybe a race", evidence: "export const other = compute(input);", path: "src/other.ts" }), finding({ evidence: "dropTables();" }), finding({ severity: "nit", title: "Naming" })]));
  await render(); await click("Review with AI");
  expect(host.querySelectorAll("ol[aria-label='Findings'] > li")).toHaveLength(1);
  const folded = host.querySelector<HTMLDetailsElement>(".git-ai-tentative")!;
  expect(folded.open).toBe(false);
  expect(folded.querySelector("summary")?.textContent).toBe("1 lower-confidence finding");
  expect(host.textContent).toContain("Not shown: 1 finding that did not quote code in the change; 1 style note.");
  mock.request.mockResolvedValue(result([]));
  await click("Review again");
  expect(host.querySelector(".git-ai-review-empty")?.textContent).toBe("No actionable findings. This is the reviewer's opinion, not a guarantee.");
});

it("refuses to send too much, without a provider, or with AI turned off", async () => {
  const big: ReviewFile = { ...cache, hunks: [{ newStart: 1, newCount: 4000, lines: Array.from({ length: 4000 }, (_, index) => ({ kind: "+" as const, text: `const value${index} = compute(${index}, "padding padding");`, newLine: index + 1 })) }] };
  mock.collect.mockResolvedValue(source("staged", [big]));
  await render();
  expect(host.textContent).toContain("This is more than one review can send (94 KB).");
  expect(button("Review with AI")!.disabled).toBe(true);
  mock.collect.mockResolvedValue(source("staged", [cache]));
  mock.ready = false;
  await act(async () => root.unmount()); root = createRoot(host); await render();
  expect(host.textContent).toContain("Add an API key for Local in Settings, or choose another provider.");
  expect(button("Review with AI")!.disabled).toBe(true);
  mock.ready = true; mock.aiEnabled = false; await render();
  expect(host.textContent).toContain("AI features are turned off in Settings.");
  expect(button("Review with AI")!.disabled).toBe(true);
  expect(mock.request).not.toHaveBeenCalled();
});

it("says when a change is too large to read, and when a scope is empty", async () => {
  mock.collect.mockResolvedValue(source("staged", [], { tooLarge: true }));
  await render();
  expect(host.textContent).toContain("This change is larger than Glyph reads at once.");
  expect(button("Review with AI")!.disabled).toBe(true);
  mock.collect.mockResolvedValue(source("uncommitted", []));
  await act(async () => host.querySelectorAll<HTMLInputElement>("input[name='ai-review-scope']")[1]!.click()); await settle();
  expect(mock.collect).toHaveBeenLastCalledWith(expect.anything(), { scope: "uncommitted" });
  expect(host.textContent).toContain("There are no uncommitted changes.");
});

it("marks results out of date when the repository changes, and stops a review on request", async () => {
  await render(); await click("Review with AI");
  expect(host.textContent).not.toContain("The repository changed after this review.");
  await render(snapshot([gitFile("src/cache.ts"), gitFile("src/new.ts", "A")]));
  expect(host.textContent).toContain("The repository changed after this review. Findings may be out of date; review again.");
  let signal: AbortSignal | undefined;
  mock.request.mockImplementation((_reviewer, _scope, _branch, _files, value: AbortSignal) => { signal = value; return new Promise(() => {}); });
  await click("Review again");
  expect(host.textContent).toContain("Reviewing with Local · glyph-fixture…");
  await click("Stop");
  expect(signal?.aborted).toBe(true);
  expect(host.querySelector("[role='alert']")?.textContent).toBe("Review stopped. Nothing was shown from it.");
});

it("shows a reply it could not read as an error, with nothing from it", async () => {
  mock.request.mockRejectedValue(new Error("The reviewer's reply was not in the expected format, so Glyph showed nothing from it. Try again."));
  await render(); await click("Review with AI");
  expect(host.querySelector("[role='alert']")?.textContent).toMatch(/not in the expected format/);
  expect(host.querySelector(".git-ai-findings")).toBeNull();
});

const radio = (label: string) => [...host.querySelectorAll<HTMLLabelElement>(".git-ai-review-scope label")].find((node) => node.textContent?.startsWith(label))!.querySelector("input")!;
const pick = async (name: string, value: string) => {
  const select = host.querySelector<HTMLSelectElement>(`select[aria-label='${name}']`)!;
  await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
};

it("reviews one commit, newest first, or this branch against the usual base, and lets the person pick another", async () => {
  await render();
  await act(async () => radio("One commit").click()); await settle();
  expect(mock.collect).toHaveBeenLastCalledWith(expect.anything(), { scope: "commit", commit: A });
  const commits = host.querySelector<HTMLSelectElement>("select[aria-label='Commit to review']")!;
  expect([...commits.options].map((option) => option.textContent)).toEqual(["aaaaaaaa · Return null for a missing entry", "bbbbbbbb · Add the cache"]);
  await pick("Commit to review", B);
  expect(mock.collect).toHaveBeenLastCalledWith(expect.anything(), { scope: "commit", commit: B });
  expect(radio("One commit").closest("label")!.textContent).toBe("One commit · bbbbbbbb");

  await act(async () => radio("This branch against another").click()); await settle();
  expect(mock.collect).toHaveBeenLastCalledWith(expect.anything(), { scope: "branch", base: "refs/remotes/origin/main" });
  const bases = host.querySelector<HTMLSelectElement>("select[aria-label='Branch to compare with']")!;
  expect([...bases.querySelectorAll("optgroup")].map((group) => [group.label, [...group.querySelectorAll("option")].map((option) => option.textContent)])).toEqual([["Local branches", ["main"]], ["Remote branches", ["origin/main"]]]);
  expect(host.textContent).toContain("Compares this branch's commits with origin/main as last fetched, from where they diverged. Uncommitted changes are not included, and a pull request may differ");
  await pick("Branch to compare with", "refs/heads/main");
  expect(mock.collect).toHaveBeenLastCalledWith(expect.anything(), { scope: "branch", base: "refs/heads/main" });
  expect(host.textContent).toContain("Compares this branch's commits with main, from where they diverged. Uncommitted changes are not included.");
  expect(host.textContent).not.toContain("main as last fetched");
  // A commit or branch review is too large to read in part: it says what to do instead.
  mock.collect.mockResolvedValue({ ...source("staged", [], { tooLarge: true }), scope: "branch" });
  await pick("Branch to compare with", "refs/remotes/origin/main");
  expect(host.textContent).toContain("Review its commits one at a time instead.");
  expect(host.querySelector("select[aria-label='Commit to review']")).toBeNull();
});

it("opens on a requested commit or base, even one the lists do not hold, and says when there is no other branch", async () => {
  await render(snapshot(), { kind: "commit", commit: C });
  expect(radio("One commit").checked).toBe(true);
  expect(mock.collect).toHaveBeenCalledWith(expect.anything(), { scope: "commit", commit: C });
  expect(host.querySelector<HTMLSelectElement>("select[aria-label='Commit to review']")!.value).toBe(C);
  await act(async () => root.unmount()); root = createRoot(host);
  await render(snapshot(), { kind: "branch", base: "refs/remotes/upstream/release" });
  expect(radio("This branch against another").checked).toBe(true);
  expect(mock.collect).toHaveBeenLastCalledWith(expect.anything(), { scope: "branch", base: "refs/remotes/upstream/release" });
  expect(host.querySelector<HTMLSelectElement>("select[aria-label='Branch to compare with']")!.value).toBe("refs/remotes/upstream/release");
  await act(async () => root.unmount()); root = createRoot(host);
  mock.collect.mockClear();
  mock.choices.mockResolvedValue({ commits: [], branches: [], defaultBase: null });
  await render();
  await act(async () => radio("This branch against another").click()); await settle();
  expect(host.querySelector("[role='alert']")?.textContent).toBe("There is no other branch to compare with.");
  expect(mock.collect).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ scope: "branch" }));
});

it("reviews selected editor code by its path in the repository, and refuses code from elsewhere", async () => {
  const code = "const entry = store.get(key);\nif (entry === undefined) return null;\n";
  mock.collect.mockImplementation(async (_repo, target) => ({ scope: "selection", target, files: [selectionFile("src/cache.ts", 41, code)], unread: [], tooLarge: false, heading: "Review lines 41–42 of src/cache.ts as they are now." }));
  mock.request.mockResolvedValue(parseReviewReply(JSON.stringify({ findings: [finding({ line: 42, path: "src/cache.ts" }), finding({ evidence: "dropTables();" })] }), [selectionFile("src/cache.ts", 41, code)]));
  // Git names the repository /private/tmp/…; the editor may hold the file as /tmp/….
  await render({ ...snapshot(), repoRoot: "/private/tmp/repo" }, { kind: "selection", file: "/tmp/repo/src/cache.ts", startLine: 41, text: code });
  expect(radio("Selected code").checked).toBe(true);
  expect(radio("Selected code").closest("label")!.textContent).toBe("Selected code · src/cache.ts:41–42");
  expect(mock.collect).toHaveBeenCalledWith(expect.anything(), { scope: "selection", path: "src/cache.ts", startLine: 41, text: code });
  expect(host.querySelector(".git-ai-review-file")?.textContent).toContain("2 lines");
  await click("Review with AI");
  expect(host.querySelector(".git-ai-evidence")?.textContent).toBe("   42   if (entry === undefined) return null;\n");
  expect(host.textContent).toContain("Not shown: 1 finding that did not quote the selected code.");
  await click("Open src/cache.ts:42");
  expect(onOpenFile).toHaveBeenCalledWith("/tmp/repo/src/cache.ts", "cache.ts");

  await act(async () => root.unmount()); root = createRoot(host);
  mock.collect.mockClear();
  await render(snapshot(), { kind: "selection", file: "/elsewhere/notes.ts", startLine: 1, text: code });
  expect(radio("Selected code").closest("label")!.textContent).toBe("Selected code · not in this repository");
  expect(host.querySelector("[role='alert']")?.textContent).toBe("That file is not in repo, the repository Source Control shows. Open its folder first.");
  expect(mock.collect).not.toHaveBeenCalled();
  expect(button("Review with AI")!.disabled).toBe(true);
});

it("opens a pull request at the head that was read, and binds its findings to that head", async () => {
  const head = "c".repeat(40);
  const pullSource = { ...source("staged", [cache]), scope: "pull" as const, target: { scope: "pull" as const, number: 7, head, base: "refs/remotes/origin/main" }, heading: "Review pull request #7 at its head cccccccc.", linesAt: "cccccccc" };
  mock.collect.mockImplementation(async (_repo: unknown, target: { scope: string }) => target.scope === "pull" ? pullSource : source("staged", [cache]));
  await render(snapshot(), { kind: "pull", number: 7, head, base: "refs/remotes/origin/main" });
  expect(radio("Pull request #7").checked).toBe(true);
  expect(host.textContent).toContain("Pull request #7 · head cccccccc against origin/main");
  expect(host.textContent).toContain("Reviews #7 at the head you read, cccccccc, fetched to refs/glyph/pull/7, from where it diverged from origin/main as last fetched.");
  expect(mock.collect).toHaveBeenCalledWith(expect.anything(), { scope: "pull", number: 7, head, base: "refs/remotes/origin/main" });
  // Nothing is sent before the press.
  expect(mock.request).not.toHaveBeenCalled();
  await click("Review with AI");
  expect(mock.request).toHaveBeenCalledTimes(1);
  expect(host.querySelector(".git-ai-review-results .git-action-hint")?.textContent).toMatch(/Line numbers are as of cccccccc; the files may have changed since\.$/);
  await act(async () => (host.querySelectorAll<HTMLButtonElement>(".git-ai-finding-actions button")[0]!).click());
  expect(mock.composer.mock.calls[0]![0]).toContain("Line numbers are as of cccccccc");
  // A finding drafted as a comment on the pull request, at the head reviewed: the text, its line, nothing published.
  const shown = (await (mock.request.mock.results[0]!.value as Promise<ReturnType<typeof result>>)).findings[0]!;
  onDraftComment.mockClear();
  await click("Draft a comment on #7…");
  expect(onDraftComment).toHaveBeenCalledExactlyOnceWith(7, { head, path: shown.path, line: shown.line, text: `${shown.title}\n\n${shown.explanation}\n\nSuggested correction: ${shown.suggestion}` });
  // The staged changes reviewed from the same panel: their findings are not the pull request's.
  await act(async () => radio("Staged changes").click()); await settle();
  await click("Review again");
  expect(mock.request).toHaveBeenCalledTimes(2);
  expect(host.querySelectorAll(".git-ai-finding").length).toBeGreaterThan(0);
  expect(host.textContent).not.toContain("Draft a comment");
  // Without a pull request's request, the choice is not offered, nor drafting.
  await act(async () => root.unmount()); root = createRoot(host);
  mock.collect.mockResolvedValue(source("staged", [cache]));
  await render();
  expect(host.textContent).not.toContain("Pull request #");
  await click("Review with AI");
  expect(host.querySelectorAll(".git-ai-finding").length).toBeGreaterThan(0);
  expect(host.textContent).not.toContain("Draft a comment");
});

it("says which revision a commit review's line numbers belong to, in the results and in a fix request", async () => {
  mock.collect.mockResolvedValue({ ...source("staged", [cache]), scope: "commit", target: { scope: "commit", commit: A }, heading: "Review commit aaaaaaaa (Return null for a missing entry). Line numbers are as of that commit.", linesAt: "aaaaaaaa" });
  await render(snapshot(), { kind: "commit", commit: A });
  await click("Review with AI");
  expect(host.querySelector(".git-ai-review-results .git-action-hint")?.textContent).toMatch(/Line numbers are as of aaaaaaaa; the files may have changed since\.$/);
  await act(async () => (host.querySelectorAll<HTMLButtonElement>(".git-ai-finding-actions button")[0]!).click());
  expect(mock.composer.mock.calls[0]![0]).toContain("Line numbers are as of aaaaaaaa; the files may have changed since.");
});
