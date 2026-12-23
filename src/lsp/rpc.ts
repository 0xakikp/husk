// JSON-RPC 2.0 over one language-server transport. The native side frames
// messages; this side orders them, correlates requests, times them out,
// cancels them and answers the server's own requests through registered
// handlers. A method without a handler gets MethodNotFound, never a guess.
//
// Ordering: separate Tauri invocations are not guaranteed to arrive in order,
// and a didChange overtaken by a completion request corrupts the server's
// copy of the document. So messages leave through one queue: at most one
// send is in flight, and whatever accumulated meanwhile goes as one batch.

export interface Transport {
  /** Deliver bodies in order, as one unit. */
  send(bodies: string[]): Promise<void>;
}

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>; method: string };
type RequestHandler = (params: unknown) => unknown | Promise<unknown>;
type NotificationHandler = (params: unknown) => void;

export class RpcError extends Error {
  constructor(message: string, readonly code: number, readonly data?: unknown) { super(message); }
}

/** Requests the server cancelled or that Glyph abandoned. */
export const REQUEST_CANCELLED = -32800;
export const CONTENT_MODIFIED = -32801;
/** The server cancelled a request; `data.retriggerRequest` says whether to ask again. */
export const SERVER_CANCELLED = -32802;
const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;
const MAX_PENDING = 256;
const MAX_BATCH = 200;

export class RpcConnection {
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private requestHandlers = new Map<string, RequestHandler>();
  private notificationHandlers = new Map<string, NotificationHandler>();
  private outbox: string[] = [];
  private flushing = false;
  private closed = false;
  /** Called once when the transport fails; the connection is closed. */
  onTransportError: ((error: Error) => void) | null = null;

  constructor(private transport: Transport, private defaultTimeoutMs = 15_000) {}

  onRequest(method: string, handler: RequestHandler) { this.requestHandlers.set(method, handler); }
  onNotification(method: string, handler: NotificationHandler) { this.notificationHandlers.set(method, handler); }

  get pendingCount() { return this.pending.size; }
  get isClosed() { return this.closed; }

  private enqueue(body: string) {
    if (this.closed) return;
    this.outbox.push(body);
    if (!this.flushing) void this.flush();
  }

  private async flush() {
    this.flushing = true;
    try {
      while (this.outbox.length && !this.closed) {
        const batch = this.outbox.splice(0, MAX_BATCH);
        await this.transport.send(batch);
      }
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      this.close(failure.message);
      this.onTransportError?.(failure);
    } finally {
      this.flushing = false;
    }
  }

  request<T = unknown>(method: string, params?: unknown, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
    if (this.closed) return Promise.reject(new RpcError("The language server has stopped.", REQUEST_CANCELLED));
    if (this.pending.size >= MAX_PENDING) return Promise.reject(new RpcError("The language server is not keeping up.", REQUEST_CANCELLED));
    if (options.signal?.aborted) return Promise.reject(new RpcError("Cancelled", REQUEST_CANCELLED));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
      const timer = setTimeout(() => this.abandon(id, `${method} timed out after ${Math.round(timeoutMs / 1000)} s`), timeoutMs);
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer, method });
      options.signal?.addEventListener("abort", () => this.abandon(id, "Cancelled"), { once: true });
      this.enqueue(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) }));
    });
  }

  notify(method: string, params?: unknown) {
    this.enqueue(JSON.stringify({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) }));
  }

  /** Resolves when everything queued so far has been handed to the transport. */
  async drain(): Promise<void> {
    while ((this.flushing || this.outbox.length) && !this.closed) await new Promise((resolve) => setTimeout(resolve, 5));
  }

  /** Stop waiting for a request and tell the server (it may still answer). */
  private abandon(id: number, reason: string) {
    if (!this.pending.has(id)) return;
    this.settle(id, undefined, new RpcError(reason, REQUEST_CANCELLED));
    this.notify("$/cancelRequest", { id });
  }

  private settle(id: number, result: unknown, error?: Error) {
    const entry = this.pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(id);
    if (error) entry.reject(error); else entry.resolve(result);
  }

  /** Feed one message body from the server. Malformed input is dropped. */
  receive(body: string) {
    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(body);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
      message = parsed as Record<string, unknown>;
    } catch { return; }
    const id = message.id;
    const method = typeof message.method === "string" ? message.method : null;
    if (method && (typeof id === "number" || typeof id === "string")) {
      void this.answer(id, method, message.params);
    } else if (method) {
      try { this.notificationHandlers.get(method)?.(message.params); } catch { /* a handler bug must not stop the stream */ }
    } else if (typeof id === "number" && Number.isSafeInteger(id)) {
      const error = message.error as { message?: unknown; code?: unknown; data?: unknown } | undefined;
      if (error && typeof error === "object") {
        this.settle(id, undefined, new RpcError(typeof error.message === "string" ? error.message.slice(0, 2000) : "Language server error", typeof error.code === "number" ? error.code : INTERNAL_ERROR, error.data));
      } else if ("result" in message) {
        this.settle(id, message.result ?? null);
      }
    }
  }

  private async answer(id: number | string, method: string, params: unknown) {
    const handler = this.requestHandlers.get(method);
    let reply: Record<string, unknown>;
    if (!handler) {
      reply = { jsonrpc: "2.0", id, error: { code: METHOD_NOT_FOUND, message: `Glyph does not handle ${method}` } };
    } else {
      try {
        reply = { jsonrpc: "2.0", id, result: (await handler(params)) ?? null };
      } catch (error) {
        reply = { jsonrpc: "2.0", id, error: { code: INTERNAL_ERROR, message: error instanceof Error ? error.message : String(error) } };
      }
    }
    this.enqueue(JSON.stringify(reply));
  }

  /** The process ended: fail everything still waiting, send nothing more. */
  close(reason = "The language server has stopped.") {
    this.closed = true;
    this.outbox = [];
    for (const id of [...this.pending.keys()]) this.settle(id, undefined, new RpcError(reason, REQUEST_CANCELLED));
  }
}
