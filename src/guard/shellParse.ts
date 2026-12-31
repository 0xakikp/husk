/* Production Guard · a shell reader for classification (Phase 10C).
 *
 * It reads a command the way a POSIX shell would split it, closely enough to
 * find every program that runs: pipes, `;` `&&` `||` `&`, subshells and
 * groups, `$(…)`, backticks and process substitution, redirections and
 * here-documents, assignments and control keywords. It never expands or runs
 * anything. Whatever it cannot read with confidence is reported as a problem,
 * and the classifier then treats the command as unknown. */

export type ShellWord = {
  value: string;
  /** Expansion, substitution, globbing, history expansion or an ANSI-C
   *  escape decides the final text at run time, so `value` is not what the
   *  shell will use. */
  dynamic: boolean;
  /** An unquoted expansion, substitution, glob or brace expansion may turn
   *  this into several words, or none, when it runs. */
  splittable: boolean;
  quoted: boolean;
  /** The only expansion is a leading `~`, `~/`, `$HOME` or `${HOME}`: the
   *  word is the home folder or a path inside it, written `~…` in `value`.
   *  `dynamic` stays true. */
  home?: boolean;
  /** Unquoted `*`, `?`, `[…]` or a brace list are the only run-time part:
   *  `value` is the pattern itself, so it can be compared with what it might
   *  name. `dynamic` stays true. */
  pattern?: boolean;
};

export type ShellRedirect = {
  op: string;
  fd: string | null;
  target: ShellWord | null;
  /** The body of a here-document or the text of a here-string; null when
   *  the shell builds it when the command runs. */
  body?: string | null;
};

export type SimpleCommand = {
  words: ShellWord[];
  redirects: ShellRedirect[];
  /** Standard input comes from a pipe. */
  pipedFrom: boolean;
  /** The words of the command whose output alone is piped in: one simple
   *  command, with no redirection, before a plain `|`. */
  producer?: ShellWord[];
  /** Runs in the background (`&`). */
  background: boolean;
};

export type ShellFeature =
  | "pipe" | "chain" | "sequence" | "background" | "subshell" | "group"
  | "substitution" | "process-substitution" | "redirection" | "here-document"
  | "control-flow" | "function-definition" | "expansion" | "glob"
  | "history-expansion"
  /** A word-initial `#` started a comment. zsh, the macOS default, reads
   *  `#` as a comment only with interactive_comments on; without it `#` and
   *  the text after it are words of the command. */
  | "comment";

export type ParsedShell = {
  commands: SimpleCommand[];
  /** The words a for or select loop goes through; file names count. */
  loopWords: ShellWord[];
  /** The text of every `$(…)`, backtick and `<(…)`: they run too. */
  substitutions: string[];
  features: Set<ShellFeature>;
  /** The names of the functions it defines (`name()` and `function name`);
   *  a name built when the command runs is the empty string. */
  functions?: string[];
  /** Set when the text could not be read with confidence. */
  problem: string | null;
};

type Token =
  | { kind: "word"; word: ShellWord }
  | { kind: "op"; op: ";" | "&&" | "||" | "|" | "|&" | "&" | "(" | ")" | "\n" }
  | { kind: "redirect"; op: string; fd: string | null };

const MAX_LENGTH = 65_536;

export type ShellReading = {
  /** A word-initial `#` starts a comment (bash, and zsh with
   *  interactive_comments). False reads it as zsh does by default: a
   *  literal `#`, so the rest of the line is a command. */
  hashComments?: boolean;
};

const ANSI_SIMPLE: Readonly<Record<string, string>> = {
  a: "\u0007", b: "\b", e: "\u001b", E: "\u001b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v",
  "\\": "\\", "'": "'", '"': '"', "?": "?",
};

/** The text of `$'…'` as both bash 3.2 (macOS) and zsh decode it, or null
 *  when the two shells disagree or the result is not plain text: `\u`, `\c`,
 *  `\C-`, `\M-` and unknown escapes are read differently by each, and an
 *  octal or hex escape can make a NUL or a raw non-ASCII byte. */
export function decodeAnsiC(body: string): string | null {
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== "\\") { out += c; continue; }
    const next = body[i + 1] ?? "";
    if (Object.prototype.hasOwnProperty.call(ANSI_SIMPLE, next)) { out += ANSI_SIMPLE[next]; i++; continue; }
    const numeric = /^(?:[0-7]{1,3}|x[0-9A-Fa-f]{1,2})/.exec(body.slice(i + 1))?.[0];
    if (!numeric) return null;
    const code = (numeric[0] === "x" ? parseInt(numeric.slice(1), 16) : parseInt(numeric, 8)) & 0xff;
    if (code === 0 || code > 0x7f) return null;
    out += String.fromCharCode(code);
    i += numeric.length;
  }
  return out;
}

/** Index of the `)` closing the `(` before `start`, respecting quotes,
 *  escapes and nesting; -1 if there is none. */
function closingParen(text: string, start: number): number {
  let depth = 1;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") { i++; continue; }
    if (c === "'") { const end = text.indexOf("'", i + 1); if (end < 0) return -1; i = end; continue; }
    if (c === '"') {
      let j = i + 1;
      for (; j < text.length && text[j] !== '"'; j++) if (text[j] === "\\") j++;
      if (j >= text.length) return -1;
      i = j; continue;
    }
    if (c === "`") { let j = i + 1; for (; j < text.length && text[j] !== "`"; j++) if (text[j] === "\\") j++; if (j >= text.length) return -1; i = j; continue; }
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return -1;
}

function closingBrace(text: string, start: number): number {
  let depth = 1;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") { i++; continue; }
    if (c === "'") { const end = text.indexOf("'", i + 1); if (end < 0) return -1; i = end; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return -1;
}

function closingBacktick(text: string, start: number): number {
  for (let i = start; i < text.length; i++) {
    if (text[i] === "\\") { i++; continue; }
    if (text[i] === "`") return i;
  }
  return -1;
}

/** An interactive shell replaces `!` followed by most characters with an
 *  earlier command line (bash and zsh history expansion), even inside double
 *  quotes. Glyph cannot see the history, so such text is not what runs. */
function historyExpands(next: string | undefined): boolean {
  return next !== undefined && !" \t\r\n=(".includes(next);
}

/** Longest first. zsh's `>!`, `>>!`, `>>|`, `>&!` and `>&|` write even
 *  with noclobber set, as bash's `>|` does. */
const REDIRECT_OPS = ["<<<", "<<-", "&>>", ">>!", ">>|", ">&!", ">&|", "<<", "<>", "<&", ">>", ">&", ">|", ">!", "&>", "<", ">"];

function lex(text: string, reading: ShellReading = {}): { tokens: Token[]; substitutions: string[]; features: Set<ShellFeature>; heredocs: (string | null)[]; problem: string | null } {
  const tokens: Token[] = [];
  const substitutions: string[] = [];
  const features = new Set<ShellFeature>();
  const heredocs: (string | null)[] = [];
  const pendingHeredocs: { delimiter: string; strip: boolean; expands: boolean }[] = [];
  let value = "";
  let started = false;
  let dynamic = false;
  let splittable = false;
  let quoted = false;
  let plainDigits = true;
  let problem: string | null = null;

  let home = false;
  /** Something other than a glob pattern decides the text at run time. */
  let expanded = false;
  let globbed = false;
  /** The unquoted, unescaped text: where brace expansion happens. */
  let bare = "";
  let escaped = false;
  const reset = () => { value = ""; started = false; dynamic = false; splittable = false; quoted = false; plainDigits = true; home = false; expanded = false; globbed = false; bare = ""; escaped = false; };
  const flush = () => {
    if (started) {
      let braced = false;
      if (/\{[^{}]*(?:,|\.\.)[^{}]*\}/.test(bare)) {
        dynamic = true; splittable = true; features.add("expansion");
        // Spelled out exactly only when the whole word is plain text.
        if (quoted || escaped) expanded = true; else braced = true;
      }
      const homeOnly = home && !dynamic && /^~(?:\/|$)/.test(value);
      const patternOnly = (globbed || braced) && !expanded;
      tokens.push({ kind: "word", word: { value, dynamic: dynamic || home, splittable, quoted, ...(homeOnly ? { home: true } : {}), ...(patternOnly ? { pattern: true } : {}) } });
    }
    reset();
  };
  const sub = (inner: string) => { substitutions.push(inner); features.add("substitution"); dynamic = true; expanded = true; started = true; plainDigits = false; };

  /** `$…` at index i (the `$`); returns the index after it. Outside double
   *  quotes the result is split into words when the command runs. */
  const dollar = (i: number, inQuotes: boolean): number => {
    const next = text[i + 1];
    // `$HOME` or `${HOME}` starting a word is the home folder, as `~` is.
    if (value === "" && !dynamic && !home) {
      const homeName = /^\$(?:HOME(?![A-Za-z0-9_])|\{HOME\})/.exec(text.slice(i));
      if (homeName) {
        value = "~"; home = true; started = true; plainDigits = false; features.add("expansion");
        return i + homeName[0].length;
      }
    }
    if (!inQuotes && (text[i + 1] === "(" || text[i + 1] === "{" || /[A-Za-z_0-9@*#?$!-]/.test(text[i + 1] ?? ""))) splittable = true;
    if (next === "(" && text[i + 2] === "(") {
      const end = closingParen(text, i + 3);
      if (end < 0 || text[end + 1] !== ")") { problem ??= "an arithmetic expansion is not closed"; return text.length; }
      const inner = text.slice(i + 3, end);
      if (/\$\(|`/.test(inner)) sub(inner);
      dynamic = true; expanded = true; started = true; plainDigits = false; features.add("expansion");
      return end + 2;
    }
    if (next === "(") {
      const end = closingParen(text, i + 2);
      if (end < 0) { problem ??= "a command substitution is not closed"; return text.length; }
      sub(text.slice(i + 2, end));
      return end + 1;
    }
    if (next === "{") {
      const end = closingBrace(text, i + 2);
      if (end < 0) { problem ??= "a parameter expansion is not closed"; return text.length; }
      const inner = text.slice(i + 2, end);
      if (/\$\(|`/.test(inner)) sub(inner.replace(/^[^$`]*?(?=\$\(|`)/, ""));
      dynamic = true; expanded = true; started = true; plainDigits = false; features.add("expansion");
      return end + 1;
    }
    const name = /^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])/.exec(text.slice(i + 1));
    if (name) { dynamic = true; expanded = true; started = true; plainDigits = false; features.add("expansion"); return i + 1 + name[0].length; }
    // bash translates $"…" and zsh keeps its $; zsh reads $=X, $~X, $^X and
    // $+X as X's value, and both read $[…] as arithmetic. The text is not
    // what runs, so the word is built when the command runs.
    if (next !== undefined && (inQuotes ? "=~^+[" : "\"=~^+[").includes(next)) {
      dynamic = true; expanded = true; started = true; plainDigits = false; features.add("expansion");
      if (!inQuotes) splittable = true;
      return i + 1;
    }
    value += "$"; started = true; plainDigits = false;
    return i + 1;
  };

  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "\\") {
      const next = text[i + 1];
      if (next === undefined) { value += "\\"; started = true; i++; continue; }
      if (next === "\n") { i += 2; continue; }
      value += next; started = true; plainDigits = false; escaped = true; i += 2; continue;
    }
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0) { problem ??= "a quote is not closed"; break; }
      value += text.slice(i + 1, end); started = true; quoted = true; plainDigits = false; i = end + 1; continue;
    }
    if (c === "$" && text[i + 1] === "'") {
      // ANSI-C quoting can spell any text with escapes: decode it as the
      // shell does, so `$'-delet\145'` is read as `-delete`.
      let j = i + 2;
      for (; j < text.length && text[j] !== "'"; j++) if (text[j] === "\\") j++;
      if (j >= text.length) { problem ??= "a quote is not closed"; break; }
      const decoded = decodeAnsiC(text.slice(i + 2, j));
      if (decoded === null) { dynamic = true; expanded = true; value += text.slice(i + 2, j).replace(/\\(.)/g, "$1"); }
      else value += decoded;
      started = true; quoted = true; plainDigits = false; i = j + 1; continue;
    }
    if (c === '"') {
      let j = i + 1;
      started = true; quoted = true; plainDigits = false;
      while (j < text.length && text[j] !== '"') {
        const d = text[j];
        if (d === "\\" && j + 1 < text.length && '$`"\\\n'.includes(text[j + 1])) { if (text[j + 1] !== "\n") value += text[j + 1]; j += 2; continue; }
        if (d === "$") { j = dollar(j, true); continue; }
        if (d === "`") {
          const end = closingBacktick(text, j + 1);
          if (end < 0) { problem ??= "a backtick substitution is not closed"; j = text.length; break; }
          sub(text.slice(j + 1, end)); j = end + 1; continue;
        }
        if (d === "!" && text[j + 1] !== '"' && historyExpands(text[j + 1])) { dynamic = true; expanded = true; features.add("history-expansion"); }
        value += d; j++;
      }
      if (j >= text.length) { problem ??= "a quote is not closed"; break; }
      i = j + 1; continue;
    }
    if (c === "$") { i = dollar(i, false); continue; }
    if (c === "`") {
      const end = closingBacktick(text, i + 1);
      if (end < 0) { problem ??= "a backtick substitution is not closed"; break; }
      sub(text.slice(i + 1, end)); splittable = true; i = end + 1; continue;
    }
    if (c === "#" && !started && reading.hashComments !== false) {
      const end = text.indexOf("\n", i);
      // Even a bare `#` is an argument to zsh: `git config core.pager #`.
      features.add("comment");
      i = end < 0 ? text.length : end;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") { flush(); i++; continue; }
    if (c === "\n") {
      flush();
      tokens.push({ kind: "op", op: "\n" });
      i++;
      while (pendingHeredocs.length) {
        const { delimiter, strip, expands } = pendingHeredocs.shift()!;
        const lines: string[] = [];
        let closed = false;
        while (i <= text.length) {
          const end = text.indexOf("\n", i);
          const line = text.slice(i, end < 0 ? text.length : end);
          i = end < 0 ? text.length + 1 : end + 1;
          if ((strip ? line.replace(/^\t+/, "") : line) === delimiter) { closed = true; break; }
          lines.push(line);
          if (end < 0) break;
        }
        if (!closed) problem ??= "a here-document is not closed";
        const body = lines.join("\n");
        // An unquoted delimiter expands the body: a substitution in it runs,
        // and a variable makes it text built when the command runs.
        if (expands && /\$\(|`/.test(body)) problem ??= "a here-document runs a command substitution";
        heredocs.push(expands && /\$[A-Za-z_{0-9@*#?$!-]/.test(body) ? null : body);
      }
      continue;
    }
    if (c === ";") { flush(); tokens.push({ kind: "op", op: ";" }); i += text[i + 1] === ";" ? 2 : 1; continue; }
    if (c === "&") {
      if (text[i + 1] === ">") {
        flush();
        // zsh's &>| and &>! write even with noclobber set.
        const op = text[i + 2] === ">" ? "&>>" : text[i + 2] === "|" || text[i + 2] === "!" ? `&>${text[i + 2]}` : "&>";
        tokens.push({ kind: "redirect", op, fd: null }); features.add("redirection"); i += op.length; continue;
      }
      flush();
      if (text[i + 1] === "&") { tokens.push({ kind: "op", op: "&&" }); i += 2; } else { tokens.push({ kind: "op", op: "&" }); i++; }
      continue;
    }
    if (c === "|") {
      flush();
      if (text[i + 1] === "|") { tokens.push({ kind: "op", op: "||" }); i += 2; }
      else if (text[i + 1] === "&") { tokens.push({ kind: "op", op: "|&" }); i += 2; }
      else { tokens.push({ kind: "op", op: "|" }); i++; }
      continue;
    }
    if (c === "(" || c === ")") { flush(); tokens.push({ kind: "op", op: c }); i++; continue; }
    if (c === "<" || c === ">") {
      if (text[i + 1] === "(") {
        const end = closingParen(text, i + 2);
        if (end < 0) { problem ??= "a process substitution is not closed"; break; }
        substitutions.push(text.slice(i + 2, end));
        features.add("process-substitution"); dynamic = true; expanded = true; started = true; plainDigits = false;
        i = end + 1; continue;
      }
      let fd: string | null = null;
      if (started && !quoted && plainDigits && /^\d+$/.test(value)) { fd = value; reset(); } else flush();
      const op = REDIRECT_OPS.find((candidate) => text.startsWith(candidate, i))!;
      tokens.push({ kind: "redirect", op, fd });
      features.add("redirection");
      i += op.length;
      if (op === "<<" || op === "<<-") {
        features.add("here-document");
        while (text[i] === " " || text[i] === "\t") i++;
        const match = /^(?:'([^']*)'|"([^"]*)"|([^\s;&|<>()]+))/.exec(text.slice(i));
        if (!match) { problem ??= "a here-document has no delimiter"; break; }
        const delimiter = match[1] ?? match[2] ?? match[3].replace(/\\/g, "");
        const expands = match[3] !== undefined && !match[3].includes("\\");
        pendingHeredocs.push({ delimiter, strip: op === "<<-", expands });
        tokens.push({ kind: "word", word: { value: delimiter, dynamic: false, splittable: false, quoted: true } });
        i += match[0].length;
      }
      continue;
    }
    if (c === "!" && historyExpands(text[i + 1])) { dynamic = true; expanded = true; features.add("history-expansion"); }
    value += c;
    bare += c;
    started = true;
    if (!/[0-9]/.test(c)) plainDigits = false;
    if (c === "*" || c === "?") { dynamic = true; splittable = true; globbed = true; features.add("glob"); }
    // A bracket expression closes within the same word: `a[0-9]`, `[ab]`;
    // `[`, `[[` and `[ -d . ]` are words of their own.
    if (c === "[" && /^[^\s;&|<>()]+?\]/.test(text.slice(i + 1, i + 256))) { dynamic = true; splittable = true; globbed = true; features.add("glob"); }
    if (c === "~" && value === "~") { home = true; features.add("expansion"); }
    i++;
  }
  flush();
  if (pendingHeredocs.length && !problem) {
    // A here-document needs its body on later lines; a single line has none.
    problem = "a here-document has no body";
  }
  return { tokens, substitutions, features, heredocs, problem };
}

const PREFIX_KEYWORDS = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "time", "{"]);
const CLOSING_KEYWORDS = new Set(["fi", "done", "}"]);

/** Split a command into the simple commands a shell would run. */
export function parseShell(text: string, reading: ShellReading = {}): ParsedShell {
  if (text.length > MAX_LENGTH) {
    return { commands: [], loopWords: [], substitutions: [], features: new Set(), problem: "the command is too long to read" };
  }
  const { tokens, substitutions, features, heredocs, problem: lexProblem } = lex(text, reading);
  let problem = lexProblem;
  const commands: SimpleCommand[] = [];
  let current: SimpleCommand = { words: [], redirects: [], pipedFrom: false, background: false };
  let pendingRedirect: ShellRedirect | null = null;
  const loopWords: ShellWord[] = [];
  const functions: string[] = [];
  let skipHeader = false;
  let headerWords = 0;
  /** A for or select header ended without `do`: zsh runs what follows as
   *  the loop body (SHORT_LOOPS), bash refuses it. */
  let awaitingDo = false;
  /** In the condition of an if, elif, while or until. */
  let condition = false;
  let heredocIndex = 0;
  let depth = 0;
  const literal = (word: ShellWord, value: string) => !word.quoted && !word.dynamic && word.value === value;

  const finish = (pipedTo: boolean, background = false, plainPipe = false) => {
    if (pendingRedirect) { problem ??= "a redirection has no target"; pendingRedirect = null; }
    const words = current.words;
    // zsh runs words after `]]` as a command: `if [[ -d . ]] rm -rf x` and
    // `[[ … ]] { … }` (SHORT_LOOPS and the brace forms); bash refuses them.
    if (words.length > 2 && literal(words[0], "[[")) {
      const close = words.findIndex((word, at) => at > 0 && literal(word, "]]"));
      if (close > 0 && close < words.length - 1) problem ??= "words follow ]], which zsh runs as a command";
    }
    const finished = current;
    if (current.words.length || current.redirects.length) {
      current.background = background;
      commands.push(current);
    }
    current = { words: [], redirects: [], pipedFrom: pipedTo, background: false };
    // `{ a; b; } |`, `(a) |` and `done |` leave nothing here: their output
    // is not one command's.
    if (pipedTo && plainPipe && finished.words.length && !finished.redirects.length) current.producer = finished.words;
  };

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.kind === "redirect") {
      if (pendingRedirect) { problem ??= "a redirection has no target"; }
      pendingRedirect = { op: token.op, fd: token.fd, target: null };
      continue;
    }
    if (token.kind === "word") {
      const word = token.word;
      if (pendingRedirect) {
        pendingRedirect.target = word;
        if (pendingRedirect.op === "<<" || pendingRedirect.op === "<<-") {
          const body = heredocs[heredocIndex++];
          pendingRedirect.body = body === undefined ? "" : body;
        }
        // A here-string built at run time is text Glyph cannot read.
        if (pendingRedirect.op === "<<<") pendingRedirect.body = word.dynamic ? null : word.value;
        current.redirects.push(pendingRedirect);
        pendingRedirect = null;
        continue;
      }
      if (skipHeader) {
        if (literal(word, "do")) { skipHeader = false; continue; }
        // A `{` in the word list is a word to both shells (`for f in x {; do`
        // goes through x and {); zsh's brace body needs a ; or line first,
        // and the awaitingDo check below sees that.
        // The loop variable and `in` are not file names; the rest may be.
        if (headerWords > 0 && !(headerWords === 1 && literal(word, "in"))) loopWords.push(word);
        headerWords++;
        continue;
      }
      const atStart = current.words.length === 0 && current.redirects.length === 0;
      if (awaitingDo) {
        awaitingDo = false;
        if (!(atStart && literal(word, "do"))) problem ??= "a for loop has a body without do, which zsh runs";
      }
      if (condition && !atStart && literal(word, "{")) problem ??= "a brace block follows an if or while condition, which zsh runs";
      if (atStart && !word.quoted && !word.dynamic) {
        if (PREFIX_KEYWORDS.has(word.value)) {
          features.add(word.value === "{" ? "group" : "control-flow");
          if (word.value === "if" || word.value === "elif" || word.value === "while" || word.value === "until") condition = true;
          else if (word.value === "then" || word.value === "do" || word.value === "else" || word.value === "{") condition = false;
          continue;
        }
        if (CLOSING_KEYWORDS.has(word.value)) continue;
        if (word.value === "for" || word.value === "select") { features.add("control-flow"); skipHeader = true; headerWords = 0; continue; }
        if (word.value === "case" || word.value === "esac" || word.value === "coproc") { problem ??= `a ${word.value} statement cannot be read`; continue; }
        if (word.value === "function") {
          features.add("function-definition");
          const name = tokens[index + 1];
          functions.push(name?.kind === "word" && !name.word.dynamic ? name.word.value.replace(/\(\)$/, "") : "");
          index++; // the name; the body follows as ordinary commands
          continue;
        }
      }
      if (!word.quoted && !word.dynamic && word.value === "}" && current.words.length) { finish(false); continue; }
      current.words.push(word);
      continue;
    }
    switch (token.op) {
      case "|": case "|&": features.add("pipe"); finish(true, false, token.op === "|"); break;
      case "&&": case "||": features.add("chain"); finish(false); break;
      case ";": case "\n":
        if (token.op === ";") features.add("sequence");
        finish(false);
        if (skipHeader) { skipHeader = false; awaitingDo = true; }
        condition = false;
        break;
      case "&": features.add("background"); finish(false, true); condition = false; break;
      case "(": {
        // zsh: `for f (a b) cmd` and `if cond (…)` run what the bash reading skips.
        if (skipHeader) { problem ??= "a for loop has a body without do, which zsh runs"; break; }
        if (condition && current.words.length) { problem ??= "a parenthesis follows an if or while condition, which zsh runs"; break; }
        // `name()` defines a function: the name is not run, the body is.
        if (current.words.length === 1 && tokens[index + 1]?.kind === "op" && (tokens[index + 1] as { op: string }).op === ")") {
          features.add("function-definition");
          functions.push(current.words[0].dynamic ? "" : current.words[0].value);
          current = { words: [], redirects: [], pipedFrom: false, background: false };
          index++;
          break;
        }
        // `name=(a b c)` is an array assignment, not a subshell.
        const last = current.words[current.words.length - 1];
        if (last && /^[A-Za-z_][A-Za-z0-9_]*=$/.test(last.value)) {
          last.dynamic = true;
          while (index + 1 < tokens.length && !(tokens[index + 1].kind === "op" && (tokens[index + 1] as { op: string }).op === ")")) index++;
          index++;
          break;
        }
        features.add("subshell");
        finish(false);
        depth++;
        break;
      }
      case ")":
        if (depth === 0) { problem ??= "a parenthesis is not balanced"; break; }
        depth--;
        finish(false);
        break;
    }
  }
  finish(false);
  if (depth !== 0) problem ??= "a parenthesis is not balanced";
  if (skipHeader) problem ??= "a for loop has no do";
  return { commands, loopWords, substitutions, features, functions, problem };
}
