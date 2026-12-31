import { PROVIDERS } from "../ai/providers";
import { cliDisplayName } from "../ai/cliProvider";
import { cliState, stateLabel, type CliInfo } from "../connections/connectionModel";

/* The first-run walkthrough (Phase 12): seven stages, shown once to a new
   profile and on request afterwards. It persists only where it is and
   whether it finished; every choice inside it is an ordinary preference. */

export const WALKTHROUGH_STAGES = [
  { id: "meet", label: "Meet Glyph" },
  { id: "yours", label: "Make it yours" },
  { id: "terminal", label: "Terminal" },
  { id: "ask", label: "Ask Glyph" },
  { id: "developer", label: "Developer workflows" },
  { id: "operations", label: "Operations" },
  { id: "ready", label: "Ready" },
] as const;
export type WalkthroughStage = typeof WALKTHROUGH_STAGES[number]["id"];
export const LAST_STAGE = WALKTHROUGH_STAGES.length - 1;

/** Where Ready leaves you. "workspace" means a folder was just chosen. */
export type WalkthroughDestination = "home" | "workspace" | "terminal";

/** Settings → General and other surfaces ask the app to show the walkthrough. */
export const SHOW_WALKTHROUGH_EVENT = "glyph:show-walkthrough";
export function requestWalkthrough(): void {
  window.dispatchEvent(new Event(SHOW_WALKTHROUGH_EVENT));
}

/** A stage index from saved preferences, or the first stage. */
export function stageIndex(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) ? Math.min(LAST_STAGE, Math.max(0, value)) : 0;
}

/* ── Ask Glyph providers, read-only ─────────────────────────────────────── */

export type ProviderRow = {
  id: string;
  name: string;
  /** What it can do through Glyph. */
  capability: string;
  /** What Glyph knows about signing in, without asking anyone. */
  auth: string;
  cost: string;
};

export const CHECKED_AGENTS = ["claude", "codex"] as const;
export type CheckedAgent = typeof CHECKED_AGENTS[number];

/** The same facts and words as Settings → Connections, from what is already
 *  in memory. Installed agents are looked for only when `checked` holds a
 *  result, which comes from an explicit "Check this Mac". */
export function providerRows(checked: Partial<Record<CheckedAgent, CliInfo>>, hasKey: (providerId: string) => boolean): ProviderRow[] {
  const agents = CHECKED_AGENTS.map((cli): ProviderRow => {
    const info = checked[cli];
    return {
      id: cli,
      name: cliDisplayName(cli),
      capability: "Your installed agent does the work; changes come back as proposals you review.",
      auth: info ? stateLabel(cliState(info), info).label : "Not checked",
      cost: `Uses your ${cliDisplayName(cli)} subscription, not API billing.`,
    };
  });
  const keyed = PROVIDERS.filter((provider) => provider.kind !== "cli" && !provider.keyless);
  const saved = keyed.filter((provider) => hasKey(provider.id)).map((provider) => provider.label);
  const named = keyed.slice(0, 3).map((provider) => provider.label.replace(/\s*\(.*\)$/, ""));
  return [
    ...agents,
    {
      id: "api",
      name: "API providers",
      capability: `${named.join(", ")} and ${Math.max(0, keyed.length - named.length)} more, with Glyph's own reviewed tools.`,
      auth: saved.length ? `Key saved · ${saved.join(", ")}` : "No key saved",
      cost: "Billed to your API key.",
    },
    {
      id: "local",
      name: "Local runtimes",
      capability: "A model server already running on this Mac: Ollama, LM Studio or another OpenAI-compatible server.",
      auth: "No key needed",
      cost: "No API billing through Glyph.",
    },
  ];
}
