/* Production Guard · the words a program receives (Phase 10C).
 *
 * The shell expands braces before a program sees its arguments, so the tool
 * rules read the expanded words: `find . -delete{,}` is `find . -delete
 * -delete`. bash drops the empty words a brace makes and zsh keeps them
 * (`{-delete,}` is one word to bash and two to zsh), so the classifier reads
 * both lists when they differ.
 *
 * A word whose value Glyph cannot know can be any word, including an option:
 * a word built when the command runs, or a file name pattern that could match
 * a name starting with "-" (`*.txt` matches a file called `-rf.txt`). Such a
 * word makes a read-only or changing verdict unknown, except where no value
 * could change it:
 *   - for a program with no option that runs, writes or sends anything;
 *   - after a "--" that ends the options of a program that honours it;
 *   - as the quoted value of an option that only takes text, such as a
 *     commit message.
 * printf reads no options after its format, so its arguments are text too. */

import type { ShellWord } from "./shellParse";
import { runtimeWord } from "./classifyArgs";
import { expandBraces, hasGlob, MAX_ALTERNATIVES } from "./glob";

/** More words than this after brace expansion are more than Glyph reads. */
export const MAX_ARGUMENTS = 256;

export type ArgumentLists = { bash: ShellWord[]; zsh: ShellWord[] };

function braceWord(text: string): ShellWord {
  if (hasGlob(text)) return { value: text, dynamic: true, splittable: true, quoted: false, pattern: true };
  if (/^~(?:\/|$)/.test(text)) return { value: text, dynamic: true, splittable: false, quoted: false, home: true };
  // ~user and ~+ are folders the shell looks up when the command runs.
  if (text.startsWith("~")) return { value: text, dynamic: true, splittable: false, quoted: false };
  return { value: text, dynamic: false, splittable: false, quoted: false };
}

/** The arguments after brace expansion, as bash and as zsh pass them; null
 *  when they expand into more words than Glyph reads. */
export function expandArguments(args: readonly ShellWord[]): ArgumentLists | null {
  const bash: ShellWord[] = [];
  const zsh: ShellWord[] = [];
  for (const word of args) {
    const alternatives = word.pattern === true ? expandBraces(word.value, MAX_ALTERNATIVES) : [word.value];
    if (!alternatives) return null;
    if (alternatives.length === 1 && alternatives[0] === word.value) {
      bash.push(word);
      zsh.push(word);
      continue;
    }
    for (const alternative of alternatives) {
      const expanded = braceWord(alternative);
      zsh.push(expanded);
      if (alternative !== "") bash.push(expanded);
    }
    if (zsh.length > MAX_ARGUMENTS) return null;
  }
  return { bash, zsh };
}

/** A file name pattern that could match a name starting with "-", which the
 *  program would read as an option: `*`, `?x`, `-delet?`, `[-a]*`. A pattern
 *  that starts with a folder (`./*`, `src/*`, `~/x*`) cannot. */
export function optionPattern(word: ShellWord): boolean {
  if (word.pattern !== true || !hasGlob(word.value)) return false;
  const text = word.value;
  const first = text[0];
  if (first === "-" || first === "*" || first === "?") return true;
  if (first !== "[") return false;
  const close = text.indexOf("]", 2);
  const body = close > 0 ? text.slice(1, close) : "";
  return body === "" || /^[!^]/.test(body) || body.includes("-");
}

const set = (...values: string[]): ReadonlySet<string> => new Set(values);

/** Programs with no option that runs, writes or sends anything, so any word
 *  given to them, even one that turns out to be an option, leaves their
 *  verdict as it is. */
export const OPTION_SAFE = set(
  "echo", "true", "false", ":", "pwd", "wc", "cat", "ls", "head", "tail", "grep", "egrep", "fgrep", "du", "df", "stat",
  "diff", "cmp", "cut", "nl", "rev", "tac", "od", "hexdump", "strings", "md5", "md5sum", "shasum", "sha1sum", "sha256sum",
  "sha512sum", "cksum", "basename", "dirname", "seq", "sleep", "uname", "which", "realpath", "readlink",
);

/** Programs that never open their arguments as files or folders: their
 *  words are not paths. */
export const NO_PATH = set(
  "echo", "printf", "true", "false", ":", "test", "[", "[[", "seq", "sleep", "kill", "pkill", "killall", "expr",
  "basename", "dirname", "which", "type", "let", "read", "getopts",
);

type OptionTable = {
  /** Options that take the next word as their value. */
  values: ReadonlySet<string>;
  /** Of those, the ones whose value is only text: never run, written, sent
   *  or opened as a file. */
  text?: ReadonlySet<string>;
  /** Options known to take no value. */
  flags?: ReadonlySet<string>;
  /** Any other option ends what Glyph can place: it might take a value. */
  strict?: boolean;
};

/** File tools that end their options at "--". None has an option that runs
 *  anything, so an option Glyph does not list only takes no value. */
const FILE_TOOLS: Readonly<Record<string, OptionTable>> = {
  rm: { values: set() }, rmdir: { values: set() }, unlink: { values: set() },
  mkdir: { values: set("-m", "--mode") },
  touch: { values: set("-r", "-t", "-d", "-A", "--reference", "--date") },
  chmod: { values: set() }, chown: { values: set() }, chgrp: { values: set() },
  cp: { values: set("-t", "-S", "--target-directory", "--suffix") },
  mv: { values: set("-t", "-S", "--target-directory", "--suffix") },
  ln: { values: set("-t", "-S", "--target-directory", "--suffix") },
};

const GIT_GLOBAL_VALUES = set("-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env");
const GIT_GLOBAL_FLAGS = set("-p", "-P", "--paginate", "--no-pager", "--bare", "--no-replace-objects", "--literal-pathspecs",
  "--glob-pathspecs", "--noglob-pathspecs", "--icase-pathspecs", "--no-optional-locks", "--no-advice", "--no-lazy-fetch");

const MESSAGE = ["-m", "--message"];

/** git subcommands whose options Glyph can place, so a quoted message or
 *  search text built at run time is only text, and "--" starts paths. */
const GIT_VERBS: Readonly<Record<string, OptionTable>> = {
  commit: {
    values: set(...MESSAGE, "-F", "--file", "-C", "--reuse-message", "-c", "--reedit-message", "--fixup", "--squash", "--author", "--date",
      "-t", "--template", "--cleanup", "--trailer", "--pathspec-from-file"),
    text: set(...MESSAGE, "--author", "--date", "--trailer"),
    flags: set("-a", "--all", "-p", "--patch", "-s", "--signoff", "--no-signoff", "-n", "--no-verify", "--verify", "--amend", "--no-edit",
      "-e", "--edit", "-i", "--include", "-o", "--only", "-q", "--quiet", "-v", "--verbose", "--dry-run", "--short", "--branch",
      "--porcelain", "--long", "-z", "--null", "--allow-empty", "--allow-empty-message", "--no-post-rewrite", "--reset-author",
      "--status", "--no-status", "-S", "--gpg-sign", "--no-gpg-sign", "--pathspec-file-nul", "-u", "--untracked-files"),
    strict: true,
  },
  tag: {
    values: set(...MESSAGE, "-F", "--file", "-u", "--local-user", "--cleanup", "--contains", "--no-contains", "--merged", "--no-merged",
      "--points-at", "--sort", "--format"),
    text: set(...MESSAGE, "--format"),
    flags: set("-a", "--annotate", "-s", "--sign", "--no-sign", "-f", "--force", "-d", "--delete", "-v", "--verify", "-l", "--list",
      "-e", "--edit", "-i", "--ignore-case", "--create-reflog", "--column", "--no-column"),
    strict: true,
  },
  merge: {
    values: set(...MESSAGE, "-F", "--file", "-s", "--strategy", "-X", "--strategy-option", "--into-name", "--cleanup"),
    text: set(...MESSAGE, "--into-name"),
    flags: set("--ff", "--no-ff", "--ff-only", "--squash", "--no-squash", "--commit", "--no-commit", "-e", "--edit", "--no-edit",
      "-q", "--quiet", "-v", "--verbose", "--stat", "-n", "--no-stat", "--abort", "--continue", "--quit", "--allow-unrelated-histories",
      "--no-verify", "--signoff", "--no-signoff", "--progress", "--no-progress", "--autostash", "--no-autostash", "--log", "--no-log"),
    strict: true,
  },
  stash: {
    values: set(...MESSAGE, "--pathspec-from-file"),
    text: set(...MESSAGE),
    flags: set("-p", "--patch", "-k", "--keep-index", "--no-keep-index", "-u", "--include-untracked", "-a", "--all", "-q", "--quiet",
      "-S", "--staged", "--pathspec-file-nul", "--index"),
    strict: true,
  },
  add: {
    values: set("--chmod", "--pathspec-from-file"),
    flags: set("-A", "--all", "--no-all", "-u", "--update", "-f", "--force", "-p", "--patch", "-i", "--interactive", "-n", "--dry-run",
      "-v", "--verbose", "-N", "--intent-to-add", "--ignore-errors", "--ignore-missing", "--renormalize", "--refresh", "--sparse",
      "--ignore-removal", "--no-ignore-removal", "--pathspec-file-nul", "-e", "--edit"),
    strict: true,
  },
  rm: {
    values: set("--pathspec-from-file"),
    flags: set("-r", "-f", "--force", "--cached", "-n", "--dry-run", "-q", "--quiet", "--ignore-unmatch", "--sparse", "--pathspec-file-nul"),
    strict: true,
  },
  checkout: {
    values: set("-b", "-B", "--orphan", "--conflict", "--pathspec-from-file"),
    flags: set("-f", "--force", "-q", "--quiet", "-m", "--merge", "--ours", "--theirs", "--detach", "-p", "--patch", "--no-track",
      "-t", "--track", "--ignore-other-worktrees", "--overlay", "--no-overlay", "--pathspec-file-nul"),
    strict: true,
  },
  restore: {
    values: set("-s", "--source", "--conflict", "--pathspec-from-file"),
    flags: set("-S", "--staged", "-W", "--worktree", "-p", "--patch", "-q", "--quiet", "--ours", "--theirs", "-m", "--merge",
      "--ignore-unmerged", "--overlay", "--no-overlay", "--pathspec-file-nul"),
    strict: true,
  },
  diff: {
    values: set("--output"),
    flags: set("--cached", "--staged", "--stat", "--shortstat", "--numstat", "--name-only", "--name-status", "--color", "--no-color",
      "-w", "--ignore-all-space", "-b", "--ignore-space-change", "--patience", "--minimal", "--histogram", "-R", "--quiet",
      "--exit-code", "--check", "--word-diff", "-p", "--patch", "-u", "--raw", "--no-renames", "-M", "-C", "--summary"),
    strict: true,
  },
  log: {
    values: set("--grep", "--author", "--committer", "--since", "--until", "--after", "--before", "-n", "--max-count", "--skip",
      "--format", "--pretty", "--date", "-S", "-G"),
    text: set("--grep", "--author", "--committer", "--since", "--until", "--after", "--before", "-n", "--max-count", "--skip",
      "--format", "--pretty", "--date", "-S", "-G"),
    flags: set("--oneline", "--graph", "--all", "--decorate", "--no-decorate", "-p", "--patch", "--stat", "--shortstat", "--name-only",
      "--name-status", "--no-merges", "--merges", "--reverse", "--follow", "-i", "--regexp-ignore-case", "--first-parent",
      "--abbrev-commit", "-E", "--extended-regexp", "-F", "--fixed-strings", "--all-match", "--invert-grep", "--color", "--no-color"),
    strict: true,
  },
};

/** Where a program's words sit: values that are only text, and the first
 *  word after a "--" that ends its options. */
type Placement = { text: ReadonlySet<number>; operandsFrom: number };

const NOWHERE = (args: readonly ShellWord[]): Placement => ({ text: new Set(), operandsFrom: args.length });

/** Read options from `from` as `table` describes them. A word Glyph cannot
 *  place (one that could be an option) ends the reading: what follows it
 *  could be its value. */
function place(args: readonly ShellWord[], from: number, table: OptionTable): Placement {
  const text = new Set<number>();
  const stop = (): Placement => ({ text, operandsFrom: args.length });
  for (let index = from; index < args.length; index++) {
    const word = args[index];
    if (word.dynamic) {
      if (runtimeWord(word) || optionPattern(word)) return stop();
      continue;
    }
    const value = word.value;
    if (value === "--") return { text, operandsFrom: index + 1 };
    if (!value.startsWith("-") || value === "-") continue;
    let takes: string | null = null;
    if (value.startsWith("--")) {
      if (value.includes("=")) continue;
      if (table.values.has(value)) takes = value;
      else if (table.strict && !table.flags?.has(value)) return stop();
    } else if (table.values.has(value)) {
      takes = value;
    } else {
      // A bundle of letters: a letter that takes a value takes the rest of
      // the word, or the next word when it comes last.
      for (let at = 1; at < value.length; at++) {
        const letter = `-${value[at]}`;
        if (table.values.has(letter)) { if (at === value.length - 1) takes = letter; break; }
        if (table.strict && !table.flags?.has(letter)) return stop();
      }
    }
    if (takes === null) continue;
    index++;
    const next = args[index];
    if (!next) break;
    const textValue = table.text?.has(takes) === true;
    if (next.dynamic) {
      // Quoted, a value built at run time stays one word; unquoted, it may
      // split into words that land where options go.
      if (runtimeWord(next)) {
        if (textValue && !next.splittable) { text.add(index); continue; }
        return stop();
      }
      if (optionPattern(next)) return stop();
      continue;
    }
    if (textValue) text.add(index);
  }
  return stop();
}

function gitPlacement(args: readonly ShellWord[]): Placement {
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word.dynamic) return NOWHERE(args);
    const value = word.value;
    if (!value.startsWith("-")) {
      const table = Object.prototype.hasOwnProperty.call(GIT_VERBS, value) ? GIT_VERBS[value] : undefined;
      return table ? place(args, index + 1, table) : NOWHERE(args);
    }
    if (value.startsWith("--") && value.includes("=")) continue;
    if (GIT_GLOBAL_VALUES.has(value)) { index++; continue; }
    if (!GIT_GLOBAL_FLAGS.has(value)) return NOWHERE(args);
  }
  return NOWHERE(args);
}

const RG_VALUES = set("-e", "-f", "-g", "-m", "-A", "-B", "-C", "-t", "-T", "-r", "-j", "-M", "-E", "-d", "--regexp", "--file", "--glob",
  "--iglob", "--max-count", "--after-context", "--before-context", "--context", "--type", "--type-not", "--replace", "--threads",
  "--max-columns", "--encoding", "--max-depth", "--max-filesize", "--pre", "--pre-glob", "--type-add", "--colors", "--sort", "--sortr",
  "--engine", "--ignore-file", "--context-separator", "--path-separator");

/** ripgrep runs a program with --pre, so an option it does not list might
 *  take a value: only these are known to take none. */
const RG_TABLE: OptionTable = {
  values: RG_VALUES,
  flags: set("-i", "-S", "-s", "-w", "-x", "-v", "-n", "-N", "-l", "-c", "-o", "-p", "-u", "-L", "-z", "-F", "-P", "-U", "-H", "-I", "-0",
    "-q", "-a", "--hidden", "--no-ignore", "--files", "--count", "--json", "--vimgrep", "--heading", "--no-heading", "--line-number",
    "--no-line-number", "--ignore-case", "--smart-case", "--case-sensitive", "--fixed-strings", "--word-regexp", "--line-regexp",
    "--files-with-matches", "--files-without-match", "--invert-match", "--only-matching", "--follow", "--multiline", "--pcre2",
    "--trim", "--stats", "--no-messages", "--quiet", "--text", "--unrestricted", "--with-filename", "--no-filename", "--null"),
  strict: true,
};

function placement(program: string, args: readonly ShellWord[]): Placement {
  if (program === "git") return gitPlacement(args);
  if (program === "rg") return place(args, 0, RG_TABLE);
  const table = Object.prototype.hasOwnProperty.call(FILE_TOOLS, program) ? FILE_TOOLS[program] : undefined;
  return table ? place(args, 0, table) : NOWHERE(args);
}

/** printf reads options only before its format; the index after a literal
 *  format, or null when its first word could be an option. */
function afterFormat(args: readonly ShellWord[]): number | null {
  const at = args[0] && !args[0].dynamic && args[0].value === "--" ? 1 : 0;
  const format = args[at];
  if (!format || format.dynamic || (at === 0 && format.value.startsWith("-"))) return null;
  return at + 1;
}

const BINARY_TESTS = set("=", "==", "!=", "<", ">", "-eq", "-ne", "-lt", "-le", "-gt", "-ge", "-nt", "-ot", "-ef");
const ARITHMETIC_TESTS = set("-eq", "-ne", "-lt", "-le", "-gt", "-ge");

/** test and [ count their words to find the operator, so a word Glyph
 *  cannot know could become one, such as -v, whose name bash 4.2 and later
 *  evaluate as arithmetic. Only the usual shapes are read: `[ "$X" ]`,
 *  `[ -n "$X" ]` and `[ "$X" = y ]`, with every such word quoted. */
function testWords(program: string, args: readonly ShellWord[]): ShellWord[] {
  const last = args[args.length - 1];
  const operands = program === "[" && last && !last.dynamic && last.value === "]" ? args.slice(0, -1) : args;
  const unknown = operands.filter((word) => runtimeWord(word) || optionPattern(word));
  if (!unknown.length) return [];
  if (unknown.some((word) => word.splittable)) return unknown;
  const literal = (word: ShellWord | undefined) => word !== undefined && !word.dynamic;
  if (operands.length === 1) return [];
  if (operands.length === 2 && literal(operands[0])) return [];
  if (operands.length === 3 && literal(operands[1]) && BINARY_TESTS.has(operands[1].value)) return [];
  return unknown;
}

/** Words Glyph cannot know whose value could change what the program does:
 *  built when the command runs, or a pattern that could match an option. */
export function looseWords(program: string, args: readonly ShellWord[]): ShellWord[] {
  if (OPTION_SAFE.has(program)) return [];
  if (program === "test" || program === "[") return testWords(program, args);
  // [[ ]] reads its operators before it expands anything and expands no
  // patterns, so such a word is only a value; an arithmetic comparison
  // evaluates its operands, which runs `$(…)` stored in them.
  if (program === "[[") return args.some((word) => !word.dynamic && ARITHMETIC_TESTS.has(word.value)) ? args.filter(runtimeWord) : [];
  const { text, operandsFrom } = placement(program, args);
  const formatted = program === "printf" ? afterFormat(args) : null;
  const loose: ShellWord[] = [];
  for (let index = 0; index < Math.min(operandsFrom, args.length); index++) {
    const word = args[index];
    if (!runtimeWord(word) && !optionPattern(word)) continue;
    if (text.has(index) || (formatted !== null && index >= formatted)) continue;
    loose.push(word);
  }
  return loose;
}

const GREP_VALUES = set("-e", "-f", "-m", "-A", "-B", "-C", "-d", "-D", "--regexp", "--file", "--max-count", "--after-context",
  "--before-context", "--context", "--directories", "--devices", "--label", "--include", "--exclude", "--exclude-dir", "--exclude-from",
  "--color", "--colour", "--binary-files", "--group-separator");

/** Searchers whose first operand is the pattern unless -e or -f gives it,
 *  with their options that take a value. */
const SEARCHERS: Readonly<Record<string, ReadonlySet<string>>> = {
  grep: GREP_VALUES, egrep: GREP_VALUES, fgrep: GREP_VALUES,
  rg: RG_VALUES,
};

/** The index of a searcher's pattern operand, or -1 when an option gives
 *  the pattern or there is none. */
export function patternOperand(program: string, args: readonly ShellWord[]): number {
  const values = Object.prototype.hasOwnProperty.call(SEARCHERS, program) ? SEARCHERS[program] : undefined;
  if (!values) return -1;
  const givesPattern = (name: string) => name === "-e" || name === "-f" || name === "--regexp" || name === "--file";
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    // Unquoted, a word built at run time may split into options and paths.
    if (word.dynamic) return word.splittable ? -1 : index;
    const value = word.value;
    if (value === "--") return index + 1 < args.length && !args[index + 1].splittable ? index + 1 : -1;
    if (!value.startsWith("-") || value === "-") return index;
    if (value.startsWith("--")) {
      const name = value.split("=", 1)[0];
      if (givesPattern(name)) return -1;
      if (!value.includes("=") && values.has(value)) index++;
      continue;
    }
    if (values.has(value)) { if (givesPattern(value)) return -1; index++; continue; }
    for (let at = 1; at < value.length; at++) {
      const letter = `-${value[at]}`;
      if (!values.has(letter)) continue;
      if (givesPattern(letter)) return -1;
      if (at === value.length - 1) index++;
      break;
    }
  }
  return -1;
}

/** The words that may name files or folders: none for a program that never
 *  opens its arguments, and never a value that is only text or a search
 *  pattern. */
export function pathWords(program: string, args: readonly ShellWord[]): ShellWord[] {
  if (NO_PATH.has(program)) return [];
  const { text } = placement(program, args);
  const pattern = patternOperand(program, args);
  const table = Object.prototype.hasOwnProperty.call(FILE_TOOLS, program) ? FILE_TOOLS[program] : undefined;
  return args.flatMap((word, index) => {
    if (text.has(index) || index === pattern) return [];
    // A value attached to a short option, as in cp -tinfra or -rtinfra, is
    // the folder itself; only a file tool's own table says which letters
    // take one.
    if (table && !word.dynamic && /^-[A-Za-z]{2,}/.test(word.value)) {
      for (let at = 1; at < word.value.length; at++) {
        const letter = `-${word.value[at]}`;
        if (!table.values.has(letter)) continue;
        const rest = word.value.slice(at + 1);
        return rest && table.text?.has(letter) !== true ? [{ ...word, value: rest }] : [];
      }
    }
    return [word];
  });
}
