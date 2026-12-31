import type { Provider } from "./providers";

/* What each engine can do in Glyph (10C, roadmap §6). This is how Glyph runs
   it (client.ts and the CLI runners), not what the engine can do elsewhere:
   - A signed-in CLI gets no Glyph tools. It can only reply with a proposal,
     which Glyph checks and runs itself. Its own tools are turned off with its
     flags, which Glyph cannot enforce, so it never starts where the work is
     Production protected (PHASE10C §19).
   - An API or local model gets the Glyph tools that are on. Commands and
     changes go through the Production Guard and its approvals either way.
   - Glyph keeps every conversation and sends it in full each turn, so another
     engine can take a conversation over; a CLI's own sessions are not used. */

export type EngineKind = "cli" | "api" | "local";
export type EngineCapability = { name: string; value: string };

export function engineKind(provider: Pick<Provider, "id" | "kind">): EngineKind {
  return provider.kind === "cli" ? "cli" : provider.id === "local" ? "local" : "api";
}

const TASKS = "supervised steps, as Settings → Permissions allows in each environment";

export function engineCapabilities(provider: Pick<Provider, "id" | "kind">): EngineCapability[] {
  if (engineKind(provider) === "cli") return [
    { name: "engine", value: "native CLI agent, signed in with your plan" },
    { name: "its_own_tools", value: "turned off with the CLI's flags, which Glyph cannot enforce" },
    { name: "actions", value: "proposals only: Glyph checks each, and commands and changes go through the Production Guard" },
    { name: "tasks", value: TASKS },
    { name: "streaming", value: "as the CLI reports its reply" },
    { name: "images", value: "not sent" },
    { name: "conversation", value: "Glyph's own, sent in full each turn; the CLI's sessions are not used" },
    { name: "production_protected", value: "does not start there" },
    { name: "stop", value: "ends the CLI's process" },
  ];
  return [
    { name: "engine", value: engineKind(provider) === "local" ? "a model server you name, OpenAI-compatible" : "API model, with your key" },
    { name: "actions", value: "the Glyph tools that are on; commands and changes go through the Production Guard" },
    { name: "tasks", value: TASKS },
    { name: "streaming", value: "yes" },
    { name: "images", value: "sent to the model; some models refuse them" },
    { name: "conversation", value: "Glyph's own, sent in full each turn" },
    { name: "production_protected", value: "analysis and reviewed suggestions only" },
    { name: "stop", value: "cancels the request" },
  ];
}
