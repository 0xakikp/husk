// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectLensSnapshot } from "./projectLens";
import { ProjectLensCard, ProjectLensStrip } from "./ProjectLensSurface";
import { isContextInspectorOpen, closeContextInspector } from "../workspace/contextInspector";

const snapshot: ProjectLensSnapshot = {
  root: "/w/relay", name: "relay", generatedAt: Date.now(), stack: ["TypeScript"],
  scripts: [{ name: "test", command: "vitest" }], topLevel: [], git: { isRepository: true, branch: "main", changedFiles: 2 }, sources: [], context: "",
};
let host: HTMLDivElement; let root: Root;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); closeContextInspector(); });
const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === label)!;

it("discovery names the project, says what is local and where Understand sends, and calls nothing until clicked", async () => {
  const onUnderstand = vi.fn(); const onAsk = vi.fn(); const onRefresh = vi.fn();
  await act(async () => root.render(<ProjectLensCard snapshot={snapshot} loading={false} error={null} providerLabel="OpenAI (GPT)" onUnderstand={onUnderstand} onAsk={onAsk} onRefresh={onRefresh} />));
  expect(host.querySelector("h2")?.textContent).toBe("relay");
  expect(host.textContent).toContain("TypeScript · on main, 2 changed files · 1 script");
  expect(host.textContent).toContain("Understand project sends this summary to OpenAI (GPT).");
  expect(onUnderstand).not.toHaveBeenCalled();
  await act(async () => button("Understand project").click());
  expect(onUnderstand).toHaveBeenCalledTimes(1);
  await act(async () => button("Read again").click());
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it("discovery disables actions while reading and reports errors", async () => {
  await act(async () => root.render(<ProjectLensCard snapshot={null} loading error={null} providerLabel="Local" onUnderstand={vi.fn()} onAsk={vi.fn()} onRefresh={vi.fn()} />));
  expect(button("Understand project").disabled).toBe(true);
  expect(host.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
  await act(async () => root.render(<ProjectLensCard snapshot={null} loading={false} error="denied" providerLabel="Local" onUnderstand={vi.fn()} onAsk={vi.fn()} onRefresh={vi.fn()} />));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("denied");
});

it("the compact line expands in place and opens the Context inspector", async () => {
  await act(async () => root.render(<ProjectLensStrip snapshot={snapshot} loading={false} onRefresh={vi.fn()} />));
  const line = host.querySelector<HTMLButtonElement>(".project-lens-strip-line")!;
  expect(line.textContent).toBe("relay · main · 2 changed");
  expect(line.getAttribute("aria-expanded")).toBe("false");
  await act(async () => line.click());
  expect(line.getAttribute("aria-expanded")).toBe("true");
  await act(async () => button("Open in Context").click());
  expect(isContextInspectorOpen()).toBe(true);
});
