import { describe, expect, it } from "vitest";
import { conversationScope, mayAttachFocusedPane, normalizeScope, scopeLabel, scopeRank } from "./conversationScope";
import { modelFromHistory, resolveConversationModel, switchNeedsReview } from "./conversationModel";
import { getProvider } from "./providers";

describe("conversation scope migration", () => {
  it("derives scopes from existing fields without changing ids", () => {
    expect(conversationScope({ id: "tab-3", source: "terminal" })).toEqual({ kind: "tab", tabId: 3 });
    expect(conversationScope({ id: "ai-1", source: "terminal", workspacePath: "/w/relay" })).toEqual({ kind: "workspace", workspacePath: "/w/relay" });
    expect(conversationScope({ id: "ai-2", source: "ai-tab", workspacePath: "/w/relay" })).toEqual({ kind: "workspace", workspacePath: "/w/relay" });
    expect(conversationScope({ id: "global", source: "ai-tab" })).toEqual({ kind: "standalone" });
  });

  it("is idempotent and keeps a stored scope", () => {
    const pane = { kind: "pane", paneKey: "k1", label: "Terminal 2", tabId: 1 } as const;
    expect(conversationScope({ id: "tab-1", scope: pane })).toEqual(pane);
    const once = conversationScope({ id: "tab-4" });
    expect(conversationScope({ id: "tab-4", scope: once })).toEqual(once);
    expect(normalizeScope({ kind: "pane" })).toBeUndefined();
    expect(normalizeScope({ kind: "galaxy" })).toBeUndefined();
  });

  it("never attaches another pane's output to a pane conversation", () => {
    const scope = { kind: "pane", paneKey: "k1", label: "Terminal 2" } as const;
    expect(mayAttachFocusedPane(scope, { paneKey: "k1" })).toBe(true);
    expect(mayAttachFocusedPane(scope, { paneKey: "k2" })).toBe(false);
    expect(mayAttachFocusedPane(scope, {})).toBe(false);
    expect(mayAttachFocusedPane({ kind: "tab", tabId: 1 }, { paneKey: "k2" })).toBe(true);
  });

  it("labels and orders scopes relative to what is focused", () => {
    expect(scopeLabel({ kind: "workspace", workspacePath: "/w/relay/" })).toEqual({ kind: "Workspace", name: "relay" });
    expect(scopeLabel({ kind: "tab", tabId: 2 }, () => "api")).toEqual({ kind: "Tab", name: "api" });
    const surface = { tabId: 1, paneKey: "k1", workspacePath: "/w/relay" };
    expect(scopeRank({ kind: "pane", paneKey: "k1", label: "" }, surface)).toBe(0);
    expect(scopeRank({ kind: "tab", tabId: 1 }, surface)).toBe(1);
    expect(scopeRank({ kind: "workspace", workspacePath: "/w/relay" }, surface)).toBe(2);
    expect(scopeRank({ kind: "standalone" }, surface)).toBe(3);
    expect(scopeRank({ kind: "tab", tabId: 9 }, surface)).toBe(4);
  });
});

describe("per-conversation model", () => {
  const config = { providerId: "anthropic", model: "claude-sonnet-4-5", baseURL: "" };

  it("recovers the provider an existing conversation used from its reply trace", () => {
    const openai = getProvider("openai");
    expect(modelFromHistory([
      { role: "user" },
      { role: "assistant", trace: { providerLabel: openai.label, modelLabel: "gpt-4.1" } },
    ])).toEqual({ providerId: "openai", model: "gpt-4.1", source: "inherited" });
    expect(modelFromHistory([{ role: "assistant", trace: { providerLabel: "Unknown Co", modelLabel: "x" } }])).toBeUndefined();
    expect(modelFromHistory([])).toBeUndefined();
  });

  it("follows the default until pinned, then keeps its provider", () => {
    expect(resolveConversationModel({}, config)).toMatchObject({ source: "default", model: "claude-sonnet-4-5" });
    expect(resolveConversationModel({}, config, "agent-model").model).toBe("agent-model");
    const pinned = resolveConversationModel({ model: { providerId: "openai", model: "gpt-4.1", source: "inherited" } }, config, "agent-model");
    expect(pinned.provider.id).toBe("openai");
    expect(pinned.model).toBe("gpt-4.1");
  });

  it("reports a provider missing from this build instead of substituting one", () => {
    const missing = resolveConversationModel({ model: { providerId: "retired", model: "m", source: "chosen" } }, config);
    expect(missing.missingProvider).toBe("retired");
  });

  it("asks for review only when history would go to a different provider", () => {
    const anthropic = getProvider("anthropic");
    expect(switchNeedsReview({ messages: [] }, anthropic, "openai")).toBe(false);
    expect(switchNeedsReview({ messages: [{}] }, anthropic, "anthropic")).toBe(false);
    expect(switchNeedsReview({ messages: [{}] }, anthropic, "openai")).toBe(true);
  });
});

it("shows a pane's folder once, including labels saved with the old prefix", () => {
  expect(scopeLabel({ kind: "pane", paneKey: "k", label: "relay" })).toEqual({ kind: "Pane", name: "relay" });
  expect(scopeLabel({ kind: "pane", paneKey: "k", label: "Pane · relay" })).toEqual({ kind: "Pane", name: "relay" });
});
