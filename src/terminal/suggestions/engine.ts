import { isSingleLineCommand } from "../../ai/terminalContext";
import { composeSuggestions } from "./composer";

/**
 * The one terminal suggestion engine (Phase 10A, extending the original
 * history autocomplete). Providers only contribute candidates; this module
 * owns filtering, ranking and the acceptance contract, so no provider can add
 * its own dropdown or key handling.
 *
 * Acceptance appends `command.slice(input.length)`, so every candidate must
 * start with exactly what was typed and stay a single line (Phase 09).
 */
export type SuggestionSource = "saved" | "history" | "composer";

export type Suggestion = {
  command: string;
  highlight: string;
  rest: string;
  source: SuggestionSource;
  detail?: string;
};

export type SuggestionInputs = {
  input: string;
  /** Commands run in this terminal, most recent first. */
  session: readonly string[];
  /** Shell history, most recent first, already de-duplicated. */
  history: readonly string[];
  /** Saved single-step commands: name and command. */
  saved: readonly { name: string; command: string }[];
  composer: boolean;
  limit?: number;
};

const LIMITS: Record<SuggestionSource, number> = { saved: 2, history: 4, composer: 6 };

export function rankSuggestions({ input, session, history, saved, composer, limit = 6 }: SuggestionInputs): Suggestion[] {
  if (!input) return [];
  const out: Suggestion[] = [];
  const taken = new Set<string>();
  const add = (command: string, source: SuggestionSource, detail?: string) => {
    if (out.length >= limit || taken.has(command)) return false;
    if (!command.startsWith(input) || command === input || !isSingleLineCommand(command)) return false;
    taken.add(command);
    out.push({ command, highlight: input, rest: command.slice(input.length), source, ...(detail ? { detail } : {}) });
    return true;
  };
  const fill = (source: SuggestionSource, items: Iterable<{ command: string; detail?: string }>) => {
    let count = 0;
    for (const item of items) {
      if (count >= LIMITS[source]) break;
      if (add(item.command, source, item.detail)) count++;
    }
  };

  // Deliberately saved commands first, then what was actually run (this
  // session's commands are the most recent), then specification completions.
  fill("saved", saved.map((s) => ({ command: s.command, detail: s.name })));
  fill("history", (function* () { for (const c of session) yield { command: c }; for (const c of history) yield { command: c }; })());
  if (composer) fill("composer", composeSuggestions(input));
  return out;
}
