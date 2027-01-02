// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectLensSnapshot } from "./projectLens";
import { ProjectLensCard, ProjectLensStrip } from "./ProjectLensSurface";

const snapshot: ProjectLensSnapshot = {
  root: "/w/relay", name: "relay", generatedAt: Date.now(), stack: ["TypeScript"],
  scripts: [{ name: "test", command: "vitest" }], topLevel: [], git: { isRepository: true, branch: "main", changedFiles: 2 }, sources: [], context: "",
};
let host: HTMLDivElement; let root: Root;
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === label)!;

it("discovery names the project, says what is local and where Understand sends, and calls nothing until clicked", async () => {
  const onUnderstand = vi.fn(); const onAsk = vi.fn(); const onRefresh = vi.fn();
  await act(async () => root.render(<ProjectLensCard snapshot={snapshot} loading={false} error={null} providerLabel="OpenAI (GPT)" onUnderstand={onUnderstand} onAsk={onAsk} onRefresh={onRefresh} />));
  expect(host.querySelector("h2")?.textContent).toBe("relay");
  expect(host.textContent).toContain("TypeScript · on main, 2 changes · 1 script");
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

const strip = (props: Partial<Parameters<typeof ProjectLensStrip>[0]> = {}) =>
  act(async () => root.render(<ProjectLensStrip snapshot={snapshot} name="relay" loading={false} onRefresh={vi.fn()} {...props} />));
const line = () => host.querySelector<HTMLButtonElement>(".project-lens-strip-line")!;
const alert = () => host.querySelector('[role="alert"]');

it("the compact line expands in place to what a reading covers, and reads again only on request", async () => {
  const onRefresh = vi.fn();
  await strip({ onRefresh });
  expect(line().textContent).toBe("relay · main · 2 changes");
  expect(line().getAttribute("aria-expanded")).toBe("false");
  expect(host.textContent).not.toContain("Reading sends nothing to AI.");
  await act(async () => line().click());
  expect(line().getAttribute("aria-expanded")).toBe("true");
  const body = host.querySelector(".project-lens-strip-body")!.textContent!;
  expect(body).toMatch(/Read locally at .+\. Reads top-level names, project manifests, the README and Git status on this device\. Reading sends nothing to AI\./);
  expect([...host.querySelectorAll("button")].map((item) => item.textContent)).toEqual(["relay · main · 2 changes", "Read again"]);
  expect(onRefresh).not.toHaveBeenCalled();
  await act(async () => button("Read again").click());
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

it("never claims an SSH folder was read on this device or that its Git status was", async () => {
  await strip({ remoteHost: "build@relay-1" });
  await act(async () => line().click());
  const body = host.querySelector(".project-lens-privacy")!.textContent!;
  expect(body).toContain("Read over SSH at");
  expect(body).toContain("Reads top-level names, project manifests and the README on build@relay-1 over SSH. Reading sends nothing to AI.");
  expect(body).not.toMatch(/this device|locally|Git/);
  await act(async () => root.render(<ProjectLensCard snapshot={null} loading error={null} remoteHost="build@relay-1" providerLabel="Local" onUnderstand={vi.fn()} onAsk={vi.fn()} onRefresh={vi.fn()} />));
  expect(host.textContent).not.toMatch(/this device|locally|Git/);
  expect(button("Reading…").title).toContain("on build@relay-1 over SSH");
});

it("reports a failed re-read while collapsed, beside the last reading, and announces the next one anew", async () => {
  await strip({ error: "Permission denied" });
  expect(line().getAttribute("aria-expanded")).toBe("false");
  expect(line().textContent).toBe("relay · main · 2 changes");
  expect(alert()!.textContent).toBe("Glyph could not read this folder again: Permission denied");
  await strip({ error: "Permission denied", loading: true });
  expect(alert()).toBeNull();
  await strip({ error: "Permission denied" });
  expect(alert()).not.toBeNull();
  await strip();
  expect(alert()).toBeNull();
});

it("stands for a folder whose first reading failed, and keeps its button through the retry", async () => {
  await strip({ snapshot: null, error: "Permission denied" });
  expect(line().textContent).toBe("relay · not read");
  expect(alert()!.textContent).toBe("Glyph could not read this folder: Permission denied");
  await act(async () => line().click());
  expect(host.textContent).not.toContain("Read locally at");
  const again = button("Read again");
  await strip({ snapshot: null, error: "Permission denied", loading: true });
  expect(line().textContent).toBe("relay · reading…");
  expect(button("Reading…")).toBe(again);
  await strip();
  expect(line().textContent).toBe("relay · main · 2 changes");
  expect(button("Read again")).toBe(again);
});
