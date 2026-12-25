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
  /** The only expansion is a leading `~` or `~/`: the word is the home
   *  folder or a path inside it. `dynamic` stays true. */
  home?: boolean;
};

export type ShellRedirect = {
  op: string;
  fd: string | null;
  target: ShellWord | null;
  /** The body of a here-document or the text of a here-string. */
  body?: string;
};

export type SimpleCommand = {
  words: ShellWord[];
  redirects: ShellRedirect[];
  /** Standard input comes from a pipe. */
  pipedFrom: boolean;
  /** Runs in the background (`&`). */
  background: boolean;
};

export type ShellFeature =
  | "pipe" | "chain" | "sequence" | "background" | "subshell" | "group"
  | "substitution" | "process-substitution" | "redirection" | "here-document"
  | "control-flow" | "function-definition" | "expansion" | "glob"
  | "history-expansion";

export type ParsedShell = {
  commands: SimpleCommand[];
  /** The text of every `$(…)`, backtick and `<(…)`: they run too. */
  substitutions: string[];
  features: Set<ShellFeature>;
  /** Set when the text could not be read with confidence. */
  problem: string | null;
};

type Token =
  | { kind: "word"; word: ShellWord }
  | { kind: "op"; op: ";" | "&&" | "||" | "|" | "|&" | "&" | "(" | ")" | "\n" }
  | { kind: "redirect"; op: string; fd: string | null };

const MAX_LENGTH = 65_536;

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

const REDIRECT_OPS = ["<<<", "<<-", "&>>", "<<", "<>", "<&", ">>", ">&", ">|", "&>", "<", ">"];

function lex(text: string): { tokens: Token[]; substitutions: string[]; features: Set<ShellFeature>; heredocs: string[]; problem: string | null } {
  const tokens: Token[] = [];
  const substitutions: string[] = [];
  const features = new Set<ShellFeature>();
  const heredocs: string[] = [];
  const pendingHeredocs: { delimiter: string; strip: boolean; expands: boolean }[] = [];
  let value = "";
  let started = false;
  let dynamic = false;
  let splittable = false;
  let quoted = false;
  let plainDigits = true;
  let problem: string | null = null;

  let home = false;
  const reset = () => { value = ""; started = false; dynamic = false; splittable = false; quoted = false; plainDigits = true; home = false; };
  const flush = () => {
    if (started) {
      if (!quoted && /\{[^{}]*(?:,|\.\.)[^{}]*\}/.test(value)) { dynamic = true; splittable = true; features.add("expansion"); }
      const homeOnly = home && !dynamic && /^~(?:\/|$)/.test(value);
      tokens.push({ kind: "word", word: { value, dynamic: dynamic || home, splittable, quoted, ...(homeOnly ? { home: true } : {}) } });
    }
    reset();
  };
  const sub = (inner: string) => { substitutions.push(inner); features.add("substitution"); dynamic = true; started = true; plainDigits = false; };

  /** `$…` at index i (the `$`); returns the index after it. Outside double
   *  quotes the result is split into words when the command runs. */
  const dollar = (i: number, inQuotes: boolean): number => {
    if (!inQuotes && (text[i + 1] === "(" || text[i + 1] === "{" || /[A-Za-z_0-9@*#?$!-]/.test(text[i + 1] ?? ""))) splittable = true;
    const next = text[i + 1];
    if (next === "(" && text[i + 2] === "(") {
      const end = closingParen(text, i + 3);
      if (end < 0 || text[end + 1] !== ")") { problem ??= "an arithmetic expansion is not closed"; return text.length; }
      const inner = text.slice(i + 3, end);
      if (/\$\(|`/.test(inner)) sub(inner);
      dynamic = true; started = true; plainDigits = false; features.add("expansion");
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
      dynamic = true; started = true; plainDigits = false; features.add("expansion");
      return end + 1;
    }
    const name = /^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])/.exec(text.slice(i + 1));
    if (name) { dynamic = true; started = true; plainDigits = false; features.add("expansion"); return i + 1 + name[0].length; }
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
      value += next; started = true; plainDigits = false; i += 2; continue;
    }
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0) { problem ??= "a quote is not closed"; break; }
      value += text.slice(i + 1, end); started = true; quoted = true; plainDigits = false; i = end + 1; continue;
    }
    if (c === "$" && text[i + 1] === "'") {
      // ANSI-C quoting can spell any program name with escapes.
      let j = i + 2;
      let body = "";
      for (; j < text.length && text[j] !== "'"; j++) {
        if (text[j] === "\\") { dynamic = true; body += text[j + 1] ?? ""; j++; } else body += text[j];
      }
      if (j >= text.length) { problem ??= "a quote is not closed"; break; }
      value += body; started = true; quoted = true; plainDigits = false; i = j + 1; continue;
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
        if (d === "!" && text[j + 1] !== '"' && historyExpands(text[j + 1])) { dynamic = true; features.add("history-expansion"); }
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
    if (c === "#" && !started) {
      while (i < text.length && text[i] !== "\n") i++;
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
        // An unquoted delimiter expands the body: a substitution in it runs.
        if (expands && /\$\(|`/.test(body)) problem ??= "a here-document runs a command substitution";
        heredocs.push(body);
      }
      continue;
    }
    if (c === ";") { flush(); tokens.push({ kind: "op", op: ";" }); i += text[i + 1] === ";" ? 2 : 1; continue; }
    if (c === "&") {
      if (text[i + 1] === ">") {
        flush();
        const op = text[i + 2] === ">" ? "&>>" : "&>";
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
        features.add("process-substitution"); dynamic = true; started = true; plainDigits = false;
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
    if (c === "!" && historyExpands(text[i + 1])) { dynamic = true; features.add("history-expansion"); }
    value += c;
    started = true;
    if (!/[0-9]/.test(c)) plainDigits = false;
    if (c === "*" || c === "?") { dynamic = true; splittable = true; features.add("glob"); }
    if (c === "[" && text.indexOf("]", i) > i + 1 && value.length > 1) { dynamic = true; splittable = true; features.add("glob"); }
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
export function parseShell(text: string): ParsedShell {
  if (text.length > MAX_LENGTH) {
    return { commands: [], substitutions: [], features: new Set(), problem: "the command is too long to read" };
  }
  const { tokens, substitutions, features, heredocs, problem: lexProblem } = lex(text);
  let problem = lexProblem;
  const commands: SimpleCommand[] = [];
  let current: SimpleCommand = { words: [], redirects: [], pipedFrom: false, background: false };
  let pendingRedirect: ShellRedirect | null = null;
  let skipHeader = false;
  let heredocIndex = 0;
  let depth = 0;

  const finish = (pipedTo: boolean, background = false) => {
    if (pendingRedirect) { problem ??= "a redirection has no target"; pendingRedirect = null; }
    if (current.words.length || current.redirects.length) {
      current.background = background;
      commands.push(current);
    }
    current = { words: [], redirects: [], pipedFrom: pipedTo, background: false };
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
        if (pendingRedirect.op === "<<" || pendingRedirect.op === "<<-") pendingRedirect.body = heredocs[heredocIndex++] ?? "";
        if (pendingRedirect.op === "<<<") pendingRedirect.body = word.value;
        current.redirects.push(pendingRedirect);
        pendingRedirect = null;
        continue;
      }
      if (skipHeader) {
        if (!word.quoted && word.value === "do") skipHeader = false;
        continue;
      }
      const atStart = current.words.length === 0 && current.redirects.length === 0;
      if (atStart && !word.quoted && !word.dynamic) {
        if (PREFIX_KEYWORDS.has(word.value)) { features.add(word.value === "{" ? "group" : "control-flow"); continue; }
        if (CLOSING_KEYWORDS.has(word.value)) continue;
        if (word.value === "for" || word.value === "select") { features.add("control-flow"); skipHeader = true; continue; }
        if (word.value === "case" || word.value === "esac" || word.value === "coproc") { problem ??= `a ${word.value} statement cannot be read`; continue; }
        if (word.value === "function") {
          features.add("function-definition");
          index++; // the name; the body follows as ordinary commands
          continue;
        }
      }
      if (!word.quoted && !word.dynamic && word.value === "}" && current.words.length) { finish(false); continue; }
      current.words.push(word);
      continue;
    }
    switch (token.op) {
      case "|": case "|&": features.add("pipe"); finish(true); break;
      case "&&": case "||": features.add("chain"); finish(false); break;
      case ";": case "\n": if (token.op === ";") features.add("sequence"); finish(false); skipHeader = false; break;
      case "&": features.add("background"); finish(false, true); break;
      case "(": {
        // `name()` defines a function: the name is not run, the body is.
        if (current.words.length === 1 && tokens[index + 1]?.kind === "op" && (tokens[index + 1] as { op: string }).op === ")") {
          features.add("function-definition");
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
  return { commands, substitutions, features, problem };
}
