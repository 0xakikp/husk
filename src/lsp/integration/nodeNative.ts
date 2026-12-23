// Test support only: a NativeBridge that runs real language servers as Node
// child processes, with the same framing, ordering and process-group rules
// as the native side (src-tauri/src/lsp.rs). Used by the opt-in integration
// run; never imported by the app.
//
// Every server gets a scratch HOME and caches, so a verification run leaves
// nothing in the person's own profile.

import { spawn, type ChildProcess } from "node:child_process";
import type { NativeBridge, NativeEvent, NativeStart } from "../client";

const MAX_FRAME = 64 * 1024 * 1024;
const STDERR_LINES = 50;

export interface ServerBinary { command: string; args?: string[]; env?: Record<string, string> }

interface Session { child: ChildProcess; stderr: string[]; ended: boolean }

export function nodeNativeBridge(options: {
  binaries: Record<string, ServerBinary>;
  env: Record<string, string>;
  log?: (line: string) => void;
  /** Sees every message body from a server, before the client does. */
  trace?: (body: string) => void;
}): NativeBridge & { sessions: Map<number, Session>; stopAll(): Promise<void> } {
  const sessions = new Map<number, Session>();
  let nextId = 1;

  function frames(onBody: (body: string) => void) {
    let buffer = Buffer.alloc(0);
    return (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const end = buffer.indexOf("\r\n\r\n");
        if (end < 0) return;
        const header = buffer.subarray(0, end).toString("ascii");
        const length = Number(/Content-Length:\s*(\d+)/i.exec(header)?.[1]);
        if (!Number.isSafeInteger(length) || length > MAX_FRAME) throw new Error(`bad frame header: ${header.slice(0, 80)}`);
        if (buffer.length < end + 4 + length) return;
        onBody(buffer.subarray(end + 4, end + 4 + length).toString("utf8"));
        buffer = buffer.subarray(end + 4 + length);
      }
    };
  }

  function kill(session: Session, signal: NodeJS.Signals) {
    const pid = session.child.pid;
    if (!pid || session.ended) return;
    try { process.kill(-pid, signal); } catch { try { session.child.kill(signal); } catch { /* gone */ } }
  }

  const bridge = {
    sessions,
    async start(root: string, serverId: string, command: string, args: string[], onEvent: (event: NativeEvent) => void): Promise<NativeStart> {
      const binary = options.binaries[serverId];
      const program = binary?.command ?? command;
      const child = spawn(program, binary?.args ?? args, {
        cwd: root,
        env: { ...options.env, ...binary?.env },
        stdio: ["pipe", "pipe", "pipe"],
        detached: true, // its own process group, like the native side
      });
      const id = nextId++;
      const session: Session = { child, stderr: [], ended: false };
      sessions.set(id, session);
      const parse = frames((body) => { options.trace?.(body); onEvent({ kind: "message", body }); });
      child.stdout!.on("data", (chunk: Buffer) => {
        try { parse(chunk); } catch (error) { options.log?.(`${serverId}: ${String(error)}`); kill(session, "SIGKILL"); }
      });
      let partial = "";
      child.stderr!.on("data", (chunk: Buffer) => {
        const lines = (partial + chunk.toString("utf8")).split("\n");
        partial = lines.pop() ?? "";
        for (const line of lines) {
          session.stderr.push(line.slice(0, 500));
          if (session.stderr.length > STDERR_LINES) session.stderr.shift();
        }
      });
      child.on("exit", (code) => {
        session.ended = true;
        sessions.delete(id);
        onEvent({ kind: "exited", code, error: null, stderr: [...session.stderr] });
      });
      await new Promise<void>((resolve, reject) => {
        child.once("spawn", () => resolve());
        child.once("error", (error) => { session.ended = true; sessions.delete(id); reject(error); });
      });
      return { id, clientPid: process.pid, program };
    },
    async send(id: number, bodies: string[]) {
      const session = sessions.get(id);
      if (!session || session.ended) throw new Error("No such language server session.");
      for (const body of bodies) {
        const bytes = Buffer.from(body, "utf8");
        session.child.stdin!.write(`Content-Length: ${bytes.length}\r\n\r\n`);
        session.child.stdin!.write(bytes);
      }
    },
    async stop(id: number) {
      const session = sessions.get(id);
      if (!session || session.ended) return;
      // Same grace as the native side: polite first, then the whole group.
      try { session.child.stdin!.end(); } catch { /* closed */ }
      const exited = new Promise<void>((resolve) => session.child.once("exit", () => resolve()));
      kill(session, "SIGTERM");
      const timer = setTimeout(() => kill(session, "SIGKILL"), 2_000);
      await exited;
      clearTimeout(timer);
    },
    async stopAll() {
      await Promise.all([...sessions.keys()].map((id) => bridge.stop(id)));
    },
  };
  return bridge;
}
