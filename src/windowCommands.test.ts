import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/* Each window may call only the app commands its capability files grant
   (src-tauri/build.rs declares every command to Tauri's access control).
   These tests keep the grants equal to what each window's own code calls,
   and the Content Security Policy strict. */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const handlers = read("src-tauri/src/lib.rs").split("generate_handler![")[1].split("]")[0]
  .split(",").map((entry) => entry.trim()).filter(Boolean).map((entry) => entry.split("::").pop()!);

type Capability = { identifier: string; windows?: string[]; webviews?: string[]; remote?: unknown; permissions: (string | { identifier: string })[] };
const capabilityFiles = ["default", "ask-husk", "restart", "settings-close", "main-commands", "settings-commands"];
const capability = (name: string): Capability => JSON.parse(read(`src-tauri/capabilities/${name}.json`));
const appGrants = (value: Capability) => value.permissions
  .filter((permission): permission is string => typeof permission === "string" && permission.startsWith("allow-"))
  .map((permission) => permission.slice("allow-".length).replace(/-/g, "_"));

const EXTENSIONS = [".ts", ".tsx"];
function resolveImport(from: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = resolve(dirname(from), specifier.replace(/\?.*$/, ""));
  for (const candidate of [base, ...EXTENSIONS.map((ext) => base + ext), ...EXTENSIONS.map((ext) => join(base, "index" + ext))]) {
    if (existsSync(candidate) && statSync(candidate).isFile() && EXTENSIONS.includes(extname(candidate))) return candidate;
  }
  return null;
}

/** Commands reachable through static and dynamic imports from the entries.
 * An entry written "=path" contributes only its static imports: src/main.tsx
 * loads the main app and the chat window lazily, by view. */
function reachableCommands(entries: string[]): Map<string, Set<string>> {
  const staticOnly = new Set(entries.filter((entry) => entry.startsWith("=")).map((entry) => join(root, "src", entry.slice(1))));
  const stack = entries.map((entry) => join(root, "src", entry.replace(/^=/, "")));
  const seen = new Map<string, string>();
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    const text = readFileSync(file, "utf8");
    seen.set(file, text);
    for (const match of text.matchAll(/(?:import|export)\s[^'"`;]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/g)) {
      if (match[2] && staticOnly.has(file)) continue;
      const target = resolveImport(file, match[1] ?? match[2] ?? match[3]);
      if (target && !/\.test\.|__tests__/.test(target)) stack.push(target);
    }
  }
  const commands = new Map<string, Set<string>>();
  const add = (command: string, file: string) => {
    if (!commands.has(command)) commands.set(command, new Set());
    commands.get(command)!.add(relative(root, file));
  };
  for (const [file, text] of seen) {
    for (const m of text.matchAll(/\binvoke\s*(?:<(?:[^<>]|<[^<>]*>)*>)?\s*\(\s*["']([a-z0-9_]+)["']/g)) add(m[1], file);
    // fs.ts: mutate("command", ...); cliProcess.ts: `${command}_start` and `_stop` for command: "x_cli".
    for (const m of text.matchAll(/\bmutate\(\s*["']([a-z0-9_]+)["']/g)) add(m[1], file);
    for (const m of text.matchAll(/\bcommand:\s*["']([a-z]+_cli)["']/g)) { add(`${m[1]}_start`, file); add(`${m[1]}_stop`, file); }
    // remoteFs.ts and remoteFileProperties.ts: remoteCall<T>("command", host, args) resolves the SSH target first.
    for (const m of text.matchAll(/\bremoteCall\s*(?:<(?:[^<>]|<[^<>]*>)*>)?\s*\(\s*["']([a-z0-9_]+)["']/g)) add(m[1], file);
    // sftpApi.ts: invoke(isDir ? "a" : "b", ...)
    for (const m of text.matchAll(/\binvoke\s*(?:<[^>]*>)?\s*\(\s*[\w.]+\s*\?\s*["']([a-z0-9_]+)["']\s*:\s*["']([a-z0-9_]+)["']/g)) { add(m[1], file); add(m[2], file); }
  }
  return commands;
}

describe("window commands", () => {
  it("only calls registered commands, and every call site is one the map can read", () => {
    const calls = reachableCommands(["main.tsx", "App.tsx", "settings/SettingsWindow.tsx", "ai/ChatWindow.tsx"]);
    const unregistered = [...calls].filter(([command]) => !handlers.includes(command)).map(([command, files]) => `${command} (${[...files].join(", ")})`);
    expect(unregistered).toEqual([]);
    // A command name the map cannot read would escape the window checks below.
    const dynamic = [...read("src/fs.ts").matchAll(/invoke\s*(?:<[^>]*>)?\s*\(\s*([a-z][\w]*)\s*,/g)].map((m) => m[1]);
    expect(dynamic).toEqual(["command"]);
  });

  it("matches every grant by webview, so the browser's child webviews in the main window inherit none", () => {
    for (const name of capabilityFiles) {
      const granted = capability(name);
      expect(granted.windows, name).toBeUndefined();
      expect(granted.webviews?.length, name).toBeGreaterThan(0);
      for (const label of granted.webviews ?? []) expect(label, name).toMatch(/^(main|settings|ask-husk)$/);
    }
  });

  it("grants the main window every command through the set build.rs generates", () => {
    const main = capability("main-commands");
    expect(main.webviews).toEqual(["main"]);
    expect(main.windows ?? []).toEqual([]);
    expect(main.permissions).toEqual(["main-window"]);
    const build = read("src-tauri/build.rs");
    expect(build).toContain('split("generate_handler![")');
    expect(build).toContain("AppManifest::new().commands(names)");
    for (const name of capabilityFiles.filter((file) => file !== "main-commands")) expect(capability(name).permissions).not.toContain("main-window");
  });

  it("grants Settings exactly the commands its own code can call", () => {
    const settings = capability("settings-commands");
    expect(settings.webviews).toEqual(["settings"]);
    const reachable = [...reachableCommands(["=main.tsx", "settings/SettingsWindow.tsx"]).keys()].sort();
    expect(appGrants(settings).sort()).toEqual(reachable);
    // What Settings has no use for stays out of reach there.
    for (const command of ["mcp_spawn", "sftp_connect", "browser_create", "port_forward_start", "kubernetes_run_command", "connection_gh_pr_act", "connection_gh_pr_create", "connection_gh_pr_threads", "lsp_trust_exclude"]) {
      expect(appGrants(settings)).not.toContain(command);
    }
  });

  it("lets the detached chat window, which renders model output, reach no secret, file, process, terminal or MCP command", () => {
    const chat = capability("ask-husk");
    expect(chat.webviews).toEqual(["ask-husk"]);
    expect(appGrants(chat)).toEqual(["dev_profile_info", "dev_sandbox_clipboard_write"]);
    // Its own code exchanges events with the main window instead.
    for (const file of ["src/ai/ChatWindow.tsx", "src/ai/popout.ts"]) expect(read(file)).not.toMatch(/\binvoke\s*[<(]/);
    expect(read("src/main.tsx")).toMatch(/initialiseCrashReporting\(chatWindow \? \{ syncNative: \(\) => Promise\.resolve\(\) \} : \{\}\)/);
  });

  it("grants only registered commands and nothing to remote content", () => {
    for (const name of capabilityFiles) {
      const value = capability(name);
      for (const command of appGrants(value)) expect(handlers, `${name}: ${command}`).toContain(command);
      expect(value.remote, name).toBeUndefined();
    }
  });
});

describe("Content Security Policy", () => {
  const csp = JSON.parse(read("src-tauri/tauri.conf.json")).app.security.csp as Record<string, string>;
  it("allows only the app's own scripts, never inline or evaluated code", () => {
    expect(csp["default-src"]).toBe("'self'");
    expect(csp["script-src"]).toBe("'self'");
    for (const [directive, sources] of Object.entries(csp)) expect(sources, directive).not.toMatch(/'unsafe-eval'|'wasm-unsafe-eval'|(^|\s)\*(\s|$)/);
    expect(csp["worker-src"]).toBe("'self'");
    expect(csp["object-src"]).toBe("'none'");
    expect(csp["base-uri"]).toBe("'none'");
    expect(csp["form-action"]).toBe("'none'");
    expect(csp["frame-ancestors"]).toBe("'none'");
    // Pages are shown in the browser's own webviews, never framed in Glyph's.
    expect(csp["frame-src"]).toBe("'none'");
  });
  it("connects only to the app, its IPC and crash reporting", () => {
    expect(csp["connect-src"].split(" ")).toEqual(["'self'", "ipc:", "http://ipc.localhost", "https://o4511596996067328.ingest.de.sentry.io"]);
    expect(read("src/settings/crashReporting.ts")).toContain("o4511596996067328.ingest.de.sentry.io");
  });
});
