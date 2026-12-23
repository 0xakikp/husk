import { COMMAND_SPECS, type FlagSpec } from "./commandSpecs";

/**
 * Command Composer provider (Phase 10A): deterministic completion from local
 * command specifications. It reads only the text already typed, runs nothing,
 * and declines whenever it cannot be sure of the shell syntax (an open quote,
 * command substitution, a heredoc), rather than claiming to understand it.
 */
export type ComposerCandidate = { command: string; detail: string };

const MAX = 6;

type Token = { text: string; quoted: boolean };

/** Split the final simple command of `input` into words. Returns null when the
 * text is not plain enough to complete reliably. */
export function lastSimpleCommand(input: string): { tokens: Token[]; trailingSpace: boolean } | null {
  let quote: "'" | '"' | null = null;
  let segmentStart = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"') i++;
      continue;
    }
    if (ch === "\\") { i++; continue; }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (ch === "`" || (ch === "$" && input[i + 1] === "(") || (ch === "<" && input[i + 1] === "<")) return null;
    if (ch === "|" || ch === ";" || ch === "&") segmentStart = i + 1;
  }
  if (quote) return null;
  const segment = input.slice(segmentStart);
  const tokens: Token[] = [];
  const re = /(?:[^\s'"\\]|\\.|'[^']*'|"(?:[^"\\]|\\.)*")+/g;
  for (const match of segment.matchAll(re)) tokens.push({ text: match[0], quoted: /['"\\]/.test(match[0]) });
  return { tokens, trailingSpace: /\s$/.test(segment) || segment === "" };
}

const isAssignment = (word: string) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word);

export function composeSuggestions(input: string): ComposerCandidate[] {
  if (!input.trim()) return [];
  const parsed = lastSimpleCommand(input);
  if (!parsed) return [];
  const words = parsed.tokens.map((t) => t.text);
  // Skip leading VAR=value assignments and a sudo prefix.
  let start = 0;
  while (start < words.length && isAssignment(words[start])) start++;
  if (words[start] === "sudo") start++;
  const name = words[start];
  if (!name) return [];
  const spec = COMMAND_SPECS[name];
  if (!spec) return [];

  const complete = words.slice(start + 1);
  const partial = parsed.trailingSpace ? "" : complete.pop() ?? null;
  if (partial === null) return []; // still typing the command name itself
  if (parsed.tokens[parsed.tokens.length - 1]?.quoted && !parsed.trailingSpace) return [];

  const used = new Set(complete);
  const out: ComposerCandidate[] = [];
  const offer = (word: string, detail: string) => {
    if (!word.startsWith(partial) || word === partial || used.has(word)) return;
    out.push({ command: input + word.slice(partial.length), detail });
  };

  const sub = spec.subcommands;
  const positional = complete.filter((w) => !w.startsWith("-"));
  if (sub && positional.length === 0 && !partial.startsWith("-")) {
    for (const [word, info] of Object.entries(sub)) offer(word, info.description);
    return out.slice(0, MAX);
  }

  const subName = sub ? positional[0] : undefined;
  const subSpec = subName ? sub?.[subName] : undefined;
  if (sub && !subSpec) return []; // unknown subcommand: make no claim
  const options: FlagSpec[] = [...(subSpec?.flags ?? []), ...(spec.flags ?? [])];
  const wantsFlag = partial.startsWith("-");
  // Word options (e.g. `git stash list`) only directly after the subcommand.
  const wordSlot = positional.length === (sub ? 1 : 0);
  const seen = new Set<string>();
  for (const option of options) {
    if (seen.has(option.name)) continue;
    seen.add(option.name);
    const isFlag = option.name.startsWith("-");
    if (isFlag !== wantsFlag && !(partial === "" && isFlag)) continue;
    if (!isFlag && !wordSlot) continue;
    offer(option.name, option.description);
  }
  return out.slice(0, MAX);
}
