// @vitest-environment happy-dom
import { act, useEffect, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const lifecycle = vi.hoisted(() => ({ terminalMount: vi.fn(), terminalUnmount: vi.fn(), workspaceMount: vi.fn(), workspaceUnmount: vi.fn() }));
vi.mock("../terminal/TerminalBottomBar", () => ({ TerminalBottomBar: ({ leafId, onSendToTerminal, onOpenSourceControl }: {
  leafId: number | null; onSendToTerminal: (text: string) => void; onOpenSourceControl: () => void;
}) => {
  useEffect(() => { lifecycle.terminalMount(); return () => lifecycle.terminalUnmount(); }, []);
  return <div data-terminal-status data-leaf={leafId ?? "none"}>
    <button onClick={() => onSendToTerminal("git status")}>Send command</button>
    <button onClick={onOpenSourceControl}>Source control</button>
  </div>;
} }));
vi.mock("../statusbar/StatusBar", () => ({ StatusBar: ({ onExplainError }: { onExplainError?: () => void }) => {
  useEffect(() => { lifecycle.workspaceMount(); return () => lifecycle.workspaceUnmount(); }, []);
  return <div data-workspace-status>{onExplainError && <button onClick={onExplainError}>Explain error</button>}</div>;
} }));

import { WorkspaceFooter } from "./WorkspaceFooter";
type Props = ComponentProps<typeof WorkspaceFooter>;
let root: Root, host: HTMLDivElement;
const props = (overrides: Partial<Props> = {}): Props => ({ activeKind: "term", activeLeafId: 1, onSendToTerminal: vi.fn(), onOpenSourceControl: vi.fn(), ...overrides });
const render = async (value: Props) => act(async () => root.render(<WorkspaceFooter {...value} />));

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("keeps the active terminal status and its actions in one app footer", async () => {
  const value = props();
  await render(value);
  expect(host.querySelectorAll("footer")).toHaveLength(1);
  expect(host.querySelector("footer")?.getAttribute("aria-label")).toBe("Workspace status");
  expect(host.querySelector("[data-terminal-status]")?.getAttribute("data-leaf")).toBe("1");
  expect(host.querySelector("[data-workspace-status]")).toBeNull();
  await act(async () => { host.querySelectorAll("button")[0].click(); host.querySelectorAll("button")[1].click(); });
  expect(value.onSendToTerminal).toHaveBeenCalledWith("git status");
  expect(value.onOpenSourceControl).toHaveBeenCalledOnce();

  await render({ ...value, activeLeafId: 9 });
  expect(host.querySelector("[data-terminal-status]")?.getAttribute("data-leaf")).toBe("9");
  expect(lifecycle.terminalMount).toHaveBeenCalledOnce();
  expect(lifecycle.terminalUnmount).not.toHaveBeenCalled();
});

it("unmounts terminal subscriptions on nonterminal views instead of retaining a hidden duplicate", async () => {
  const value = props({ onExplainError: vi.fn() });
  await render(value);
  await render({ ...value, activeKind: "file" });
  expect(host.querySelector("[data-terminal-status]")).toBeNull();
  expect(host.querySelectorAll("[data-workspace-status]")).toHaveLength(1);
  expect(lifecycle.terminalUnmount).toHaveBeenCalledOnce();
  expect(lifecycle.workspaceMount).toHaveBeenCalledOnce();
  await act(async () => host.querySelector("button")!.click());
  expect(value.onExplainError).toHaveBeenCalledOnce();

  await render({ ...value, activeKind: "settings" });
  expect(lifecycle.workspaceMount).toHaveBeenCalledOnce();
  await render(value);
  expect(lifecycle.workspaceUnmount).toHaveBeenCalledOnce();
  expect(host.querySelector("[data-workspace-status]")).toBeNull();
  expect(host.querySelectorAll("[data-terminal-status]")).toHaveLength(1);
});

it("passes an empty terminal selection through without inventing a session", async () => {
  await render(props({ activeLeafId: null }));
  expect(host.querySelector("[data-terminal-status]")?.getAttribute("data-leaf")).toBe("none");
});
