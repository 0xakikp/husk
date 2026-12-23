// Test support only (never imported by the app): an in-memory NativeBridge
// that plays a language server, so the client, manager and bridge can be
// exercised without processes.

import type { NativeBridge, NativeEvent, NativeStart } from "./client";

export type Message = { jsonrpc: "2.0"; id?: number | string; method?: string; params?: any; result?: any; error?: any };

export interface FakeSession {
  id: number;
  root: string;
  serverId: string;
  command: string;
  args: string[];
  onEvent: (event: NativeEvent) => void;
  received: Message[];
  stopped: boolean;
  failSends: boolean;
}

export class FakeNative implements NativeBridge {
  sessions: FakeSession[] = [];
  private nextId = 1;
  /** Capabilities answered to initialize. */
  capabilities: Record<string, unknown> = { textDocumentSync: 2 };
  /** Held starts wait for this promise. */
  gate: Promise<void> | null = null;
  startError: Error | null = null;
  /** Runs after the session exists, before start returns. */
  beforeReturn: ((session: FakeSession) => void) | null = null;
  /** The reply for each request; undefined leaves it unanswered. */
  answer: (message: Message, session: FakeSession) => unknown = (message) => {
    if (message.method === "initialize") return { capabilities: this.capabilities, serverInfo: { name: "fake", version: "1.0" } };
    if (message.method === "shutdown") return null;
    return undefined;
  };

  async start(root: string, serverId: string, command: string, args: string[], onEvent: (event: NativeEvent) => void): Promise<NativeStart> {
    if (this.gate) await this.gate;
    if (this.startError) throw this.startError;
    const session: FakeSession = { id: this.nextId++, root, serverId, command, args, onEvent, received: [], stopped: false, failSends: false };
    this.sessions.push(session);
    this.beforeReturn?.(session);
    return { id: session.id, clientPid: 4242, program: `/usr/bin/${command}` };
  }

  async send(id: number, bodies: string[]): Promise<void> {
    const session = this.sessions.find((s) => s.id === id);
    if (!session || session.stopped) throw new Error("No such language server session.");
    if (session.failSends) throw new Error("send failed");
    for (const body of bodies) {
      const message = JSON.parse(body) as Message;
      session.received.push(message);
      if (message.method && message.id !== undefined) {
        const result = this.answer(message, session);
        if (result !== undefined) queueMicrotask(() => this.reply(session, message.id!, result));
      }
    }
  }

  async stop(id: number): Promise<void> {
    const session = this.sessions.find((s) => s.id === id);
    if (!session || session.stopped) return;
    session.stopped = true;
    queueMicrotask(() => session.onEvent({ kind: "exited", code: null, error: null, stderr: [] }));
  }

  reply(session: FakeSession, id: number | string, result: unknown) {
    if (!session.stopped) session.onEvent({ kind: "message", body: JSON.stringify({ jsonrpc: "2.0", id, result }) });
  }

  replyError(session: FakeSession, id: number | string, error: { code: number; message: string; data?: unknown }) {
    if (!session.stopped) session.onEvent({ kind: "message", body: JSON.stringify({ jsonrpc: "2.0", id, error }) });
  }

  notify(session: FakeSession, method: string, params: unknown) {
    session.onEvent({ kind: "message", body: JSON.stringify({ jsonrpc: "2.0", method, params }) });
  }

  request(session: FakeSession, id: number | string, method: string, params: unknown) {
    session.onEvent({ kind: "message", body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  }

  crash(session: FakeSession, code: number | null = 1, stderr: string[] = []) {
    session.stopped = true;
    session.onEvent({ kind: "exited", code, error: null, stderr });
  }

  get last(): FakeSession { return this.sessions[this.sessions.length - 1]; }
}

export function methods(session: FakeSession): string[] {
  return session.received.map((message) => message.method ?? `reply:${String(message.id)}`);
}

export function notifications(session: FakeSession, prefix = "textDocument/"): Array<[string, unknown]> {
  return session.received.filter((m) => m.method?.startsWith(prefix) && m.id === undefined).map((m) => [m.method!, m.params]);
}

/** Let queued microtasks and zero-delay timers run. */
export async function settle(rounds = 6) {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}
