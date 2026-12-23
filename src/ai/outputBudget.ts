/* Reply budget (operator decision 2026-12-23): decoupled from edit access and
 * chosen from the task, the provider and the model.
 *
 *   conversation  2,048   ordinary answers
 *   analysis      8,192   long read-only reviews, audits and architecture
 *                         analysis over attached code or a selected workspace
 *   edit         16,384   whole-file writes and multi-file changes
 *
 * Cost controls are kept: 16,384 stays the hard ceiling, a model's own output
 * limit lowers it when the registry knows one, and subscription CLIs manage
 * their own limits so no budget is sent to them. Tokens are billed as
 * generated, so a budget is a ceiling, not a spend. Nothing here calls a
 * provider. */
import { DEFAULT_OUTPUT_TOKENS, EDIT_OUTPUT_TOKENS } from "./client";

export type ReplyTask = "conversation" | "analysis" | "edit";
export const ANALYSIS_OUTPUT_TOKENS = 8_192;
const BUDGET: Record<ReplyTask, number> = { conversation: DEFAULT_OUTPUT_TOKENS, analysis: ANALYSIS_OUTPUT_TOKENS, edit: EDIT_OUTPUT_TOKENS };

const ANALYSIS_REQUEST = /\b(review|audit|architecture|architect|analy[sz]e|analysis|walk (?:me )?through|deep dive|trace (?:the|how)|explain (?:how|the (?:code|codebase|design|module|flow))|summari[sz]e (?:the )?(?:repo|repository|project|codebase|changes|diff))\b/i;

/** The task a request represents. Edit access always means an edit budget;
 *  otherwise a review-style request over real code context is analysis. */
export function replyTask(input: { editAccess: boolean; prompt: string; hasCodeContext: boolean; taskMode?: boolean }): ReplyTask {
  if (input.editAccess) return "edit";
  if ((input.taskMode || ANALYSIS_REQUEST.test(input.prompt)) && input.hasCodeContext) return "analysis";
  return "conversation";
}

export type ReplyBudget = { task: ReplyTask; tokens: number | undefined; reason: string };

/** The budget to send, or undefined tokens for subscription CLIs. */
export function replyBudget(input: { task: ReplyTask; providerKind: string; modelMaxOutput?: number }): ReplyBudget {
  if (input.providerKind === "cli") return { task: input.task, tokens: undefined, reason: "Set by the signed-in CLI" };
  let tokens = BUDGET[input.task];
  let reason = input.task === "edit" ? "Edits" : input.task === "analysis" ? "Read-only analysis" : "Conversation";
  if (input.modelMaxOutput && Number.isFinite(input.modelMaxOutput) && input.modelMaxOutput < tokens) {
    tokens = Math.max(256, Math.floor(input.modelMaxOutput));
    reason += " · model limit";
  }
  return { task: input.task, tokens, reason };
}
