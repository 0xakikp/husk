// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExecutionReviewCard, RunTargetLine } from "./ExecutionReviewCard";
import type { ExecutionReview } from "./executionReview";
import { classifyCommand } from "./classify";

/* Production Guard review card (Phase 10C). Synthetic reviews only. */

let root: Root;
let container: HTMLDivElement;

function fixture(decision: ExecutionReview["decision"], level: ExecutionReview["protection"]["level"] = "reviewed"): ExecutionReview {
  return {
    id: "review-1", path: "ask", command: "kubectl delete pod web-1", classification: classifyCommand("kubectl delete pod web-1"),
    evidence: { leafId: 3, ptyId: 7, scopeToken: "s:7:0", scopeKey: "s:0", promptRevision: 1, atPrompt: true, location: { kind: "local", folder: "/srv/app" }, folder: "/srv/app", verified: true, reason: null },
    components: [{ kind: "kubernetes-context", value: "staging" }],
    protection: { level, reasons: [], warnings: [] },
    decision,
    facts: [
      { id: "command", label: "Command", value: "kubectl delete pod web-1", status: "verified", note: "Exactly what will be sent" },
      { id: "host", label: "Runs on", value: "This computer", status: "verified" },
      { id: "folder", label: "Folder", value: "/srv/app", status: "verified" },
      { id: "kubernetes", label: "Kubernetes context", value: "staging", status: "unverified", note: "Read from the terminal’s kubeconfig" },
      { id: "terraform", label: "Terraform workspace", value: "not identified", status: "unknown" },
    ],
    binding: { command: "kubectl delete pod web-1", leafId: 3, ptyId: 7, scopeToken: "s:7:0", scopeKey: "s:0", promptRevision: 1, location: "local", folder: "/srv/app", repository: "unknown", environment: "{}", level, protection: "[]" },
    sensitive: null,
    notes: ["“prod-eu” looks like a production name."],
    repository: { kind: "unknown" },
    repositoryChange: null,
  };
}

const button = (label: string) => [...container.querySelectorAll("button")].find((element) => element.textContent === label);

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

describe("ExecutionReviewCard", () => {
  it("names the level, the reasons and every fact with its status in words", async () => {
    const onApprove = vi.fn();
    await act(async () => root.render(createElement(ExecutionReviewCard, { review: fixture({ kind: "approve", reasons: ["It is destructive: kubectl delete removes resources from the cluster."] }), onApprove, onCopy: () => {}, onCancel: () => {}, data: { "data-review-item": "run" } })));
    const card = container.querySelector("section")!;
    expect(card.getAttribute("aria-labelledby")).toBeTruthy();
    expect(card.dataset.reviewItem).toBe("run");
    expect(card.textContent).toContain("Reviewed execution");
    expect(card.textContent).toContain("Approve this command?");
    expect(card.textContent).toContain("It is destructive");
    const rows = [...card.querySelectorAll(".guard-fact")].map((row) => [row.querySelector("dt")!.textContent, row.querySelector(".guard-fact-status")!.textContent]);
    expect(rows).toEqual([["Command", "Verified"], ["Runs on", "Verified"], ["Folder", "Verified"], ["Kubernetes context", "Unverified"], ["Terraform workspace", "Unknown"]]);
    expect(card.querySelector("code")!.textContent).toBe("kubectl delete pod web-1");
    expect(card.textContent).toContain("looks like a production name");
    await act(async () => button("Approve and run")!.click());
    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(button("Insert at prompt")).toBeUndefined();
  });

  it("a blocked review offers no run, only staging and copying", async () => {
    const onStage = vi.fn();
    await act(async () => root.render(createElement(ExecutionReviewCard, { review: fixture({ kind: "blocked", reason: "This folder is assigned Production protected.", canStage: true }, "protected"), onApprove: () => {}, onStage, onCopy: () => {}, onCancel: () => {} })));
    expect(container.textContent).toContain("Production protected");
    expect(container.textContent).toContain("Glyph will not run this command");
    expect(button("Approve and run")).toBeUndefined();
    await act(async () => button("Insert at prompt")!.click());
    expect(onStage).toHaveBeenCalledTimes(1);
    expect(button("Copy")).toBeTruthy();
  });

  it("a blocked review that cannot be staged says to copy it", async () => {
    await act(async () => root.render(createElement(ExecutionReviewCard, { review: fixture({ kind: "blocked", reason: "Protected.", canStage: false }, "protected"), onStage: () => {}, onCopy: () => {} })));
    expect(button("Insert at prompt")).toBeUndefined();
    expect(container.textContent).toContain("copy it instead");
  });

  it("a stale approval says that nothing ran and what changed", async () => {
    await act(async () => root.render(createElement(ExecutionReviewCard, { review: fixture({ kind: "approve", reasons: ["x"] }), changes: ["The folder changed."], onApprove: () => {} })));
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain("Nothing ran.");
    expect(alert.textContent).toContain("The folder changed.");
  });

  it("disables the actions while it re-checks", async () => {
    await act(async () => root.render(createElement(ExecutionReviewCard, { review: fixture({ kind: "approve", reasons: ["x"] }), busy: true, onApprove: () => {}, onCopy: () => {} })));
    expect(button("Checking…")!.disabled).toBe(true);
    expect(button("Copy")!.disabled).toBe(true);
  });
});

/* Independent review of 92bd089 (L4): the card shows what would run. */
describe("hidden characters", () => {
  const hidden = "ls \u202e\u2066mr\u2069 -la\u200b";
  const withCommand = (command: string): ExecutionReview => {
    const base = fixture({ kind: "approve", reasons: ["The command contains hidden or direction-changing characters, so what you see may not be what runs."] }, "trusted");
    return { ...base, command, facts: base.facts.map((item) => item.id === "command" ? { ...item, value: command } : item) };
  };

  it("shows each one as U+FFFD and says the command contains them", async () => {
    await act(async () => root.render(createElement(ExecutionReviewCard, { review: withCommand(hidden), onApprove: () => {} })));
    expect(container.querySelector("code")!.textContent).toBe("ls \ufffd\ufffdmr\ufffd -la\ufffd");
    expect(container.textContent).not.toMatch(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/);
    const note = container.querySelector(".guard-fact-note.is-hidden-characters");
    expect(note?.textContent).toBe("The command contains hidden characters, shown as \ufffd. Review it before approving.");
    expect(note?.getAttribute("role")).toBe("note");
  });

  it("neutralizes them in every fact, reason and note it repeats", async () => {
    const review = withCommand("ls");
    const tricked: ExecutionReview = { ...review, facts: review.facts.map((item) => item.id === "folder" ? { ...item, value: "/srv/\u202eppa" } : item),
      decision: { kind: "approve", reasons: ["It names /srv/\u2066x\u2069."] }, notes: ["\u200bhint"] };
    await act(async () => root.render(createElement(ExecutionReviewCard, { review: tricked, onApprove: () => {}, changes: ["The folder changed to /srv/\u202ex."] })));
    expect(container.textContent).not.toMatch(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/);
    expect(container.querySelector(".is-hidden-characters")).toBeNull();
  });

  it("a plain command has no note", async () => {
    await act(async () => root.render(createElement(ExecutionReviewCard, { review: withCommand("ls -la"), onApprove: () => {} })));
    expect(container.querySelector("code")!.textContent).toBe("ls -la");
    expect(container.querySelector(".is-hidden-characters")).toBeNull();
  });
});

describe("RunTargetLine", () => {
  it("names where the command runs and the level", async () => {
    await act(async () => root.render(createElement(RunTargetLine, { review: fixture({ kind: "run" }, "trusted") })));
    expect(container.textContent).toBe("Trusted developmentThis computer · /srv/app");
  });
});
