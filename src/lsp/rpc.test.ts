import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTENT_MODIFIED, REQUEST_CANCELLED, RpcConnection, RpcError, type Transport } from "./rpc";

function transport() {
  const batches: string[][] = [];
  let release: (() => void) | null = null;
  let hold = false;
  const t: Transport & { batches: string[][]; holdNext(): void; releaseHeld(): void; fail?: Error } = {
    batches,
    async send(bodies) {
      if (t.fail) throw t.fail;
      batches.push(bodies);
      if (hold) { hold = false; await new Promise<void>((resolve) => { release = resolve; }); }
    },
    holdNext() { hold = true; },
    releaseHeld() { release?.(); release = null; },
  };
  return t;
}
const sent = (t: ReturnType<typeof transport>) => t.batches.flat().map((body) => JSON.parse(body));
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => { vi.useRealTimers(); });

describe("ordering", () => {
  it("keeps one send in flight and batches what queued meanwhile, in order", async () => {
    const t = transport();
    const rpc = new RpcConnection(t);
    t.holdNext();
    rpc.notify("textDocument/didOpen", { n: 1 });
    rpc.notify("textDocument/didChange", { n: 2 });
    void rpc.request("textDocument/completion", { n: 3 }).catch(() => {});
    await flush();
    expect(t.batches).toHaveLength(1);
    expect(t.batches[0].map((b) => JSON.parse(b).method)).toEqual(["textDocument/didOpen"]);
    t.releaseHeld();
    await flush();
    expect(t.batches).toHaveLength(2);
    expect(t.batches[1].map((b) => JSON.parse(b).method)).toEqual(["textDocument/didChange", "textDocument/completion"]);
    rpc.close();
  });
});

describe("requests", () => {
  it("correlates responses by id and resolves null results", async () => {
    const t = transport();
    const rpc = new RpcConnection(t);
    const first = rpc.request("a");
    const second = rpc.request("b");
    await flush();
    const [a, b] = sent(t);
    rpc.receive(JSON.stringify({ jsonrpc: "2.0", id: b.id, result: "second" }));
    rpc.receive(JSON.stringify({ jsonrpc: "2.0", id: a.id, result: null }));
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toBe("second");
  });

  it("rejects with the server's error code and message", async () => {
    const t = transport();
    const rpc = new RpcConnection(t);
    const pending = rpc.request("a");
    await flush();
    rpc.receive(JSON.stringify({ jsonrpc: "2.0", id: sent(t)[0].id, error: { code: CONTENT_MODIFIED, message: "modified" } }));
    await expect(pending).rejects.toMatchObject({ code: CONTENT_MODIFIED, message: "modified" });
  });

  it("times out, tells the server to cancel and ignores a late answer", async () => {
    vi.useFakeTimers();
    const t = transport();
    const rpc = new RpcConnection(t, 1_000);
    const pending = rpc.request("slow");
    const settled = pending.catch((error: RpcError) => error);
    await vi.advanceTimersByTimeAsync(1_001);
    const error = await settled;
    expect(error).toBeInstanceOf(RpcError);
    expect((error as RpcError).code).toBe(REQUEST_CANCELLED);
    expect((error as RpcError).message).toMatch(/timed out/);
    await vi.advanceTimersByTimeAsync(1);
    const messages = sent(t);
    expect(messages[messages.length - 1]).toMatchObject({ method: "$/cancelRequest", params: { id: messages[0].id } });
    expect(() => rpc.receive(JSON.stringify({ jsonrpc: "2.0", id: messages[0].id, result: 1 }))).not.toThrow();
    expect(rpc.pendingCount).toBe(0);
  });

  it("cancels through an AbortSignal", async () => {
    const t = transport();
    const rpc = new RpcConnection(t);
    const controller = new AbortController();
    const pending = rpc.request("hover", {}, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: REQUEST_CANCELLED, message: "Cancelled" });
    await flush();
    expect(sent(t).map((m) => m.method)).toEqual(["hover", "$/cancelRequest"]);
  });

  it("refuses new requests once too many are waiting", async () => {
    const rpc = new RpcConnection(transport());
    for (let i = 0; i < 256; i += 1) void rpc.request("x").catch(() => {});
    await expect(rpc.request("one-too-many")).rejects.toMatchObject({ code: REQUEST_CANCELLED });
    rpc.close();
  });
});

describe("server messages", () => {
  it("answers unhandled server requests with MethodNotFound and handled ones with their result", async () => {
    const t = transport();
    const rpc = new RpcConnection(t);
    rpc.onRequest("workspace/configuration", () => [{ a: 1 }]);
    rpc.receive(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "workspace/configuration", params: {} }));
    rpc.receive(JSON.stringify({ jsonrpc: "2.0", id: "x", method: "unknown/method" }));
    await flush(); await flush();
    const replies = sent(t);
    expect(replies.find((r) => r.id === 7)).toMatchObject({ result: [{ a: 1 }] });
    expect(replies.find((r) => r.id === "x")).toMatchObject({ error: { code: -32601 } });
  });

  it("drops malformed input without throwing and isolates notification handler bugs", () => {
    const rpc = new RpcConnection(transport());
    const handler = vi.fn(() => { throw new Error("bug"); });
    rpc.onNotification("n", handler);
    for (const body of ["", "{", "[]", "null", "42", JSON.stringify({ id: 1.5, result: 1 }), JSON.stringify({ id: 1 })]) {
      expect(() => rpc.receive(body)).not.toThrow();
    }
    expect(() => rpc.receive(JSON.stringify({ jsonrpc: "2.0", method: "n" }))).not.toThrow();
    expect(handler).toHaveBeenCalledOnce();
  });
});

describe("closing", () => {
  it("fails everything waiting and sends nothing more", async () => {
    const t = transport();
    const rpc = new RpcConnection(t);
    const pending = rpc.request("a");
    rpc.close("stopped");
    await expect(pending).rejects.toMatchObject({ message: "stopped" });
    rpc.notify("later");
    await flush();
    expect(sent(t).map((m) => m.method)).not.toContain("later");
    await expect(rpc.request("b")).rejects.toBeInstanceOf(RpcError);
  });

  it("closes and reports once when the transport fails", async () => {
    const t = transport();
    t.fail = new Error("pipe closed");
    const rpc = new RpcConnection(t);
    const onError = vi.fn();
    rpc.onTransportError = onError;
    const pending = rpc.request("a");
    await expect(pending).rejects.toMatchObject({ message: "pipe closed" });
    expect(onError).toHaveBeenCalledOnce();
    expect(rpc.isClosed).toBe(true);
  });
});
