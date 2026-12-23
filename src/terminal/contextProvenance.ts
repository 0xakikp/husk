/**
 * Context provenance for the Context Bar. Each state is a different claim and
 * the UI must never present one as another:
 *
 * - activity:          the tool was run here; no target is known.
 * - command-selected:  a literal selector written in one command (a flag or an
 *                      inline env assignment). It applied to that command only,
 *                      whether or not it succeeded, never to the next one.
 * - local-config:      read from this terminal's local configuration at the
 *                      prompt (kubeconfig, Docker config/context). Configured
 *                      does not mean reachable or authenticated.
 * - verified:          an identity confirmed by an explicit, user-requested
 *                      check. Only Settings → Connections produces this.
 * - connected:         an authenticated service connection managed in
 *                      Settings → Connections.
 * - unknown:           nothing reliable is known, or the evidence conflicts.
 *
 * The status bar itself only ever derives activity, command-selected,
 * local-config and unknown. It never runs a CLI, reads credentials or
 * contacts a service to produce any state.
 */
export type ContextProvenance = "activity" | "command-selected" | "local-config" | "verified" | "connected" | "unknown";

export const PROVENANCE_LABEL: Readonly<Record<ContextProvenance, string>> = {
  activity: "Activity",
  "command-selected": "Command-selected",
  "local-config": "Local config",
  verified: "Verified",
  connected: "Connected",
  unknown: "Unknown",
};

export const PROVENANCE_DESCRIPTION: Readonly<Record<ContextProvenance, string>> = {
  activity: "Used in this terminal. No target is known.",
  "command-selected": "Written in a command's flags or environment. It applied to that command only, not to the next one, and does not mean the command succeeded.",
  "local-config": "Read from this terminal's local configuration at the prompt. Configured does not mean reachable or signed in; a command flag can override it.",
  verified: "Confirmed by a check you requested in Settings → Connections.",
  connected: "A signed-in connection managed in Settings → Connections.",
  unknown: "Nothing reliable is known, or the evidence conflicts.",
};

/** Status-bar derivable states only; Verified/Connected come from Connections. */
export const STATUS_BAR_PROVENANCES: readonly ContextProvenance[] = ["local-config", "command-selected", "activity", "unknown"];
