import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

/* Tauri 2 takes a command's arguments by their camelCase names. A payload key
   spelled as in Rust (`timeout_secs`) is dropped without an error, and the
   command runs with its default instead: a 120-second push was stopped at
   the 20-second default this way. Every literal payload the renderer sends
   must name only arguments its command has. */

const ROOT = join(__dirname, "..");

function files(dir: string, keep: (path: string) => boolean): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path, keep));
    else if (keep(path)) out.push(path);
  }
  return out;
}

const camel = (name: string) => name.replace(/_([a-z0-9])/g, (_, next: string) => next.toUpperCase());

/** Split at top-level commas, outside <>, () and []. */
function topLevel(list: string): string[] {
  const parts: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === "<" || c === "(" || c === "[") depth++;
    else if ((c === ">" && list[i - 1] !== "-") || c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) { parts.push(list.slice(start, i)); start = i + 1; }
  }
  parts.push(list.slice(start));
  return parts;
}

/** Each app command and the argument names the renderer must use. */
function commandArguments(): Map<string, Set<string>> {
  const commands = new Map<string, Set<string>>();
  for (const path of files(join(ROOT, "src-tauri/src"), (file) => file.endsWith(".rs"))) {
    const source = readFileSync(path, "utf8");
    const pattern = /#\[tauri::command\][^\n]*\n(?:\s*#\[[^\n]*\n)*\s*(?:pub(?:\([a-z]+\))?\s+)?(?:async\s+)?fn\s+([a-z0-9_]+)\s*(?:<[^>(]*>)?\s*\(/g;
    for (let match; (match = pattern.exec(source)); ) {
      let depth = 1, end = pattern.lastIndex;
      for (; end < source.length && depth > 0; end++) {
        if (source[end] === "(") depth++;
        else if (source[end] === ")") depth--;
      }
      const names = new Set<string>();
      for (const part of topLevel(source.slice(pattern.lastIndex, end - 1))) {
        const parameter = /^\s*(?:mut\s+)?([a-z_][a-z0-9_]*)\s*:/.exec(part);
        if (parameter) names.add(camel(parameter[1]));
      }
      commands.set(match[1], names);
    }
  }
  return commands;
}

type Payload = { command: string; keys: string[]; spread: boolean; where: string };

/** Skip a string, template or comment that starts at `i`; the index after it, or i. */
function skipLiteral(source: string, i: number): number {
  const c = source[i];
  if (c === "/" && source[i + 1] === "/") return source.indexOf("\n", i) + 1 || source.length;
  if (c === "/" && source[i + 1] === "*") return source.indexOf("*/", i + 2) + 2 || source.length;
  if (c !== "\"" && c !== "'" && c !== "`") return i;
  for (let j = i + 1; j < source.length; j++) {
    if (source[j] === "\\") { j++; continue; }
    if (c === "`" && source[j] === "$" && source[j + 1] === "{") {
      let depth = 1;
      for (j += 2; j < source.length && depth > 0; j++) {
        const next = skipLiteral(source, j);
        if (next !== j) { j = next - 1; continue; }
        if (source[j] === "{") depth++;
        else if (source[j] === "}") depth--;
      }
      j--;
      continue;
    }
    if (source[j] === c) return j + 1;
  }
  return source.length;
}

/** The top-level keys of the object literal whose `{` is at `open`. */
function objectKeys(source: string, open: number): { keys: string[]; spread: boolean } {
  const keys: string[] = [];
  let spread = false, depth = 0, expectKey = true;
  for (let i = open; i < source.length; i++) {
    const next = skipLiteral(source, i);
    if (next !== i) {
      if (depth === 1 && expectKey && (source[i] === "\"" || source[i] === "'")) keys.push(source.slice(i + 1, next - 1));
      if (depth === 1) expectKey = false;
      i = next - 1;
      continue;
    }
    const c = source[i];
    if (c === "{" || c === "(" || c === "[") { depth++; if (depth > 1) expectKey = false; continue; }
    if (c === "}" || c === ")" || c === "]") { depth--; if (depth === 0) break; continue; }
    if (depth !== 1) continue;
    if (c === ",") { expectKey = true; continue; }
    if (!expectKey || /\s/.test(c)) continue;
    if (source.startsWith("...", i)) { spread = true; expectKey = false; i += 2; continue; }
    const key = /^[A-Za-z_$][\w$]*/.exec(source.slice(i));
    if (key) keys.push(key[0]);
    expectKey = false;
  }
  return { keys, spread };
}

/** Every invoke("command", { … }) with a literal payload, in renderer code. */
function payloads(): Payload[] {
  const found: Payload[] = [];
  for (const path of files(join(ROOT, "src"), (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))) {
    const source = readFileSync(path, "utf8");
    const pattern = /\binvoke\b/g;
    while (pattern.exec(source)) {
      let i = pattern.lastIndex;
      while (/\s/.test(source[i] ?? "")) i++;
      if (source[i] === "<") {
        let depth = 0;
        for (; i < source.length; i++) {
          if (source[i] === "<") depth++;
          else if (source[i] === ">" && source[i - 1] !== "=") { depth--; if (depth === 0) { i++; break; } }
        }
      }
      const call = /^\s*\(\s*(["'])([a-z0-9_:|-]+)\1\s*,\s*\{/.exec(source.slice(i));
      if (!call) continue;
      const open = i + call[0].length - 1;
      const line = source.slice(0, open).split("\n").length;
      found.push({ command: call[2], ...objectKeys(source, open), where: `${relative(ROOT, path)}:${line}` });
    }
  }
  return found;
}

it("reads the commands and the payloads it checks", () => {
  const commands = commandArguments();
  expect(commands.size).toBeGreaterThan(150);
  expect(commands.get("shell_run_command")).toEqual(new Set(["program", "args", "cwd", "timeoutSecs"]));
  const sent = payloads().filter((payload) => commands.has(payload.command));
  expect(sent.length).toBeGreaterThan(100);
  expect(sent.find((payload) => payload.command === "connection_gh_run")?.keys).toEqual(["args", "cwd", "account", "timeoutSecs"]);
  // The publishing commands and the conversation read take typed fields
  // only, never gh arguments.
  for (const command of ["connection_gh_pr_act", "connection_gh_pr_create", "connection_gh_pr_threads"]) {
    expect(commands.get(command)).toEqual(new Set(["request"]));
    expect(sent.find((payload) => payload.command === command)?.keys).toEqual(["request"]);
  }
});

it("names only arguments each command has, as Tauri spells them", () => {
  const commands = commandArguments();
  const problems = payloads().flatMap(({ command, keys, where }) => {
    const known = commands.get(command);
    return known ? keys.filter((key) => !known.has(key)).map((key) => `${where}: ${command} has no argument "${key}"`) : [];
  });
  expect(problems).toEqual([]);
});
