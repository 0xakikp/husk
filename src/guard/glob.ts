/* Production Guard · shell patterns (Phase 10C).
 *
 * Glyph never expands a pattern against the file system. It only asks
 * whether a pattern could name a given file or folder: brace alternatives are
 * spelled out, and `*`, `?` and `[…]` are compared with the names they might
 * match. Every answer errs towards "could match", so a pattern can only add
 * caution. `**` is read as any number of folders, as zsh and bash's globstar
 * read it. */

export const MAX_ALTERNATIVES = 64;

/** `*`, `?` or a closed `[…]` that the shell would expand. */
export function hasGlob(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") { i++; continue; }
    if (c === "*" || c === "?") return true;
    if (c === "[" && text.indexOf("]", i + 2) > i) return true;
  }
  return false;
}

type Brace = { start: number; end: number; parts: string[] };

function sequence(body: string, limit: number): string[] | null {
  const match = /^(-?\d+|[A-Za-z])\.\.(-?\d+|[A-Za-z])(?:\.\.(-?\d+))?$/.exec(body);
  if (!match) return null;
  const numeric = /\d/.test(match[1]);
  if (numeric !== /\d/.test(match[2])) return null;
  const from = numeric ? Number(match[1]) : match[1].charCodeAt(0);
  const to = numeric ? Number(match[2]) : match[2].charCodeAt(0);
  const step = Math.max(1, Math.abs(Number(match[3] ?? 1)) || 1);
  if (Math.abs(to - from) / step + 1 > limit) return [];
  // {01..10} keeps the width of the wider bound, as bash does.
  const bounds = [match[1], match[2]];
  const width = numeric && bounds.some((bound) => /^-?0\d/.test(bound)) ? Math.max(...bounds.map((bound) => bound.replace("-", "").length)) : 0;
  const spell = (value: number) => {
    if (!numeric) return String.fromCharCode(value);
    const digits = String(Math.abs(value)).padStart(width, "0");
    return value < 0 ? `-${digits}` : digits;
  };
  const out: string[] = [];
  for (let value = from; from <= to ? value <= to : value >= to; value += from <= to ? step : -step) out.push(spell(value));
  return out;
}

/** The first `{…}` that expands: a list with a comma or a sequence. */
function firstBrace(word: string, limit: number): Brace | null {
  for (let start = 0; start < word.length; start++) {
    if (word[start] === "\\") { start++; continue; }
    if (word[start] !== "{") continue;
    let depth = 0;
    const commas: number[] = [];
    let end = -1;
    for (let i = start; i < word.length; i++) {
      const c = word[i];
      if (c === "\\") { i++; continue; }
      if (c === "{") depth++;
      else if (c === "}") { depth--; if (depth === 0) { end = i; break; } }
      else if (c === "," && depth === 1) commas.push(i);
    }
    if (end < 0) return null;
    const body = word.slice(start + 1, end);
    if (commas.length) {
      const parts: string[] = [];
      let from = start + 1;
      for (const comma of commas) { parts.push(word.slice(from, comma)); from = comma + 1; }
      parts.push(word.slice(from, end));
      return { start, end, parts };
    }
    const steps = sequence(body, limit);
    if (steps) return { start, end, parts: steps };
  }
  return null;
}

/** Brace expansion as bash and zsh do it: `a{b,c}` gives ab and ac,
 *  `{1..3}` gives 1, 2 and 3. Null when there would be more than `limit`
 *  words or a sequence is too long to spell out. */
export function expandBraces(text: string, limit = MAX_ALTERNATIVES): string[] | null {
  const done: string[] = [];
  const queue = [text];
  while (queue.length) {
    const word = queue.shift()!;
    const brace = firstBrace(word, limit);
    if (!brace) { done.push(word); continue; }
    if (!brace.parts.length) return null;
    for (const part of brace.parts) queue.push(word.slice(0, brace.start) + part + word.slice(brace.end + 1));
    if (queue.length + done.length > limit) return null;
  }
  return done;
}

const escapeExpression = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One file name pattern as a regular expression. `[…]` is read as any one
 *  character, which only widens what the pattern could match. */
function segmentExpression(segment: string, ignoreCase: boolean): RegExp {
  let source = "";
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i];
    if (c === "\\" && i + 1 < segment.length) { source += escapeExpression(segment[i + 1]); i++; continue; }
    if (c === "*") { source += "[^/]*"; continue; }
    if (c === "?") { source += "[^/]"; continue; }
    if (c === "[") {
      const close = segment.indexOf("]", i + 2);
      if (close > i) { source += "[^/]"; i = close; continue; }
    }
    source += escapeExpression(c);
  }
  return new RegExp(`^${source}$`, ignoreCase ? "iu" : "u");
}

const literalDot = (segment: string) => segment.startsWith(".") || segment.startsWith("\\.");

/** Could one pattern segment match this one name? With `dots`, a name that
 *  starts with "." needs the pattern to start with "." too, as the shells
 *  match by default. */
export function segmentMatches(pattern: string, name: string, options: { ignoreCase?: boolean; dots?: boolean } = {}): boolean {
  if (pattern === "**") return true;
  if (options.dots && name.startsWith(".") && !literalDot(pattern)) return false;
  if (!hasGlob(pattern)) return options.ignoreCase ? pattern.replace(/\\(.)/g, "$1").toLowerCase() === name.toLowerCase() : pattern.replace(/\\(.)/g, "$1") === name;
  return segmentExpression(pattern, options.ignoreCase === true).test(name);
}

type MatchOptions = { ignoreCase?: boolean; dots?: boolean };

/** The pattern matches all of `folder` and may go on: it names the folder
 *  or something inside it. */
function reachesInside(pattern: readonly string[], folder: readonly string[], options: MatchOptions, i = 0, j = 0): boolean {
  if (j === folder.length) return true;
  if (i === pattern.length) return false;
  if (pattern[i] === "**") return reachesInside(pattern, folder, options, i + 1, j) || reachesInside(pattern, folder, options, i, j + 1);
  return segmentMatches(pattern[i], folder[j], options) && reachesInside(pattern, folder, options, i + 1, j + 1);
}

/** The pattern ends inside `folder`'s own path: it names a folder that
 *  contains it. */
function reachesAbove(pattern: readonly string[], folder: readonly string[], options: MatchOptions, i = 0, j = 0): boolean {
  if (i === pattern.length) return j > 0 && j < folder.length;
  if (j === folder.length) return false;
  if (pattern[i] === "**") return reachesAbove(pattern, folder, options, i + 1, j) || reachesAbove(pattern, folder, options, i, j + 1);
  return segmentMatches(pattern[i], folder[j], options) && reachesAbove(pattern, folder, options, i + 1, j + 1);
}

const segmentsOf = (path: string) => path === "/" ? [""] : path.split("/");

/** Could the absolute pattern name `folder` or anything inside it? With
 *  `above`, a folder that contains `folder` counts too. Leading dots are
 *  not special here: a shell with dotglob set matches them. */
export function patternReaches(pattern: string, folder: string, options: { ignoreCase?: boolean; above?: boolean } = {}): boolean {
  const alternatives = expandBraces(pattern) ?? [pattern];
  const target = segmentsOf(folder);
  return alternatives.some((alternative) => {
    const parts = segmentsOf(alternative);
    return reachesInside(parts, target, options) || (options.above === true && reachesAbove(parts, target, options));
  });
}

/** A file name the guard treats as sensitive, written as its folder parts.
 *  `inside` covers everything below it; `absolute` anchors it at the root. */
export type PathSample = { parts: readonly string[]; inside?: boolean; absolute?: boolean };

export function sample(path: string, inside = false): PathSample {
  const absolute = path.startsWith("/");
  return { parts: absolute ? path.slice(1).split("/") : path.split("/"), inside, absolute };
}

/** Could the pattern name one of the samples? A relative sample may sit
 *  anywhere, so it is compared with every tail of the pattern. */
export function patternNamesSample(pattern: string, samples: readonly PathSample[]): boolean {
  const alternatives = expandBraces(pattern) ?? [pattern];
  const options: MatchOptions = { ignoreCase: true, dots: true };
  for (const alternative of alternatives) {
    const parts = alternative.split("/");
    const absolute = alternative.startsWith("/");
    for (const entry of samples) {
      if (entry.absolute) {
        if (!absolute) continue;
        const rest = parts.slice(1);
        if (entry.inside ? reachesInside(rest, entry.parts, options) : fullMatch(rest, entry.parts, options)) return true;
        continue;
      }
      for (let start = 0; start < parts.length; start++) {
        const tail = parts.slice(start);
        if (entry.inside ? reachesInside(tail, entry.parts, options) : fullMatch(tail, entry.parts, options)) return true;
      }
    }
  }
  return false;
}

function fullMatch(pattern: readonly string[], name: readonly string[], options: MatchOptions, i = 0, j = 0): boolean {
  if (i === pattern.length) return j === name.length;
  if (pattern[i] === "**") return fullMatch(pattern, name, options, i + 1, j) || (j < name.length && fullMatch(pattern, name, options, i, j + 1));
  if (j === name.length) return false;
  return segmentMatches(pattern[i], name[j], options) && fullMatch(pattern, name, options, i + 1, j + 1);
}

/** A part such as `.*` or `.?` can match `..`, which leaves the folder the
 *  rest of the path seems to be in. */
export function couldNameParent(pattern: string): boolean {
  return pattern.split("/").some((part) => hasGlob(part) && literalDot(part) && segmentMatches(part, "..", { dots: true }));
}
