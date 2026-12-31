import { openComposer } from "../ai/bubbleStore";
import { setPendingRunAttachment, type CommandRun } from "../ai/terminalContext";

export const INVESTIGATE_PROMPT = "Help me investigate this command failure. What went wrong, and what is the smallest safe next step?";

/** Open Ask Glyph with a command and its output attached and a drafted
 *  question (none when `prompt` is null, so the person writes their own).
 *  Nothing is sent until the person reviews it and presses Enter. */
export function investigateCommand(run: CommandRun, prompt: string | null = INVESTIGATE_PROMPT) {
  setPendingRunAttachment(run);
  openComposer(prompt ?? undefined);
  /* Every open composer attaches a copy; the slot has done its job once
     they've had a render cycle to read it. */
  window.setTimeout(() => setPendingRunAttachment(null), 800);
}
