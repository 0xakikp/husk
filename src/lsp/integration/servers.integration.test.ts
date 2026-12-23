// Real language servers against the Glyph client, manager, Monaco bridge and
// review flow (PHASE10A §17). Opt-in: set GLYPH_LSP_SERVERS to a JSON config
// naming the server binaries; otherwise every test here is skipped.
//
//   {
//     "work": "<scratch dir for fixtures, HOME and caches>",
//     "report": "<where to write the JSON results>",
//     "env": { "CARGO_HOME": "...", "GOCACHE": "...", ... },
//     "servers": { "<scenario id>": { "command": "/abs/path", "args": [...]?, "link": { "node_modules/typescript": "/abs" }? } }
//   }
//
// Only the native process layer is replaced (by Node child processes, see
// nodeNative.ts); everything from JSON-RPC up to the review-and-apply step is
// the code the app runs. The native layer has its own tests in lsp.rs.

import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

vi.mock("../../editor/monacoEnv", async () => ({ monaco: (await import("../fakeMonaco")).fake.monaco }));
vi.mock("../aliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../aliases")>();
  return { ...actual, ensureAlias: async (language: string) => actual.aliasFor(language) };
});
// The scoped native file commands, with the same refusals (inside the root,
// unchanged since review), on the real fixture files.
vi.mock("../../fs", async () => {
  const fs = await import("node:fs");
  const inside = (path: string, root: string) => {
    const real = fs.realpathSync(path), base = fs.realpathSync(root);
    return real === base || real.startsWith(`${base}/`);
  };
  return {
    readFileScoped: async (path: string, root: string, maxBytes?: number) => {
      if (!inside(path, root)) throw new Error("Path is outside the workspace");
      const data = fs.readFileSync(path);
      if (maxBytes !== undefined && data.length > maxBytes) throw new Error("File exceeds the size limit");
      return data.toString("utf8");
    },
    applyChangesetScoped: async (root: string, files: Array<{ path: string; expected: string; contents: string }>) => {
      for (const file of files) {
        if (!inside(file.path, root)) throw new Error(`${file.path} is outside the workspace`);
        if (fs.readFileSync(file.path, "utf8") !== file.expected) throw new Error(`${file.path} changed on disk since review`);
      }
      for (const file of files) fs.writeFileSync(file.path, file.contents);
      return files.map((file) => file.path);
    },
  };
});

import { languageFor } from "../../editor/languages";
import { MonacoLanguageBridge } from "../bridge";
import { applyPendingChangeset, pendingChangeset, reviewChangeset, type ChangesetDeps } from "../changeset";
import type { LanguageClient } from "../client";
import { fake, type FakeModel } from "../fakeMonaco";
import { LanguageServerManager } from "../manager";
import { validateLanguageServerSettings } from "../registry";
import { nodeNativeBridge } from "./nodeNative";
import { SCENARIOS, type Scenario } from "./scenarios";

interface Config {
  work: string;
  report?: string;
  env?: Record<string, string>;
  servers: Record<string, { command: string; args?: string[]; env?: Record<string, string>; link?: Record<string, string> }>;
}

const config: Config | null = process.env.GLYPH_LSP_SERVERS ? JSON.parse(readFileSync(process.env.GLYPH_LSP_SERVERS, "utf8")) : null;

type Result = { ok: boolean | null; detail: string; ms: number };
const REQUIRED = ["start", "diagnostics", "hover", "completion", "signature", "definition", "references", "symbols", "rename", "sync", "shutdown"];

const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) };

async function waitFor(test: () => boolean, ms: number, what: string) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`timed out after ${Math.round(ms / 1000)} s waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** 1-based Monaco position of `needle` in `text` (plus `offset` code units). */
function positionOf(text: string, needle: string, offset = 0): { lineNumber: number; column: number } {
  const index = text.indexOf(needle);
  if (index < 0) throw new Error(`fixture has no ${needle}`);
  const before = text.slice(0, index + offset);
  const lines = before.split("\n");
  return { lineNumber: lines.length, column: lines[lines.length - 1].length + 1 };
}

const identifier = (needle: string) => /^[A-Za-z_][\w]*/.exec(needle)?.[0] ?? needle;

function labels(list: unknown): string[] {
  const suggestions = (list as { suggestions?: Array<{ label: string | { label: string } }> } | undefined)?.suggestions ?? [];
  // clangd pads labels with a space (or • for an include it would add).
  return suggestions.map((s) => (typeof s.label === "string" ? s.label : s.label.label).replace(/^[\s•]+/, ""));
}

function symbolNames(symbols: unknown): string[] {
  const out: string[] = [];
  const walk = (list: unknown) => {
    for (const s of Array.isArray(list) ? list : []) { out.push((s as { name: string }).name); walk((s as { children?: unknown }).children); }
  };
  walk(symbols);
  return out;
}

describe.skipIf(!config)("real language servers", () => {
  const report: Record<string, unknown> = {};
  afterAll(() => {
    if (config?.report) writeFileSync(config.report, `${JSON.stringify(report, null, 2)}\n`);
  });

  for (const scenario of SCENARIOS) {
    const binary = config?.servers[scenario.id];
    it.skipIf(!binary)(scenario.title, async () => {
      const results: Record<string, Result> = {};
      const entry: Record<string, unknown> = { adapter: scenario.adapter, candidate: scenario.candidate, results };
      report[scenario.id] = entry;
      await runScenario(scenario, config!, binary!, results, entry);
      const failed = REQUIRED.filter((name) => results[name]?.ok === false).map((name) => `${name}: ${results[name].detail}`);
      entry.passed = REQUIRED.filter((name) => results[name]?.ok === true);
      expect(failed, scenario.title).toEqual([]);
    }, 20 * 60_000);
  }
});

async function runScenario(scenario: Scenario, config: Config, binary: Config["servers"][string], results: Record<string, Result>, entry: Record<string, unknown>) {
  const record = async (name: string, run: () => Promise<string>) => {
    const started = Date.now();
    try {
      results[name] = { ok: true, detail: (await run()).slice(0, 400), ms: Date.now() - started };
    } catch (error) {
      results[name] = { ok: false, detail: (error instanceof Error ? error.message : String(error)).slice(0, 400), ms: Date.now() - started };
    }
  };

  // A fresh copy of the fixture, at its canonical path (macOS /var is a link).
  mkdirSync(config.work, { recursive: true });
  const root = realpathSync(mkdtempSync(join(config.work, `fixture-${scenario.id}-`)));
  const home = join(config.work, "home");
  mkdirSync(join(config.work, "tmp"), { recursive: true });
  mkdirSync(home, { recursive: true });
  for (const [relative, text] of Object.entries(scenario.files)) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    writeFileSync(join(root, relative), text.split("${ROOT}").join(root).split("${HOME}").join(home).split("${TMP}").join(join(config.work, "tmp")));
  }
  for (const [relative, target] of Object.entries(binary.link ?? {})) {
    mkdirSync(dirname(join(root, relative)), { recursive: true });
    symlinkSync(target, join(root, relative));
  }
  const javaIsolation = `-Duser.home=${home} -Djava.io.tmpdir=${join(config.work, "tmp")}`;
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "en_US.UTF-8", HOME: home, TMPDIR: join(config.work, "tmp"),
    XDG_CACHE_HOME: join(home, ".cache"), XDG_CONFIG_HOME: join(home, ".config"),
    // Java takes user.home from the account and its temp folder from the
    // system, not HOME and TMPDIR: without these the JetBrains server (and
    // the Maven or Gradle it starts) writes caches, ~/.m2 and an idea-system
    // folder into the real profile.
    IJ_JAVA_OPTIONS: javaIsolation, JAVA_TOOL_OPTIONS: javaIsolation,
    ...config.env,
  };

  const log: string[] = [];
  const configurationAsked = new Set<string>();
  const native = nodeNativeBridge({
    binaries: { [scenario.adapter]: { command: binary.command, args: binary.args, env: binary.env } }, env, log: (line) => log.push(line),
    trace: (body) => {
      if (!body.includes('"workspace/configuration"')) return;
      try {
        const items = (JSON.parse(body) as { params?: { items?: Array<{ section?: string }> } }).params?.items ?? [];
        for (const item of items) configurationAsked.add(item.section ?? "(all)");
      } catch { /* not ours to judge */ }
    },
  });
  let bridge: MonacoLanguageBridge;
  const manager = new LanguageServerManager({
    native,
    trust: {
      status: async (dirs) => dirs.map((dir) => {
        let canonical: string | null = null;
        try { canonical = realpathSync(dir); } catch { /* missing */ }
        return { canonical, trustedRoot: canonical && (canonical === root || canonical.startsWith(`${root}/`)) ? root : null };
      }),
    },
    resolve: async (commands) => commands.map((command) => ({ command, path: command === scenario.candidate ? binary.command : null })),
    settings: () => validateLanguageServerSettings({ idleMinutes: 0 }),
    onDiagnostics: (client, params) => bridge.onDiagnostics(client, params),
    onApplyEdit: (client, params) => bridge.onApplyEdit(client, params),
    onReady: (client) => bridge.onReady(client),
    onEnded: (client) => bridge.onEnded(client),
    onRefresh: (client) => bridge.onRefresh(client),
  });
  const notes: string[] = [];
  const changeset: ChangesetDeps = { manager, isRemote: (model) => bridge.isRemote(model), notify: (title, message) => { notes.push(`${title}: ${message}`); } };
  bridge = new MonacoLanguageBridge({
    manager,
    review: (request) => reviewChangeset(request, changeset),
    readPreview: async (path) => readFileSync(path, "utf8"),
    notify: (message) => { notes.push(message); },
    log: (line) => { log.push(line); },
  });

  const models: FakeModel[] = [];
  const open = async (relative: string, waitMs = 120_000) => {
    const path = join(root, relative);
    const model = fake.monaco.editor.createModel(readFileSync(path, "utf8"), languageFor(path), fake.Uri.file(path));
    models.push(model);
    bridge.attach(model as never, path, false);
    await waitFor(() => bridge.keyFor(model as never) !== null || (!bridge.isPending(model as never) && manager.statuses().some((s) => s.state.kind === "error" || s.state.kind === "unavailable")), waitMs, `${relative} to attach`);
    if (bridge.keyFor(model as never) === null) {
      const status = manager.statuses()[0];
      throw new Error(`not attached: ${JSON.stringify(status?.state)} ${native.sessions.size ? "" : "(no process)"}`);
    }
    if (scenario.save) bridge.saved(model as never);
    return model;
  };
  const provider = (kind: string, model: FakeModel) => {
    const found = fake.providers.filter((p) => p.kind === kind && p.language === model.language && !p.disposed).pop();
    if (!found) throw new Error(`no ${kind} provider for ${model.language}`);
    return found.provider;
  };
  const errorsOn = (model: FakeModel, line: number) => ((fake.markers.get(model) ?? []) as Array<{ severity: number; startLineNumber: number; message: string }>)
    .filter((marker) => marker.severity === 8 && marker.startLineNumber === line);
  const mainPath = join(root, scenario.main);
  const utilPath = join(root, scenario.util);
  const name = identifier(scenario.symbol.needle);
  let client: LanguageClient | null = null;
  let main: FakeModel | null = null;

  try {
    await record("start", async () => {
      main = await open(scenario.main);
      client = manager.runningClients()[0] ?? null;
      if (!client) throw new Error("no running client");
      const caps = client.capabilities;
      entry.server = client.serverInfo;
      entry.capabilities = {
        positionEncoding: caps.positionEncoding ?? "utf-16 (default)",
        textDocumentSync: typeof caps.textDocumentSync === "object" ? caps.textDocumentSync?.change : caps.textDocumentSync,
        pullDiagnostics: !!caps.diagnosticProvider,
        provides: Object.keys(caps).filter((key) => key.endsWith("Provider")).sort(),
      };
      return `${client.serverInfo?.name ?? "?"} ${client.serverInfo?.version ?? ""}`.trim();
    });
    if (!main || !client) return;
    const m: FakeModel = main;
    const errorLine = () => positionOf(m.getValue(), scenario.error.needle).lineNumber;

    await record("diagnostics", async () => {
      await waitFor(() => errorsOn(m, errorLine()).some((marker) => scenario.error.message.test(marker.message)), scenario.waitMs ?? 90_000, "the expected error");
      return errorsOn(m, errorLine()).map((marker) => marker.message).join(" | ");
    });

    await record("hover", async () => {
      const result = await provider("Hover", m).provideHover(m, positionOf(m.getValue(), scenario.symbol.needle, 2), token) as { contents: Array<{ value: string }> } | undefined;
      const text = result?.contents.map((c) => c.value).join("\n") ?? "";
      if (!scenario.hover.test(text)) throw new Error(`hover said: ${text.slice(0, 200) || "(nothing)"}`);
      return text.replace(/\s+/g, " ").slice(0, 160);
    });

    await record("completion", async () => {
      const position = positionOf(m.getValue(), scenario.completion.after, scenario.completion.after.length);
      const completion = provider("CompletionItem", m);
      let list = await completion.provideCompletionItems(m, position, { triggerKind: 1, triggerCharacter: "." }, token);
      let how = "on '.'";
      if (!list) { list = await completion.provideCompletionItems(m, position, { triggerKind: 0 }, token); how = "invoked"; }
      const found = labels(list);
      if (!found.includes(scenario.completion.label)) throw new Error(`${how}: no ${scenario.completion.label} in ${found.slice(0, 15).join(", ") || "(none)"}`);
      return `${how}: ${found.length} items incl. ${scenario.completion.label}`;
    });

    await record("signature", async () => {
      const position = positionOf(m.getValue(), scenario.signature.after, scenario.signature.after.length);
      const help = await provider("SignatureHelp", m).provideSignatureHelp(m, position, token, { triggerKind: 1, isRetrigger: false }) as { value: { signatures: Array<{ label: string }>; activeSignature: number } } | undefined;
      const label = help?.value.signatures[help.value.activeSignature ?? 0]?.label ?? "";
      if (!scenario.signature.label.test(label)) throw new Error(`signature: ${label || "(none)"}`);
      return label;
    });

    await record("definition", async () => {
      const links = await provider("Definition", m).provideDefinition(m, positionOf(m.getValue(), scenario.symbol.needle, 1), token) as Array<{ uri: { scheme: string; path: string }; range: { startLineNumber: number } }> | undefined;
      const hit = (links ?? []).find((link) => {
        if (!link.uri.path.startsWith(`${root}/`) || link.uri.path === mainPath) return false;
        const line = readFileSync(link.uri.path, "utf8").split("\n")[link.range.startLineNumber - 1] ?? "";
        return line.includes(name);
      });
      if (!hit) throw new Error(`definition: ${JSON.stringify(links ?? null).slice(0, 300)}`);
      return `${hit.uri.scheme}:${hit.uri.path.slice(root.length + 1)}:${hit.range.startLineNumber}`;
    });

    await record("references", async () => {
      const refs = await provider("Reference", m).provideReferences(m, positionOf(m.getValue(), scenario.symbol.needle, 1), { includeDeclaration: true }, token) as Array<{ uri: { path: string } }> | undefined;
      const files = new Set((refs ?? []).map((r) => r.uri.path.slice(root.length + 1)));
      if ((refs ?? []).length < 2) throw new Error(`references: ${JSON.stringify(refs ?? null).slice(0, 300)}`);
      return `${refs!.length} in ${[...files].join(", ")}`;
    });

    let util: FakeModel | null = null;
    await record("symbols", async () => {
      util = await open(scenario.util);
      const symbols = await provider("DocumentSymbol", util).provideDocumentSymbols(util, token);
      const names = symbolNames(symbols);
      const missing = scenario.symbols.filter((s) => !names.includes(s));
      if (missing.length) throw new Error(`missing ${missing.join(", ")} in ${names.join(", ")}`);
      return names.join(", ");
    });

    await record("codeActions", async () => {
      const markers = errorsOn(m, errorLine());
      const line = errorLine();
      const end = (m.getValue().split("\n")[line - 1] ?? "").length + 1;
      const result = await provider("CodeAction", m).provideCodeActions(m, new fake.Range(line, 1, line, end), { markers, trigger: 1 }, token) as { actions: Array<{ title: string }> } | undefined;
      return `${result?.actions.length ?? 0} actions${result?.actions.length ? `: ${result.actions.slice(0, 3).map((a) => a.title).join(" | ")}` : ""}`;
    });

    await record("rename", async () => {
      const before = { main: readFileSync(mainPath, "utf8"), util: readFileSync(utilPath, "utf8") };
      const rename = provider("Rename", m);
      const position = positionOf(m.getValue(), scenario.symbol.needle, 1);
      if (rename.resolveRenameLocation) {
        const location = await rename.resolveRenameLocation(m, position, token) as { rejectReason?: string; text?: string } | undefined;
        if (location?.rejectReason) throw new Error(`prepareRename refused: ${location.rejectReason}`);
      }
      const result = await rename.provideRenameEdits(m, position, scenario.symbol.newName, token) as { edits: unknown[]; rejectReason?: string };
      if (result.rejectReason) throw new Error(`rename refused: ${result.rejectReason}`);
      if (result.edits.length) throw new Error(`expected a cross-file rename for review, got ${result.edits.length} in-place edits`);
      await waitFor(() => pendingChangeset() !== null, 30_000, "the review").catch((error) => {
        throw new Error(`${error instanceof Error ? error.message : String(error)}; notes: ${notes.join(" | ") || "(none)"}`);
      });
      const pending = pendingChangeset()!;
      const files = pending.files.map((file) => `${file.path.slice(root.length + 1)} (${file.target})`);
      await applyPendingChangeset(changeset);
      if (pendingChangeset()) throw new Error(`not applied: ${pendingChangeset()!.error}`);
      const after = { main: readFileSync(mainPath, "utf8"), util: readFileSync(utilPath, "utf8") };
      for (const [key, text] of Object.entries(after)) {
        if (!text.includes(scenario.symbol.newName) || text === before[key as keyof typeof before]) throw new Error(`${key} not renamed on disk`);
      }
      if (m.getValue() !== after.main) throw new Error("the open editor copy differs from disk");
      return `reviewed ${files.join(", ")}; written and editors updated`;
    });

    await record("sync", async () => {
      const position = positionOf(m.getValue(), scenario.error.needle);
      const line = position.lineNumber;
      const versionBefore = client!.version(bridge.keyFor(m as never) ? manager.serverUri(bridge.keyFor(m as never)!, mainPath) : "");
      m.type(new fake.Range(line, position.column, line, position.column + scenario.error.needle.length), scenario.error.fix);
      if (scenario.save) { writeFileSync(mainPath, m.getValue()); bridge.saved(m as never); }
      await waitFor(() => errorsOn(m, line).length === 0, scenario.waitMs ?? 90_000, "the error to clear after the fix");
      const versionAfter = client!.version(manager.serverUri(bridge.keyFor(m as never)!, mainPath));
      if (!(versionAfter > versionBefore)) throw new Error(`version did not advance (${versionBefore} → ${versionAfter})`);
      return `incremental edit; version ${versionBefore} → ${versionAfter}; error cleared`;
    });

    if (scenario.messy) {
      await record("formatting", async () => {
        const messy = await open(scenario.messy!);
        const edits = await provider("DocumentFormattingEdit", messy).provideDocumentFormattingEdits(messy, { tabSize: 4, insertSpaces: true }, token) as Array<{ range: never; text: string }> | undefined;
        if (!edits?.length) throw new Error("no formatting edits");
        const before = messy.getValue();
        messy.pushEditOperations([], edits, () => null);
        if (messy.getValue() === before) throw new Error("formatting changed nothing");
        return `${edits.length} edits → ${JSON.stringify(messy.getValue().slice(0, 80))}`;
      });
    } else {
      results.formatting = { ok: null, detail: "server has no formatter", ms: 0 };
    }

    await record("shutdown", async () => {
      const key = manager.keyFor(client!);
      await manager.stop(key, "user");
      await waitFor(() => native.sessions.size === 0, 10_000, "the process to exit");
      if (client!.status !== "stopped") throw new Error(`status ${client!.status}`);
      for (const model of models) if (bridge.keyFor(model as never)) throw new Error("a model is still attached");
      return "shutdown/exit, process group gone, models detached";
    });
  } finally {
    entry.configurationAsked = [...configurationAsked];
    entry.log = log.slice(-20);
    entry.notes = notes.slice(-10);
    const status = manager.statuses()[0];
    if (status && status.state.kind === "error") entry.error = status.state.message;
    await manager.stopAll().catch(() => {});
    await native.stopAll();
    bridge.dispose();
    for (const model of models) model.dispose();
  }
}
