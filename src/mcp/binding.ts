import type { McpServerConfig } from "./store";

/**
 * What an integration approval is bound to (PRODUCTION_GUARD gap 8): the
 * server's configuration as Glyph starts it, and the tool's declaration as the
 * model saw it. Glyph computes both itself when it queues an action; a binding
 * that arrives with a request is only an expectation, so a stale or invented
 * one can make Glyph refuse, never run something else.
 */
export type McpBinding = {
  /** SHA-256 of the server's configuration (mcpServerFingerprint). */
  server: string;
  /** SHA-256 of the tool's declaration (mcpToolFingerprint). */
  tool: string;
  /** The program and arguments, for the approval card. */
  commandLine: string;
};

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
  }
  return value ?? null;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The program, its arguments, folder and environment, the keychain references
 *  for its secrets, and its integration and read-only setting. Secret values
 *  are not part of it: a token replaced in the keychain under the same
 *  reference is the same configuration. */
export function mcpServerFingerprint(server: McpServerConfig): Promise<string> {
  return sha256(JSON.stringify(canonical({
    command: server.command,
    args: server.args ?? [],
    cwd: server.cwd ?? null,
    env: server.env ?? {},
    secretEnv: server.secretEnv ?? {},
    integration: server.integration ?? null,
    readOnly: server.readOnly === true,
  })));
}

/** A tool as its server declares it: name, description, input schema and
 *  annotations. */
export function mcpToolFingerprint(tool: { name: string; description?: string; inputSchema?: unknown; annotations?: unknown }): Promise<string> {
  return sha256(JSON.stringify(canonical({
    name: tool.name,
    description: tool.description ?? null,
    inputSchema: tool.inputSchema ?? null,
    annotations: tool.annotations ?? null,
  })));
}

/** The command line shown on an approval card: each word quoted when it holds
 *  anything a shell would read specially. */
export function mcpCommandLine(server: Pick<McpServerConfig, "command" | "args">): string {
  return [server.command, ...(server.args ?? [])]
    .map((word) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`))
    .join(" ");
}
