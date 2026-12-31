import { useSyncExternalStore } from "react";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";

/* Local models (Phase 10E). Glyph finds a model server that is already running
   on this Mac, lists the models it serves, lets the user choose one, and tests
   one when asked. Downloading, storing and verifying model files stays with the
   runtime that serves them (Ollama, LM Studio): Glyph never downloads a model
   and starts no server. Every request here goes to this Mac only, because the
   HTTP scope (src-tauri/capabilities/default.json) allows nothing else for
   plain http. */

export type LocalRuntime = "Ollama" | "LM Studio" | "OpenAI-compatible server";

/** The default addresses of the runtimes Glyph knows, on this Mac. */
export const LOCAL_SERVERS: { runtime: LocalRuntime; baseURL: string }[] = [
  { runtime: "Ollama", baseURL: "http://localhost:11434/v1" },
  { runtime: "LM Studio", baseURL: "http://localhost:1234/v1" },
];

export type LocalModel = {
  id: string;
  /** Size on disk, when the runtime reports it (Ollama does). */
  bytes?: number;
  parameters?: string;
  quantization?: string;
};

export type LocalServerCheck =
  | { state: "ready"; runtime: LocalRuntime; baseURL: string; models: LocalModel[] }
  | { state: "absent" | "failed"; runtime: LocalRuntime; baseURL: string; detail: string };

const LOOPBACK = new Set(["localhost", "127.0.0.1"]);
const CHECK_TIMEOUT_MS = 3000;

export function normaliseBaseURL(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

function parse(baseURL: string): URL | null {
  try {
    return new URL(normaliseBaseURL(baseURL));
  } catch {
    return null;
  }
}

/** Which runtime usually serves this address. A guess from the port, used
 *  for labels and for asking Ollama about model sizes; nothing depends on it
 *  for safety. */
export function runtimeFor(baseURL: string): LocalRuntime {
  const url = parse(baseURL);
  if (url && LOOPBACK.has(url.hostname)) {
    const match = LOCAL_SERVERS.find((server) => new URL(server.baseURL).port === url.port);
    if (match) return match.runtime;
  }
  return "OpenAI-compatible server";
}

/** Two addresses of one server: localhost and 127.0.0.1 are the same here. */
export function sameServer(a: string, b: string): boolean {
  const left = parse(a);
  const right = parse(b);
  if (!left || !right) return normaliseBaseURL(a) === normaliseBaseURL(b);
  const host = (url: URL) => LOOPBACK.has(url.hostname) ? "loopback" : url.hostname;
  return left.protocol === right.protocol && host(left) === host(right) && left.port === right.port
    && left.pathname.replace(/\/+$/, "") === right.pathname.replace(/\/+$/, "");
}

/** Why an address cannot be used, before anything is sent to it. */
export function localAddressProblem(baseURL: string): string | null {
  const url = parse(baseURL);
  if (!url) return "This is not an address. Use one like http://localhost:11434/v1.";
  if (url.protocol !== "http:" || !LOOPBACK.has(url.hostname)) return "Glyph reaches model servers on this Mac only: use http://localhost or http://127.0.0.1 with the server's port.";
  return null;
}

function statusDetail(status: number, baseURL: string): string {
  if (status === 404 && !/\/v1$/.test(baseURL)) return `It answered HTTP 404 at ${baseURL}/models. The address usually ends in /v1, for example http://localhost:11434/v1.`;
  if (status === 404) return `It answered HTTP 404 at ${baseURL}/models: this address does not list models the way an OpenAI-compatible server does.`;
  if (status === 401 || status === 403) return `It refused the request (HTTP ${status}). Glyph sends no key to a local server.`;
  return `It answered HTTP ${status} at ${baseURL}/models.`;
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Ollama reports each model's size and quantisation; other servers list ids
 *  only. A failure here leaves the ids as they are. */
async function ollamaDetails(baseURL: string, models: LocalModel[], signal: AbortSignal): Promise<LocalModel[]> {
  try {
    const response = await tauriFetch(`${baseURL.replace(/\/v1$/, "")}/api/tags`, { method: "GET", signal, connectTimeout: CHECK_TIMEOUT_MS });
    if (!response.ok) return models;
    const body = await response.json() as { models?: unknown };
    const tags = new Map<string, Record<string, unknown>>();
    for (const tag of Array.isArray(body.models) ? body.models : []) {
      if (!tag || typeof tag !== "object") continue;
      const record = tag as Record<string, unknown>;
      const name = stringOrUndefined(record.name) ?? stringOrUndefined(record.model);
      if (name) tags.set(name, record);
    }
    return models.map((model) => {
      const tag = tags.get(model.id);
      if (!tag) return model;
      const details = tag.details && typeof tag.details === "object" ? tag.details as Record<string, unknown> : {};
      const bytes = typeof tag.size === "number" && Number.isFinite(tag.size) && tag.size > 0 ? tag.size : undefined;
      return { ...model, bytes, parameters: stringOrUndefined(details.parameter_size), quantization: stringOrUndefined(details.quantization_level) };
    });
  } catch {
    return models;
  }
}

/** Ask one server what it serves. Throws only when `signal` stops it. */
export async function checkLocalServer(baseURL: string, signal?: AbortSignal): Promise<LocalServerCheck> {
  const base = normaliseBaseURL(baseURL);
  const runtime = runtimeFor(base);
  const problem = localAddressProblem(base);
  if (problem) return { state: "failed", runtime, baseURL: base, detail: problem };
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, CHECK_TIMEOUT_MS);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const response = await tauriFetch(`${base}/models`, { method: "GET", signal: controller.signal, connectTimeout: CHECK_TIMEOUT_MS });
    if (!response.ok) return { state: "failed", runtime, baseURL: base, detail: statusDetail(response.status, base) };
    const body = await response.json().catch(() => null) as { data?: unknown } | null;
    if (!body || !Array.isArray(body.data)) return { state: "failed", runtime, baseURL: base, detail: "It answered, but not with a list of models. Is this an OpenAI-compatible server?" };
    const ids = [...new Set(body.data.map((entry) => stringOrUndefined((entry as { id?: unknown } | null)?.id)).filter((id): id is string => !!id))];
    const models = ids.map((id) => ({ id }));
    return { state: "ready", runtime, baseURL: base, models: runtime === "Ollama" ? await ollamaDetails(base, models, controller.signal) : models };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { state: "absent", runtime, baseURL: base, detail: controller.signal.aborted ? `Nothing answered at ${base} within ${CHECK_TIMEOUT_MS / 1000} seconds.` : `Nothing answered at ${base}.` };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

/** The configured address first, then each known runtime not already named. */
export function serversToCheck(configured: string): string[] {
  const addresses: string[] = [];
  for (const address of [configured, ...LOCAL_SERVERS.map((server) => server.baseURL)]) {
    const base = normaliseBaseURL(address);
    if (base && !addresses.some((known) => sameServer(known, base))) addresses.push(base);
  }
  return addresses;
}

export function findLocalServers(configured: string, signal?: AbortSignal): Promise<LocalServerCheck[]> {
  return Promise.all(serversToCheck(configured).map((address) => checkLocalServer(address, signal)));
}

/* What each address served when it was last checked, so Ask Glyph's model
   picker can offer those models without asking the server again. Kept in
   this device's storage; it holds model names and sizes only. */

const CATALOG_KEY = "glyph.ai.localModels.v1";
const CATALOG_LIMIT = 8;

export type LocalCatalogEntry = { baseURL: string; checkedAt: number; check: LocalServerCheck };
type Catalog = LocalCatalogEntry[];

function readCatalog(): Catalog {
  try {
    const parsed = JSON.parse(localStorage.getItem(CATALOG_KEY) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is LocalCatalogEntry => !!entry && typeof entry === "object"
      && typeof (entry as LocalCatalogEntry).baseURL === "string"
      && typeof (entry as LocalCatalogEntry).checkedAt === "number"
      && !!(entry as LocalCatalogEntry).check && typeof (entry as LocalCatalogEntry).check.state === "string"
      && ((entry as LocalCatalogEntry).check.state !== "ready" || Array.isArray(((entry as LocalCatalogEntry).check as { models?: unknown }).models)))
      .slice(0, CATALOG_LIMIT);
  } catch {
    return [];
  }
}

let catalog: Catalog | null = null;
const listeners = new Set<() => void>();

function current(): Catalog {
  if (!catalog) catalog = readCatalog();
  return catalog;
}

export function rememberLocalChecks(checks: LocalServerCheck[], now = Date.now()): void {
  let next = current();
  for (const check of checks) next = [{ baseURL: check.baseURL, checkedAt: now, check }, ...next.filter((entry) => !sameServer(entry.baseURL, check.baseURL))];
  catalog = next.slice(0, CATALOG_LIMIT);
  try {
    localStorage.setItem(CATALOG_KEY, JSON.stringify(catalog));
  } catch {
    /* Storage full or unavailable: the picker offers the configured model. */
  }
  for (const listener of listeners) listener();
}

/** The last check of this address, if there was one. */
export function lastLocalCheck(baseURL: string): LocalCatalogEntry | undefined {
  return current().find((entry) => sameServer(entry.baseURL, baseURL));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders when a check is remembered. */
export function useLocalCatalog(): readonly LocalCatalogEntry[] {
  return useSyncExternalStore(subscribe, current, current);
}

/** For tests: forget the in-memory copy so storage is read again. */
export function resetLocalCatalogForTests(): void {
  catalog = null;
}

/** The models a conversation can pick from the local server: what the
 *  configured address served when last checked, then the configured and
 *  current models when that list does not include them. */
export function localModelOptions(baseURL: string, models: (string | undefined)[], fallback: string): { id: string; label: string }[] {
  const check = lastLocalCheck(baseURL)?.check;
  const served = check?.state === "ready" ? check.models.map((model) => model.id) : [];
  const ids = [...new Set([...served, ...models.filter((id): id is string => !!id)])];
  return (ids.length ? ids : [fallback]).map((id) => ({ id, label: id === "lmstudio-local" ? "LM Studio" : id }));
}

export function formatBytes(bytes: number): string {
  const gb = bytes / 1e9;
  return gb >= 1 ? `${gb.toFixed(gb >= 10 ? 0 : 1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/** Whether a model of this size is likely to fit, from this Mac's memory. A
 *  model needs at least its file size in memory, and more for its context. */
export function memoryFit(bytes: number | undefined, totalMemoryMiB: number | undefined): "fits" | "tight" | "too-large" | "unknown" {
  if (!bytes || !totalMemoryMiB) return "unknown";
  const total = totalMemoryMiB * 1024 * 1024;
  if (bytes >= total * 0.9) return "too-large";
  if (bytes >= total * 0.6) return "tight";
  return "fits";
}

/* An explicit test of one model: load and answer. It goes through the same
   client Ask Glyph uses (passed in, so this module stays free of it). */

export type LocalModelTest =
  | { state: "passed"; firstTextMs: number; totalMs: number; characters: number; reply: string }
  | { state: "failed"; detail: string };

export const LOCAL_TEST_PROMPT = "List the numbers from one to forty in words, separated by commas, and nothing else.";

type Stream = (onDelta: (text: string) => void, signal: AbortSignal) => Promise<void>;

export async function testLocalModel(stream: Stream, signal: AbortSignal, now: () => number = () => performance.now()): Promise<LocalModelTest> {
  const started = now();
  let first: number | undefined;
  let reply = "";
  try {
    await stream((text) => {
      if (first === undefined && text.trim()) first = now();
      reply += text;
    }, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    // The test's reply budget is small; reaching it after answering still
    // shows the model loaded and generated.
    if (!reply.trim() || !/output limit/i.test(message)) {
      return { state: "failed", detail: /output limit/i.test(message)
        ? "The model used the test's whole reply budget without answering; reasoning models think first. It loaded and generated, but Glyph could not time an answer."
        : `The model did not answer: ${message}` };
    }
  }
  const finished = now();
  if (!reply.trim()) return { state: "failed", detail: "The model answered with nothing." };
  return { state: "passed", firstTextMs: Math.max(0, (first ?? finished) - started), totalMs: Math.max(0, finished - started), characters: reply.length, reply: reply.trim() };
}

export function describeTest(result: Extract<LocalModelTest, { state: "passed" }>): string {
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  const generating = Math.max(1, result.totalMs - result.firstTextMs);
  const rate = Math.round(result.characters / (generating / 1000));
  return `Answered in ${seconds(result.totalMs)}: first text after ${seconds(result.firstTextMs)}, then about ${rate} characters a second.`;
}
