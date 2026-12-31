// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: http.fetch }));

import {
  checkLocalServer,
  describeTest,
  findLocalServers,
  formatBytes,
  lastLocalCheck,
  localAddressProblem,
  localModelOptions,
  memoryFit,
  rememberLocalChecks,
  resetLocalCatalogForTests,
  runtimeFor,
  sameServer,
  serversToCheck,
  testLocalModel,
  type LocalServerCheck,
} from "./localRuntime";

const json = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

beforeEach(() => {
  http.fetch.mockReset();
  localStorage.clear();
  resetLocalCatalogForTests();
});

describe("finding a local model server", () => {
  it("lists the models an OpenAI-compatible server serves, once each", async () => {
    http.fetch.mockResolvedValue(json({ data: [{ id: "qwen2.5-coder-7b" }, { id: "qwen2.5-coder-7b" }, { id: 7 }, null, { id: " " }, { id: "llama-3.2-3b" }] }));
    const check = await checkLocalServer("http://localhost:1234/v1/");
    expect(check).toEqual({ state: "ready", runtime: "LM Studio", baseURL: "http://localhost:1234/v1", models: [{ id: "qwen2.5-coder-7b" }, { id: "llama-3.2-3b" }] });
    expect(http.fetch).toHaveBeenCalledTimes(1);
    expect(http.fetch.mock.calls[0][0]).toBe("http://localhost:1234/v1/models");
    expect(http.fetch.mock.calls[0][1]).toMatchObject({ method: "GET", connectTimeout: 3000 });
  });

  it("adds Ollama's sizes and quantisation, and keeps the ids when Ollama cannot say", async () => {
    http.fetch.mockImplementation(async (url: string) => url.endsWith("/api/tags")
      ? json({ models: [{ name: "qwen2.5-coder:7b", size: 4_683_087_332, details: { parameter_size: "7.6B", quantization_level: "Q4_K_M" } }, { name: "other:1b", size: -1 }] })
      : json({ data: [{ id: "qwen2.5-coder:7b" }, { id: "llama3.2:3b" }] }));
    const check = await checkLocalServer("http://127.0.0.1:11434/v1");
    expect(http.fetch.mock.calls.map((call) => call[0])).toEqual(["http://127.0.0.1:11434/v1/models", "http://127.0.0.1:11434/api/tags"]);
    expect(check).toMatchObject({ state: "ready", runtime: "Ollama" });
    expect(check.state === "ready" && check.models).toEqual([
      { id: "qwen2.5-coder:7b", bytes: 4_683_087_332, parameters: "7.6B", quantization: "Q4_K_M" },
      { id: "llama3.2:3b" },
    ]);

    http.fetch.mockReset().mockImplementation(async (url: string) => {
      if (url.endsWith("/api/tags")) throw new Error("connection reset");
      return json({ data: [{ id: "llama3.2:3b" }] });
    });
    expect(await checkLocalServer("http://localhost:11434/v1")).toMatchObject({ state: "ready", models: [{ id: "llama3.2:3b" }] });
  });

  it("says what is wrong with an address that answers but is not usable", async () => {
    http.fetch.mockResolvedValue(json({}, 404));
    expect(await checkLocalServer("http://localhost:11434")).toMatchObject({ state: "failed", detail: expect.stringContaining("usually ends in /v1, for example http://localhost:11434/v1") });
    expect(await checkLocalServer("http://localhost:11434/v1")).toMatchObject({ state: "failed", detail: expect.stringContaining("does not list models") });
    http.fetch.mockResolvedValue(json({}, 401));
    expect(await checkLocalServer("http://localhost:8000/v1")).toMatchObject({ state: "failed", runtime: "OpenAI-compatible server", detail: expect.stringContaining("Glyph sends no key") });
    http.fetch.mockResolvedValue(json({ models: [] }));
    expect(await checkLocalServer("http://localhost:8000/v1")).toMatchObject({ state: "failed", detail: expect.stringContaining("not with a list of models") });
    http.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => { throw new SyntaxError("not JSON"); } });
    expect(await checkLocalServer("http://localhost:8000/v1")).toMatchObject({ state: "failed" });
  });

  it("reports a server that is not running, or does not answer in time", async () => {
    http.fetch.mockRejectedValue(new Error("error sending request: connection refused"));
    expect(await checkLocalServer("http://localhost:11434/v1")).toEqual({ state: "absent", runtime: "Ollama", baseURL: "http://localhost:11434/v1", detail: "Nothing answered at http://localhost:11434/v1." });

    vi.useFakeTimers();
    try {
      http.fetch.mockImplementation((_url: string, init: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      }));
      const pending = checkLocalServer("http://localhost:1234/v1");
      await vi.advanceTimersByTimeAsync(3000);
      expect(await pending).toMatchObject({ state: "absent", detail: "Nothing answered at http://localhost:1234/v1 within 3 seconds." });
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops when asked, rather than reporting the server absent", async () => {
    const controller = new AbortController();
    http.fetch.mockImplementation((_url: string, init: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const pending = checkLocalServer("http://localhost:1234/v1", controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow("aborted");
  });

  it("sends nothing to an address that is not on this Mac or not plain http", async () => {
    for (const address of ["http://192.168.1.20:11434/v1", "https://localhost:1234/v1", "http://example.invalid:1234/v1", "localhost:1234", ""]) {
      expect(await checkLocalServer(address), address).toMatchObject({ state: "failed" });
      expect(localAddressProblem(address), address).not.toBeNull();
    }
    expect(http.fetch).not.toHaveBeenCalled();
    expect(localAddressProblem("http://127.0.0.1:1234/v1")).toBeNull();
  });

  it("checks the configured address first, then each known runtime once", async () => {
    expect(serversToCheck("http://127.0.0.1:11434/v1/")).toEqual(["http://127.0.0.1:11434/v1", "http://localhost:1234/v1"]);
    expect(serversToCheck("http://localhost:8080/v1")).toEqual(["http://localhost:8080/v1", "http://localhost:11434/v1", "http://localhost:1234/v1"]);
    expect(serversToCheck("  ")).toEqual(["http://localhost:11434/v1", "http://localhost:1234/v1"]);
    http.fetch.mockRejectedValue(new Error("refused"));
    const checks = await findLocalServers("http://localhost:8080/v1");
    expect(checks.map((check) => [check.runtime, check.state])).toEqual([["OpenAI-compatible server", "absent"], ["Ollama", "absent"], ["LM Studio", "absent"]]);
  });

  it("names runtimes by their usual port on this Mac only", () => {
    expect(runtimeFor("http://localhost:11434/v1")).toBe("Ollama");
    expect(runtimeFor("http://127.0.0.1:1234/v1")).toBe("LM Studio");
    expect(runtimeFor("http://10.0.0.2:11434/v1")).toBe("OpenAI-compatible server");
    expect(sameServer("http://localhost:1234/v1/", "http://127.0.0.1:1234/v1")).toBe(true);
    expect(sameServer("http://localhost:1234/v1", "http://localhost:1234")).toBe(false);
    expect(sameServer("http://localhost:1234/v1", "http://localhost:11434/v1")).toBe(false);
  });
});

describe("the models Ask Glyph offers", () => {
  const ready = (baseURL: string, ids: string[]): LocalServerCheck => ({ state: "ready", runtime: runtimeFor(baseURL), baseURL, models: ids.map((id) => ({ id })) });

  it("remembers each address's last check on this device, newest first and bounded", () => {
    rememberLocalChecks([ready("http://localhost:11434/v1", ["a"]), { state: "absent", runtime: "LM Studio", baseURL: "http://localhost:1234/v1", detail: "Nothing answered." }], 1000);
    expect(lastLocalCheck("http://127.0.0.1:11434/v1")).toMatchObject({ checkedAt: 1000, check: { state: "ready" } });
    resetLocalCatalogForTests();
    expect(lastLocalCheck("http://localhost:1234/v1")?.check.state).toBe("absent");
    rememberLocalChecks([ready("http://localhost:11434/v1", ["b"])], 2000);
    expect(JSON.parse(localStorage.getItem("glyph.ai.localModels.v1")!).map((entry: { baseURL: string }) => entry.baseURL)).toEqual(["http://localhost:11434/v1", "http://localhost:1234/v1"]);
    for (let port = 9000; port < 9010; port++) rememberLocalChecks([ready(`http://localhost:${port}/v1`, ["x"])], port);
    expect(JSON.parse(localStorage.getItem("glyph.ai.localModels.v1")!)).toHaveLength(8);
  });

  it("ignores a damaged record instead of failing", () => {
    localStorage.setItem("glyph.ai.localModels.v1", "{not json");
    expect(lastLocalCheck("http://localhost:11434/v1")).toBeUndefined();
    resetLocalCatalogForTests();
    localStorage.setItem("glyph.ai.localModels.v1", JSON.stringify([{ baseURL: "http://localhost:11434/v1", checkedAt: 1, check: { state: "ready" } }, { baseURL: 4 }]));
    expect(lastLocalCheck("http://localhost:11434/v1")).toBeUndefined();
  });

  it("offers what the configured address served, keeping the default and current models", () => {
    expect(localModelOptions("http://localhost:11434/v1", [undefined, undefined], "lmstudio-local")).toEqual([{ id: "lmstudio-local", label: "LM Studio" }]);
    rememberLocalChecks([ready("http://localhost:11434/v1", ["qwen2.5-coder:7b", "llama3.2:3b"]), ready("http://localhost:1234/v1", ["lms-model"])]);
    expect(localModelOptions("http://127.0.0.1:11434/v1", ["my-default", "llama3.2:3b"], "lmstudio-local").map((option) => option.id))
      .toEqual(["qwen2.5-coder:7b", "llama3.2:3b", "my-default"]);
    rememberLocalChecks([{ state: "absent", runtime: "Ollama", baseURL: "http://localhost:11434/v1", detail: "Nothing answered." }]);
    expect(localModelOptions("http://localhost:11434/v1", ["my-default", undefined], "lmstudio-local").map((option) => option.id)).toEqual(["my-default"]);
  });

  it("estimates whether a model fits in memory from its size", () => {
    const gib = 1024 * 1024 * 1024;
    expect(memoryFit(4 * gib, 16 * 1024)).toBe("fits");
    expect(memoryFit(10 * gib, 16 * 1024)).toBe("tight");
    expect(memoryFit(15 * gib, 16 * 1024)).toBe("too-large");
    expect(memoryFit(undefined, 16 * 1024)).toBe("unknown");
    expect(memoryFit(4 * gib, undefined)).toBe("unknown");
    expect(formatBytes(4_683_087_332)).toBe("4.7 GB");
    expect(formatBytes(40_000_000_000)).toBe("40 GB");
    expect(formatBytes(800_000_000)).toBe("800 MB");
  });
});

describe("testing a model", () => {
  const clock = (...times: number[]) => () => times.shift() ?? 0;

  it("times the first text and the whole answer", async () => {
    const stream = vi.fn(async (onDelta: (text: string) => void) => { onDelta(" "); onDelta("one, two"); onDelta(", three"); });
    const result = await testLocalModel(stream, new AbortController().signal, clock(100, 1100, 3100));
    expect(result).toEqual({ state: "passed", firstTextMs: 1000, totalMs: 3000, characters: 16, reply: "one, two, three" });
    expect(describeTest(result as Extract<typeof result, { state: "passed" }>)).toBe("Answered in 3.0 s: first text after 1.0 s, then about 8 characters a second.");
  });

  it("reports the server's reason when the model does not answer", async () => {
    const stream = vi.fn(async () => { throw new Error('model "x" not found, try pulling it first'); });
    expect(await testLocalModel(stream, new AbortController().signal)).toEqual({ state: "failed", detail: 'The model did not answer: model "x" not found, try pulling it first' });
    const empty = vi.fn(async (onDelta: (text: string) => void) => { onDelta("  "); });
    expect(await testLocalModel(empty, new AbortController().signal)).toEqual({ state: "failed", detail: "The model answered with nothing." });
  });

  it("counts an answer cut at the test's length as answered, but not a budget spent thinking", async () => {
    const limit = new Error("The model reached its output limit. This reply may be incomplete.");
    const cut = vi.fn(async (onDelta: (text: string) => void) => { onDelta("one, two"); throw limit; });
    expect(await testLocalModel(cut, new AbortController().signal, clock(0, 10, 20))).toMatchObject({ state: "passed", reply: "one, two" });
    const thinking = vi.fn(async () => { throw limit; });
    expect(await testLocalModel(thinking, new AbortController().signal)).toMatchObject({ state: "failed", detail: expect.stringContaining("whole reply budget without answering") });
  });

  it("stops when asked", async () => {
    const controller = new AbortController();
    const stream = vi.fn(async (_onDelta: (text: string) => void, signal: AbortSignal) => {
      controller.abort();
      throw signal.reason ?? new Error("aborted");
    });
    await expect(testLocalModel(stream, controller.signal)).rejects.toBeDefined();
  });
});
