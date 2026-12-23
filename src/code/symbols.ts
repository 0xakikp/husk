// Workspace symbols from the existing codebase index (no second scan, no
// language server). Definitions are recognised per language by declaration
// syntax, so this is fast, offline and approximate: it finds where things are
// declared, not every reference, and it does not resolve types or imports.
// See PHASE10A §15 for the language-server evaluation this complements.

export type SymbolKind =
  | "function" | "class" | "interface" | "type" | "enum" | "const"
  | "method" | "struct" | "trait" | "module" | "component";

export interface CodeSymbol {
  name: string;
  kind: SymbolKind;
  /** Workspace-relative path, as stored by the codebase index. */
  path: string;
  /** 1-based line. */
  line: number;
  exported: boolean;
  /** Enclosing class, impl or struct, when the declaration is indented inside one. */
  container?: string;
}

interface IndexedFile { path: string; lines: string[] }

type Rule = { re: RegExp; kind: SymbolKind | ((match: RegExpMatchArray) => SymbolKind); exported?: (match: RegExpMatchArray, line: string) => boolean };

const ID = "([A-Za-z_$][\\w$]*)";
const TS: Rule[] = [
  { re: new RegExp(`^\\s*(export\\s+)?(?:default\\s+)?(?:declare\\s+)?(?:async\\s+)?function\\s*\\*?\\s*${ID}`), kind: "function" },
  { re: new RegExp(`^\\s*(export\\s+)?(?:default\\s+)?(?:declare\\s+)?(?:abstract\\s+)?class\\s+${ID}`), kind: "class" },
  { re: new RegExp(`^\\s*(export\\s+)?(?:declare\\s+)?interface\\s+${ID}`), kind: "interface" },
  { re: new RegExp(`^\\s*(export\\s+)?(?:declare\\s+)?type\\s+${ID}\\s*(?:<[^=]*>)?\\s*=`), kind: "type" },
  { re: new RegExp(`^\\s*(export\\s+)?(?:declare\\s+)?(?:const\\s+)?enum\\s+${ID}`), kind: "enum" },
  {
    // Top-level const/let only: arrow functions and components are the useful ones.
    re: new RegExp(`^(export\\s+)?(?:const|let|var)\\s+${ID}\\s*(?::[^=]+)?=\\s*(.*)$`),
    kind: (m) => /^(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>|^(?:async\s+)?function\b|^(?:React\.)?(?:memo|forwardRef)\(/.test(m[3] ?? "")
      ? (/^[A-Z]/.test(m[2]) ? "component" : "function")
      : "const",
  },
  // Class members: indented `name(…) {` or `async name(…)`, excluding control flow.
  { re: /^\s+(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*(#?[A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\([^)]*\)\s*(?::[^{]+)?\{\s*$/, kind: "method" },
];
const PY: Rule[] = [
  { re: /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)/, kind: (m) => (m[1] ? "method" : "function"), exported: (m) => !m[2].startsWith("_") },
  { re: /^(\s*)class\s+([A-Za-z_]\w*)/, kind: "class", exported: (m) => !m[2].startsWith("_") },
];
const RS: Rule[] = [
  { re: /^\s*(pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?fn\s+([A-Za-z_]\w*)/, kind: (m) => (/^\s+/.test(m.input ?? "") ? "method" : "function") },
  { re: /^\s*(pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_]\w*)/, kind: "struct" },
  { re: /^\s*(pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_]\w*)/, kind: "enum" },
  { re: /^\s*(pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_]\w*)/, kind: "trait" },
  { re: /^\s*(pub(?:\([^)]*\))?\s+)?type\s+([A-Za-z_]\w*)/, kind: "type" },
  { re: /^\s*(pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_]\w*)/, kind: "module" },
  { re: /^\s*(pub(?:\([^)]*\))?\s+)?(?:const|static)\s+([A-Z_][A-Z0-9_]*)\s*:/, kind: "const" },
];
const GO: Rule[] = [
  { re: /^func\s+(?:\(\s*\w+\s+\*?(\w+)\s*\)\s*)?([A-Za-z_]\w*)/, kind: (m) => (m[1] ? "method" : "function"), exported: (m) => /^[A-Z]/.test(m[2]) },
  { re: /^type\s+()([A-Za-z_]\w*)\s+(struct|interface)?/, kind: (m) => (m[3] === "interface" ? "interface" : m[3] === "struct" ? "struct" : "type"), exported: (m) => /^[A-Z]/.test(m[2]) },
];
const JAVA_LIKE: Rule[] = [
  { re: /^\s*((?:public|internal)\s+)?(?:(?:private|protected|static|final|abstract|sealed|partial|open|data)\s+)*(class|interface|enum|record|struct|object)\s+([A-Za-z_]\w*)/, kind: (m) => (m[2] === "interface" ? "interface" : m[2] === "enum" ? "enum" : m[2] === "struct" ? "struct" : "class") },
  { re: /^\s*((?:public|internal)\s+)?(?:(?:private|protected|static|final|override|suspend|open)\s+)*fun\s+([A-Za-z_]\w*)/, kind: "function" },
];
const SWIFT: Rule[] = [
  { re: /^\s*((?:public|open)\s+)?(?:(?:final|private|fileprivate|internal|static)\s+)*(class|struct|enum|protocol|actor|extension)\s+([A-Za-z_]\w*)/, kind: (m) => (m[2] === "protocol" ? "interface" : m[2] === "enum" ? "enum" : m[2] === "struct" ? "struct" : "class") },
  { re: /^\s*((?:public|open)\s+)?(?:(?:private|fileprivate|internal|static|override|mutating|@\w+)\s+)*func\s+([A-Za-z_]\w*)/, kind: (m) => (/^\s+/.test(m.input ?? "") ? "method" : "function") },
];
const RB: Rule[] = [
  { re: /^\s*def\s+(?:self\.)?([A-Za-z_]\w*[?!]?)/, kind: (m) => (/^\s+/.test(m.input ?? "") ? "method" : "function"), exported: () => true },
  { re: /^\s*(class|module)\s+([A-Z]\w*(?:::[A-Z]\w*)*)/, kind: (m) => (m[1] === "module" ? "module" : "class"), exported: () => true },
];
const SH: Rule[] = [
  { re: /^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{?/, kind: "function", exported: () => true },
];

const RULES: Record<string, Rule[]> = {
  ts: TS, tsx: TS, js: TS, jsx: TS, mjs: TS, cjs: TS, vue: TS, svelte: TS, astro: TS,
  py: PY, pyi: PY, rs: RS, go: GO,
  java: JAVA_LIKE, kt: JAVA_LIKE, scala: JAVA_LIKE, cs: JAVA_LIKE,
  swift: SWIFT, rb: RB, sh: SH, bash: SH, zsh: SH,
};

const CONTROL = new Set(["if", "for", "while", "switch", "catch", "return", "function", "constructor", "else", "do", "try", "with", "new", "typeof", "await", "super"]);

export function languageOf(path: string): string | null {
  const ext = path.split("/").pop()?.split(".").pop()?.toLowerCase() ?? "";
  return RULES[ext] ? ext : null;
}

/** The name and position of each capture we use, per rule group. */
function nameAndExport(match: RegExpMatchArray, line: string, rule: Rule, lang: string): { name: string; exported: boolean } | null {
  let name: string | undefined;
  let exported: boolean;
  if (lang === "py" || lang === "pyi" || lang === "go") {
    name = match[2];
  } else if (lang === "rs") {
    name = match[2];
  } else if (lang === "java" || lang === "kt" || lang === "scala" || lang === "cs" || lang === "swift") {
    name = match[3] ?? match[2];
  } else if (lang === "rb") {
    name = match[2] ?? match[1];
  } else if (lang === "sh" || lang === "bash" || lang === "zsh") {
    name = match[1];
  } else {
    // TS family: member rule captures the name in group 1; others in group 2.
    name = rule.kind === "method" ? match[1] : match[2];
  }
  if (!name || CONTROL.has(name)) return null;
  if (rule.exported) exported = rule.exported(match, line);
  else exported = Boolean(match[1]?.trim()) && !(rule.kind === "method" && (lang === "ts" || lang === "tsx" || lang === "js" || lang === "jsx" || lang === "mjs" || lang === "cjs"));
  return { name, exported };
}

const HASH_COMMENTS = new Set(["py", "pyi", "rb", "sh", "bash", "zsh"]);
const MAX_LINE = 400;
const MAX_PER_FILE = 400;

export function extractSymbols(file: IndexedFile): CodeSymbol[] {
  const lang = languageOf(file.path);
  if (!lang) return [];
  const rules = RULES[lang];
  const out: CodeSymbol[] = [];
  // Track the nearest enclosing container by indentation.
  const containers: Array<{ name: string; indent: number }> = [];
  let inBlockComment = false;
  for (let i = 0; i < file.lines.length && out.length < MAX_PER_FILE; i += 1) {
    const line = file.lines[i];
    if (!line || line.length > MAX_LINE) continue;
    const trimmed = line.trimStart();
    if (inBlockComment) { if (trimmed.includes("*/")) inBlockComment = false; continue; }
    if (trimmed.startsWith("/*")) { if (!trimmed.includes("*/")) inBlockComment = true; continue; }
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || (trimmed.startsWith("#") && HASH_COMMENTS.has(lang))) continue;
    const indent = line.length - trimmed.length;
    while (containers.length && containers[containers.length - 1].indent >= indent) containers.pop();
    for (const rule of rules) {
      const match = line.match(rule.re);
      if (!match) continue;
      const found = nameAndExport(match, line, rule, lang);
      if (!found) break;
      const kind = typeof rule.kind === "function" ? rule.kind(match) : rule.kind;
      const container = containers.length ? containers[containers.length - 1].name : undefined;
      // A bare indented `name(…) {` outside any class is a call or a nested
      // function body, not a member; skip it to keep noise down.
      if (kind === "method" && !container && (lang === "ts" || lang === "tsx" || lang === "js" || lang === "jsx" || lang === "mjs" || lang === "cjs" || lang === "vue" || lang === "svelte" || lang === "astro")) break;
      out.push({ name: found.name, kind, path: file.path, line: i + 1, exported: found.exported, ...(container ? { container } : {}) });
      if (kind === "class" || kind === "struct" || kind === "trait" || kind === "interface" || kind === "module" || (lang === "rs" && /^\s*impl\b/.test(line))) {
        containers.push({ name: found.name, indent });
      }
      break;
    }
    // Rust impl blocks name their methods' container without being symbols.
    if (lang === "rs") {
      const impl = line.match(/^(\s*)impl(?:<[^>]*>)?\s+(?:[\w:<>, ]+\s+for\s+)?([A-Za-z_]\w*)/);
      if (impl) containers.push({ name: impl[2], indent: impl[1].length });
    }
  }
  return out;
}

const cache = new WeakMap<object, CodeSymbol[]>();

/** Symbols for every file in an index snapshot; cached per indexed entry. */
export function workspaceSymbols(index: Map<string, IndexedFile> | null): CodeSymbol[] {
  if (!index) return [];
  const all: CodeSymbol[] = [];
  for (const entry of index.values()) {
    let symbols = cache.get(entry);
    if (!symbols) { symbols = extractSymbols(entry); cache.set(entry, symbols); }
    for (const symbol of symbols) all.push(symbol);
  }
  return all;
}

/** Initials of camelCase, PascalCase and snake_case words: "useTerminalTabs" → "utt". */
function initials(name: string): string {
  return name
    .replace(/^[#$_]+/, "")
    .split(/_+|(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)
    .map((part) => part[0] ?? "")
    .join("")
    .toLowerCase();
}

function isSubsequence(needle: string, hay: string): boolean {
  let j = 0;
  for (let i = 0; i < hay.length && j < needle.length; i += 1) if (hay[i] === needle[j]) j += 1;
  return j === needle.length;
}

/** Score a name for a query; 0 means no match. Higher is better. */
export function scoreSymbol(query: string, symbol: CodeSymbol): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const name = symbol.name.toLowerCase();
  let score = 0;
  if (name === q) score = 100;
  else if (name.startsWith(q)) score = 80 - Math.min(20, name.length - q.length);
  else if (initials(symbol.name).startsWith(q)) score = 60;
  else if (name.includes(q)) score = 45 - Math.min(15, name.indexOf(q));
  else if (q.length >= 3 && isSubsequence(q, name)) score = 20;
  if (!score) return 0;
  if (symbol.exported) score += 6;
  if (symbol.kind !== "method" && symbol.kind !== "const") score += 3;
  // Prefer source over tests and generated or vendored paths.
  if (/(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i.test(symbol.path)) score -= 8;
  if (/(^|\/)(dist|build|vendor|generated)\//i.test(symbol.path)) score -= 12;
  return score;
}

export function searchSymbols(query: string, symbols: CodeSymbol[], limit = 30): CodeSymbol[] {
  const scored: Array<{ symbol: CodeSymbol; score: number }> = [];
  for (const symbol of symbols) {
    const score = scoreSymbol(query, symbol);
    if (score > 0) scored.push({ symbol, score });
  }
  scored.sort((a, b) => b.score - a.score || a.symbol.name.length - b.symbol.name.length || a.symbol.path.localeCompare(b.symbol.path) || a.symbol.line - b.symbol.line);
  return scored.slice(0, limit).map((entry) => entry.symbol);
}

const KIND_LABEL: Record<SymbolKind, string> = {
  function: "function", class: "class", interface: "interface", type: "type", enum: "enum", const: "constant",
  method: "method", struct: "struct", trait: "trait", module: "module", component: "component",
};

export function symbolKindLabel(kind: SymbolKind): string {
  return KIND_LABEL[kind];
}

/**
 * A compact project outline for AI context: exported top-level declarations
 * per file, most-declaring files first, within a character budget. Used to
 * give a model the shape of a project without sending file contents.
 */
export function projectOutline(symbols: CodeSymbol[], budget = 4_000): string {
  const byFile = new Map<string, CodeSymbol[]>();
  for (const symbol of symbols) {
    if (!symbol.exported || symbol.container) continue;
    const list = byFile.get(symbol.path) ?? [];
    list.push(symbol);
    byFile.set(symbol.path, list);
  }
  const files = [...byFile.entries()]
    .filter(([path]) => !/(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i.test(path))
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const lines: string[] = [];
  let used = 0;
  for (const [path, list] of files) {
    const names = list.slice(0, 12).map((symbol) => `${symbol.name} (${KIND_LABEL[symbol.kind]})`);
    const more = list.length > 12 ? `, +${list.length - 12} more` : "";
    const row = `${path}: ${names.join(", ")}${more}`;
    if (used + row.length + 1 > budget) { lines.push(`… ${files.length - lines.length} more files`); break; }
    lines.push(row);
    used += row.length + 1;
  }
  return lines.join("\n");
}
