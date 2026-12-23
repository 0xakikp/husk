// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ collect: vi.fn(), request: vi.fn(), composer: vi.fn(), aiEnabled: true, ready: true }));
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
    currentReviewer: () => ({ config: { provider: { id: "local", label: "Local" }, model: "glyph-fixture", apiKey: "", baseURL: "" }, label: "Local · glyph-fixture", ready: mock.ready, billing: "Sent to the endpoint you configured." }),
  };
});
import { AiReviewPanel } from "./AiReviewPanel";
import { parseReviewReply, parseUnifiedDiff, type ReviewFile } from "./aiReview";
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

let host: HTMLDivElement; let root: Root;
const onClose = vi.fn(); const onOpenFile = vi.fn();
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks(); mock.aiEnabled = true; mock.ready = true;
  mock.collect.mockReset().mockResolvedValue({ scope: "staged", files: [cache, other, secret, lock], unread: [], tooLarge: false });
  mock.request.mockReset().mockResolvedValue(result([finding({})]));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const render = async (repo = snapshot()) => { await act(async () => root.render(<AiReviewPanel snapshot={repo} onClose={onClose} onOpenFile={onOpenFile} />)); };
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.trim() === label || node.getAttribute("aria-label") === label);
const click = async (label: string) => { const target = button(label); expect(target, label).toBeDefined(); await act(async () => target!.click()); await settle(); };
const checkbox = (path: string) => [...host.querySelectorAll<HTMLLabelElement>(".git-ai-review-file")].find((label) => label.textContent?.includes(path))!.querySelector("input")!;

it("reads the change locally and shows what is sent before anything is", async () => {
  await render();
  expect(mock.collect).toHaveBeenCalledWith(expect.objectContaining({ repoRoot: "/repo" }), "staged");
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
  const [, scope, branch, files, signal] = mock.request.mock.calls[0]!;
  expect([scope, branch]).toEqual(["staged", "feature"]);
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
  mock.collect.mockResolvedValue({ scope: "staged", files: [big], unread: [], tooLarge: false });
  await render();
  expect(host.textContent).toContain("This is more than one review can send (94 KB).");
  expect(button("Review with AI")!.disabled).toBe(true);
  mock.collect.mockResolvedValue({ scope: "staged", files: [cache], unread: [], tooLarge: false });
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
  mock.collect.mockResolvedValue({ scope: "staged", files: [], unread: [], tooLarge: true });
  await render();
  expect(host.textContent).toContain("This change is larger than Glyph reads at once.");
  expect(button("Review with AI")!.disabled).toBe(true);
  mock.collect.mockResolvedValue({ scope: "uncommitted", files: [], unread: [], tooLarge: false });
  await act(async () => host.querySelectorAll<HTMLInputElement>("input[name='ai-review-scope']")[1]!.click()); await settle();
  expect(mock.collect).toHaveBeenLastCalledWith(expect.anything(), "uncommitted");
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
