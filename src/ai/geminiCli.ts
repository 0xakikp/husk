import { invoke } from "@tauri-apps/api/core";
import { runCliProcess } from "./cliProcess";

/**
 * Gemini CLI as a signed-in Husk planning backend.
 *
 * Gemini's headless mode emits JSONL. Rust adds a Husk-owned deny-all policy
 * to each launch, so the CLI cannot use its filesystem, shell, extension, or
 * MCP tools even if a user's normal Gemini configuration enables them.
 */

let availability: Promise<boolean> | null = null;

export function geminiCliAvailable(refresh = false): Promise<boolean> {
  if (refresh) availability = null;
  availability ??= invoke<boolean>("gemini_cli_available").catch(() => false);
  return availability;
}

type GeminiEvent = {
  type?: string;
  role?: string;
  content?: string;
  delta?: boolean;
  response?: string;
  error?: { message?: string } | string;
  message?: string;
};

export type GeminiCliRun = {
  done: Promise<void>;
  stop: () => void;
};

export type GeminiCliOptions = {
  prompt: string;
  /** Gemini CLI's documented aliases: auto | pro | flash | flash-lite. */
  model?: string;
  cwd?: string | null;
  onDelta: (text: string) => void;
  onStatus?: (text: string) => void;
};

let counter = 0;

export function runGeminiCli(opts: GeminiCliOptions): GeminiCliRun {
  const id = `husk-gemini-${Date.now().toString(36)}-${(counter += 1)}`;
  const args = [
    "--prompt",
    [
      "You are the signed-in Gemini planner inside Glyph.",
      "Glyph has disabled all Gemini CLI tools for this conversation.",
      "Do not claim to have edited files, run commands, or used external tools.",
      "When the system prompt permits it, return an exact husk-action proposal; Glyph validates and executes it. Never claim completion before Glyph returns a result.",
      "",
      opts.prompt,
    ].join("\n"),
    "--output-format",
    "stream-json",
  ];
  // `auto` deliberately delegates model routing to the signed-in CLI.
  if (opts.model && opts.model !== "auto") args.push("--model", opts.model);

  let eventError = "";
  let sawText = false;
  return runCliProcess({
    id,
    prefix: "gemini-cli",
    command: "gemini_cli",
    args,
    cwd: opts.cwd,
    error: () => eventError,
    onLine: (payload) => {
      let line: GeminiEvent;
      try {
        line = JSON.parse(payload) as GeminiEvent;
      } catch {
        return;
      }

      // Gemini's stream-json contract emits assistant text as message
      // events. Keep the result response only as a fallback because it
      // can contain the complete answer a second time.
      if (line.type === "message" && line.role === "assistant" && line.content) {
        sawText = true;
        opts.onDelta(line.content);
      } else if (line.type === "result" && !sawText && line.response) {
        sawText = true;
        opts.onDelta(line.response);
      } else if (line.type === "error") {
        eventError = typeof line.error === "string"
          ? line.error
          : line.error?.message || line.message || "Gemini reported an error.";
      }
    },
  });
}
