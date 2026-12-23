// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ContextInspector } from "./ContextInspector";
import type { AiContextItem } from "./contextItems";

vi.mock("../mcp/store", () => ({ loadMcpServers: () => [] }));

const item = (patch: Partial<AiContextItem>): AiContextItem => ({
  id: "x", kind: "file", icon: "📎", label: "notes.md", source: "notes.md", preview: "synthetic", bytes: 9, removable: true, sensitive: false, sensitiveReasons: [], ...patch,
} as AiContextItem);

let root: Root; let host: HTMLDivElement;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("says who receives the message, separates fixed context and lists what was withheld", async () => {
  const onRemove = vi.fn();
  await act(async () => root.render(<ContextInspector
    items={[
      item({ id: "terminal", kind: "terminal", label: "terminal output · 2 KB", sensitive: true, sensitiveReasons: ["API key"] }),
      item({ id: "file", label: "router.ts" }),
      item({ id: "instructions", kind: "instructions", label: "Instructions", removable: false }),
    ]}
    budgetKb={32}
    tools={{ modelLabel: "gpt-4.1", providerLabel: "OpenAI (GPT)", providerKind: "openai", fileToolsEnabled: false, mcpToolsEnabled: false, scopeLabel: "Pane · relay", billing: "api" }}
    withheld={["Terminal output from another pane — this conversation belongs to its own pane"]}
    onRemove={onRemove} onClearAll={vi.fn()} onClose={vi.fn()}
  />));
  const text = host.textContent!;
  expect(text).toContain("Goes to OpenAI (GPT) · gpt-4.1, using your API key.");
  expect(text).toContain("belongs to Pane · relay");
  expect(text).toContain("Attached by you");
  expect(text).toContain("Always included");
  expect(text).toContain("Not attached:");
  expect(text).toContain("1 attachment may contain secrets.");
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Remove flagged")!.click());
  expect(onRemove).toHaveBeenCalledTimes(1);
  expect(onRemove).toHaveBeenCalledWith("terminal");
});
