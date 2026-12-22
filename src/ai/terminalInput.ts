/**
 * Terminal AI Input: `/ai <question>` typed at a shell prompt.
 *
 * Input ownership rules (Phase 08B, after the accidental-submission review):
 * - Only a draft that *starts with* `/ai ` at a verified shell prompt is
 *   intercepted. The prompt comes from shell integration (the session's
 *   PromptTracker), so running programs, TUIs, password prompts and shells
 *   without integration are never intercepted, and a command that merely
 *   contains "/ai " (`ls /ai x`, `git commit -m "fix /ai"`) runs normally.
 * - The draft is read from, and cleared in, the terminal that received the
 *   Enter, never whichever pane happens to be active.
 * - Nothing is sent: the question is staged in Ask Glyph's composer, where the
 *   user reviews it and presses Enter there. Submission to a provider always
 *   happens in the composer.
 */

type AiQueryListener = (query: string) => void;

let listener: AiQueryListener | null = null;

/** Register the listener that receives `/ai` questions to stage for review. */
export function setAiQueryListener(fn: AiQueryListener | null): void {
  listener = fn;
}

export type TerminalInputSource = {
  /** The editable input after a verified prompt, or null when the shell is
   *  not at a prompt that shell integration has confirmed. */
  readDraft: () => string | null;
  /** Writes to this terminal's PTY only. */
  write: (data: string) => void;
};

/** Returns the `/ai` question when `draft` is exactly an `/ai` request. */
export function aiQuestionFromDraft(draft: string | null): string | null {
  if (draft === null) return null;
  const match = /^\/ai\s+([\s\S]+)$/.exec(draft.trimStart());
  const question = match?.[1].trim();
  return question ? question : null;
}

/**
 * Intercept key data before it's sent to the PTY.
 * Returns the data that should actually be written to the PTY,
 * or `null` when the entire chunk should be swallowed.
 */
export function interceptTerminalInput(data: string, source: TerminalInputSource): string | null {
  // Only a lone Enter can submit. Pasted text that contains a newline is
  // never treated as an `/ai` request.
  if (data !== "\r" && data !== "\n" && data !== "\r\n") return data;
  if (!listener) return data;
  const question = aiQuestionFromDraft(source.readDraft());
  if (!question) return data;
  // Clear the shell's input line (readline: start of line, kill to end) so
  // the `/ai …` text never runs, then stage the question for review.
  source.write("\x01\x0b");
  listener(question);
  return null;
}
