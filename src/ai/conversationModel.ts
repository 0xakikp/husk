import { PROVIDERS, getProvider, type Provider } from "./providers";
import { providerBaseURL, type StoredConfig } from "./store";

/**
 * Per-conversation provider and model (Phase 08B).
 *
 * The global AI configuration stays the single source of truth for keys,
 * endpoints and the default. A conversation only records *which* provider and
 * model it talks to:
 *
 * - A new conversation inherits the default until its first message. The
 *   choice is then pinned ("inherited"), so changing the global default later
 *   never silently moves a conversation that is already under way to another
 *   provider, and never touches a running request.
 * - Choosing in the conversation's picker sets it explicitly ("chosen").
 *
 * Designed so later multi-agent conversations can add participants beside this
 * primary selection without migrating it.
 */
export type ConversationModel = {
  providerId: string;
  model: string;
  source: "inherited" | "chosen";
};

export type ResolvedConversationModel = {
  provider: Provider;
  model: string;
  baseURL: string;
  /** "default": not pinned yet, follows Settings. */
  source: "default" | "inherited" | "chosen";
  /** The pinned provider no longer exists in this build. */
  missingProvider?: string;
};

export function normalizeConversationModel(value: unknown): ConversationModel | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Partial<ConversationModel>;
  if (typeof raw.providerId !== "string" || !raw.providerId || typeof raw.model !== "string" || !raw.model) return undefined;
  return { providerId: raw.providerId, model: raw.model, source: raw.source === "chosen" ? "chosen" : "inherited" };
}

/** Recover the provider an existing conversation actually used, from the
 *  trace stored with its latest reply (Phase 08B migration). Labels are the
 *  only identity older traces carry; an unknown label recovers nothing. */
export function modelFromHistory(messages: readonly { role: string; trace?: { providerLabel: string; modelLabel: string } }[]): ConversationModel | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const trace = messages[index].role === "assistant" ? messages[index].trace : undefined;
    if (!trace?.providerLabel || !trace.modelLabel) continue;
    const provider = PROVIDERS.find((candidate) => candidate.label === trace.providerLabel);
    return provider ? { providerId: provider.id, model: trace.modelLabel, source: "inherited" } : undefined;
  }
  return undefined;
}

export function resolveConversationModel(
  conversation: { model?: ConversationModel } | undefined,
  config: StoredConfig,
  agentModel?: string,
): ResolvedConversationModel {
  const pinned = conversation?.model;
  if (pinned) {
    const known = PROVIDERS.find((candidate) => candidate.id === pinned.providerId);
    if (known) {
      return { provider: known, model: pinned.model, baseURL: providerBaseURL(config, known.id), source: pinned.source };
    }
    // Never substitute another provider silently: report it, and let the
    // request fail with an explanation until the user chooses.
    const fallback = getProvider(config.providerId);
    return { provider: fallback, model: config.model || fallback.defaultModel, baseURL: config.baseURL, source: "default", missingProvider: pinned.providerId };
  }
  const provider = getProvider(config.providerId);
  return { provider, model: agentModel || config.model || provider.defaultModel, baseURL: config.baseURL, source: "default" };
}

/** Sharing an existing conversation with a different provider sends its
 *  history there; the picker asks first. */
export function switchNeedsReview(
  conversation: { messages: readonly unknown[]; model?: ConversationModel } | undefined,
  current: Provider,
  nextProviderId: string,
): boolean {
  if (!conversation || conversation.messages.length === 0) return false;
  return current.id !== nextProviderId;
}
