import type { ProjectLensSnapshot } from "./projectLens";
import { whereOnGit } from "./projectLensSummary";
import { changesLabel } from "../git/repositoryWording";

/* Contextual conversation starters (Phase 08B). Built only from state Glyph
 * already observed locally: the focused pane's last exit code and the
 * Project Lens snapshot. A starter fills the input and may attach context
 * through the normal guarded paths; it never sends, and nothing here calls
 * a provider. No starter appears without the evidence it refers to. */

export type ConversationStarter = {
  id: "explain-failure" | "review-changes" | "run-tests" | "ask-terminal";
  label: string;
  detail: string;
  prompt: string;
  attach: "terminal" | "project" | null;
};

const TEST_SCRIPT = /^(test|tests|check|verify)(:|$)/;

export function conversationStarters(input: {
  cwdName: string | null;
  lastExit: number | null;
  lastCommand?: string;
  snapshot: ProjectLensSnapshot | null;
  aiEnabled: boolean;
}): ConversationStarter[] {
  if (!input.aiEnabled) return [];
  const starters: ConversationStarter[] = [];
  if (input.cwdName && input.lastExit !== null && input.lastExit !== 0) {
    starters.push({
      id: "explain-failure",
      label: "Explain the last failure",
      detail: `Exited with ${input.lastExit} in ${input.cwdName} · attaches this pane's output for review`,
      prompt: "Explain why the last command in the attached terminal output failed and how to fix it.",
      attach: "terminal",
    });
  }
  const snapshot = input.snapshot;
  if (snapshot?.git.isRepository && snapshot.git.changedFiles > 0) {
    const count = snapshot.git.changedFiles;
    starters.push({
      id: "review-changes",
      label: `Review my ${changesLabel(count)}`,
      detail: `${whereOnGit(snapshot.git)} · attaches the project summary`,
      prompt: "Using the attached Project Lens snapshot, help me review my uncommitted changes and point out anything risky.",
      attach: "project",
    });
  }
  const test = snapshot?.scripts.find((script) => TEST_SCRIPT.test(script.name));
  if (test) {
    starters.push({
      id: "run-tests",
      label: `Work through the ${test.name} script`,
      detail: `${test.command.length > 48 ? `${test.command.slice(0, 47)}…` : test.command} · attaches the project summary`,
      prompt: `Using the attached Project Lens snapshot, help me run the ${test.name} script and understand its results.`,
      attach: "project",
    });
  }
  if (!starters.length && input.cwdName && !snapshot) {
    starters.push({
      id: "ask-terminal",
      label: "Ask about this terminal",
      detail: `${input.cwdName} · attaches this pane's output for review`,
      prompt: "Looking at the attached terminal output, ",
      attach: "terminal",
    });
  }
  return starters.slice(0, 3);
}
