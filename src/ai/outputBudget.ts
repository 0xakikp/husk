/* Reply budget (operator decisions 2026-12-23): adaptive defaults chosen from
 * the request, the provider and the model, never from edit access alone.
 *
 *                 adaptive   concise   extended
 *   conversation    4,096     2,048     16,384
 *   analysis        8,192     2,048     16,384   reviews, audits, architecture,
 *                                                detailed technical questions
 *                                                (with or without attached code)
 *   edit           16,384    16,384     16,384   whole-file and multi-file changes
 *
 * Cost awareness: 16,384 stays the hard ceiling; a model's own output limit
 * lowers it when known; subscription CLIs manage their own limits, so no
 * budget is sent to them. Tokens are billed as generated, so a budget is a
 * ceiling, not a spend. Concise never shrinks edits (that would truncate
 * files). Nothing here calls a provider. */
import { DEFAULT_OUTPUT_TOKENS, EDIT_OUTPUT_TOKENS } from "./client";

export type ReplyTask = "conversation" | "analysis" | "edit";
export const ANALYSIS_OUTPUT_TOKENS = 8_192;
export const CONVERSATION_OUTPUT_TOKENS = 4_096;
export type ReplyLength = "concise" | "adaptive" | "extended";
const BUDGET: Record<ReplyLength, Record<ReplyTask, number>> = {
  adaptive: { conversation: CONVERSATION_OUTPUT_TOKENS, analysis: ANALYSIS_OUTPUT_TOKENS, edit: EDIT_OUTPUT_TOKENS },
  concise: { conversation: DEFAULT_OUTPUT_TOKENS, analysis: DEFAULT_OUTPUT_TOKENS, edit: EDIT_OUTPUT_TOKENS },
  extended: { conversation: EDIT_OUTPUT_TOKENS, analysis: EDIT_OUTPUT_TOKENS, edit: EDIT_OUTPUT_TOKENS },
};
/* Detailed technical requests that deserve room even without attached code:
   design, comparison, step-by-step, write-a-script and migration questions, or
   simply a long, specific question. */
const DETAILED_TECHNICAL = /\b(design|trade-?offs?|compare|comparison|step[- ]by[- ]step|in detail|detailed|thorough|migrat(?:e|ion)|implement|write (?:a|an|the) (?:script|function|module|class|service|program|test|config|dockerfile|workflow|query)|best practices?|pros and cons|deep dive|debug(?:ging)?|root cause)\b/i;
const DETAILED_LENGTH = 600;

const ANALYSIS_REQUEST = /\b(review|audit|architecture|architect|analy[sz]e|analysis|walk (?:me )?through|deep dive|trace (?:the|how)|explain (?:how|the (?:code|codebase|design|module|flow))|summari[sz]e (?:the )?(?:repo|repository|project|codebase|changes|diff))\b/i;

/** The task a request represents. Edit access always means an edit budget;
 *  otherwise a review-style request over real code context is analysis. */
export function replyTask(input: { editAccess: boolean; prompt: string; hasCodeContext: boolean; taskMode?: boolean }): ReplyTask {
  if (input.editAccess) return "edit";
  if ((input.taskMode || ANALYSIS_REQUEST.test(input.prompt)) && input.hasCodeContext) return "analysis";
  // Detailed technical conversations qualify without attached code, too.
  if (DETAILED_TECHNICAL.test(input.prompt) || input.prompt.trim().length >= DETAILED_LENGTH) return "analysis";
  return "conversation";
}

export type ReplyBudget = { task: ReplyTask; tokens: number | undefined; reason: string };

/** The budget to send, or undefined tokens for subscription CLIs. */
export function replyBudget(input: { task: ReplyTask; providerKind: string; modelMaxOutput?: number; length?: ReplyLength }): ReplyBudget {
  if (input.providerKind === "cli") return { task: input.task, tokens: undefined, reason: "Set by the signed-in CLI" };
  const length: ReplyLength = input.length === "concise" || input.length === "extended" ? input.length : "adaptive";
  let tokens = BUDGET[length][input.task];
  let reason = input.task === "edit" ? "Edits" : input.task === "analysis" ? "Detailed or analytical request" : "Conversation";
  if (length !== "adaptive") reason += length === "extended" ? " · Extended replies preference" : " · Concise replies preference";
  if (input.modelMaxOutput && Number.isFinite(input.modelMaxOutput) && input.modelMaxOutput < tokens) {
    tokens = Math.max(256, Math.floor(input.modelMaxOutput));
    reason += " · model limit";
  }
  return { task: input.task, tokens, reason };
}
