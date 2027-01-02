// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  motion: true,
  keys: {} as Record<string, string>,
  cliInfo: vi.fn(),
  invoke: vi.fn(() => Promise.reject(new Error("no native calls in the walkthrough"))),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: fx.invoke }));
vi.mock("../settings/nativeConfig", () => ({ persistNativeConfigSection: vi.fn(), subscribeNativeConfigDocument: vi.fn(() => () => {}) }));
vi.mock("../settings/studio/StudioTerminal", () => ({ StudioTerminal: () => <div data-testid="studio-preview" /> }));
vi.mock("../settings/studio/AppearanceStudio", () => ({ ACCENT_PRESETS: ["#95c4a5", "#8cb9c7"] }));
vi.mock("../styles/fonts", () => ({ FONT_FAMILIES: { iosevka: { name: "Iosevka" }, jetbrains: { name: "JetBrains Mono" } }, isFamilyInstalled: () => true }));
vi.mock("../styles/motion", () => ({ motionEnabled: () => fx.motion }));
vi.mock("../shell/AppHeader", () => ({ WindowControls: () => null }));
vi.mock("../ai/store", () => ({ getKey: (id: string) => fx.keys[id] ?? "" }));
vi.mock("../connections/connectionModel", async (original) => ({ ...(await original<typeof import("../connections/connectionModel")>()), cliInfo: fx.cliInfo }));

import { getPrefs, hydratePrefsFromNative, setPrefs } from "../settings/preferences";
import { Onboarding } from "./Onboarding";

const originalPrefs = getPrefs();
let root: Root, host: HTMLDivElement, background: HTMLButtonElement;
const props = {
  onOpenFolder: vi.fn<() => Promise<boolean>>(),
  onFinish: vi.fn(),
  onSkip: vi.fn(),
  onOpenSettings: vi.fn(),
};
let fetchSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  hydratePrefsFromNative({}, originalPrefs.aiAgents);
  fx.motion = true;
  fx.keys = {};
  fx.cliInfo.mockReset();
  fx.invoke.mockClear();
  for (const fn of Object.values(props)) fn.mockReset();
  fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network in the walkthrough"));
  background = document.createElement("button");
  background.textContent = "Background terminal";
  host = document.createElement("div");
  document.body.append(background, host);
  background.focus();
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove(); background.remove();
  hydratePrefsFromNative(originalPrefs, originalPrefs.aiAgents);
});

async function render() {
  await act(async () => root.render(<Onboarding workspacePath="/work/relay" {...props} />));
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const heading = () => dialog().querySelector("h1")!;
const button = (label: string) => Array.from(dialog().querySelectorAll("button")).find((el) => el.textContent?.trim() === label || el.getAttribute("aria-label")?.startsWith(label))!;
const radio = (label: string) => Array.from(dialog().querySelectorAll<HTMLLabelElement>("label")).find((el) => el.textContent?.trim() === label)!.querySelector("input")!;
async function click(target: HTMLElement) { await act(async () => target.click()); }
async function key(target: Element, name: string) {
  await act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })); });
}
function noOutsideCalls() {
  expect(fx.cliInfo).not.toHaveBeenCalled();
  expect(fx.invoke).not.toHaveBeenCalled();
  expect(fetchSpy).not.toHaveBeenCalled();
}

it("opens as a labelled full-window dialog, focuses Begin, and does nothing by itself", async () => {
  await render();
  expect(dialog().getAttribute("aria-modal")).toBe("true");
  expect(document.getElementById(dialog().getAttribute("aria-labelledby")!)?.textContent).toBe("Glyph walkthrough");
  expect(document.getElementById(dialog().getAttribute("aria-describedby")!)?.textContent).toContain("Step 1 of 7: Meet Glyph");
  expect(heading().textContent).toBe("Meet Glyph.");
  expect(dialog().querySelectorAll(".ob-mark path")).toHaveLength(3);
  expect(document.activeElement).toBe(button("Begin"));
  for (const fn of Object.values(props)) expect(fn).not.toHaveBeenCalled();
  expect(getPrefs()).toMatchObject({ onboardingCompleted: false, onboardingStep: 0 });
  noOutsideCalls();
});

it("moves with Next, Back and the arrow keys, saves progress, and announces each stage", async () => {
  await render();
  await click(button("Begin"));
  expect(heading().textContent).toBe("Make it yours.");
  expect(document.activeElement).toBe(heading());
  expect(getPrefs().onboardingStep).toBe(1);
  await key(heading(), "ArrowRight");
  expect(heading().textContent).toBe("A terminal that keeps up.");
  expect(getPrefs().onboardingStep).toBe(2);
  await key(heading(), "ArrowLeft");
  expect(heading().textContent).toBe("Make it yours.");
  // A field keeps its own arrow keys.
  const name = dialog().querySelector<HTMLInputElement>('input[autocomplete="given-name"]')!;
  await key(name, "ArrowRight");
  expect(heading().textContent).toBe("Make it yours.");
  expect(dialog().querySelector('[aria-current="step"]')?.getAttribute("aria-label")).toBe("Make it yours, step 2 of 7");
  await click(button("Back"));
  expect(heading().textContent).toBe("Meet Glyph.");
  expect(getPrefs().onboardingStep).toBe(0);
  noOutsideCalls();
});

it("resumes an unfinished walkthrough where it stopped, and a revisit starts over without touching progress", async () => {
  setPrefs({ onboardingStep: 3 });
  await render();
  expect(heading().textContent).toBe("Ask Glyph, when you want it.");
  await act(async () => root.unmount());
  setPrefs({ onboardingCompleted: true, onboardingStep: 0 });
  root = createRoot(host);
  await render();
  expect(heading().textContent).toBe("Meet Glyph.");
  await click(button("Begin"));
  expect(getPrefs()).toMatchObject({ onboardingCompleted: true, onboardingStep: 0 });
});

it("skips with Skip or Escape, finishes where chosen, and gives focus back", async () => {
  await render();
  await click(button("Skip"));
  expect(props.onSkip).toHaveBeenCalledOnce();
  await key(document.activeElement ?? document.body, "Escape");
  expect(props.onSkip).toHaveBeenCalledTimes(2);
  await click(button("Ready"));
  expect(heading().textContent).toBe("You're ready.");
  await click(button("Finish"));
  expect(props.onFinish).toHaveBeenLastCalledWith("home");
  await click(radio("The terminal"));
  await click(button("Finish"));
  expect(props.onFinish).toHaveBeenLastCalledWith("terminal");
  expect(props.onOpenFolder).not.toHaveBeenCalled();
  await act(async () => root.render(null));
  // Radix hands focus back on the next tick after the dialog unmounts.
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
  expect(document.activeElement).toBe(background);
});

it("opens the folder picker only from Finish, stays on cancel, guards repeats and keeps errors generic", async () => {
  let resolve!: (chosen: boolean) => void;
  props.onOpenFolder.mockImplementationOnce(() => new Promise<boolean>((done) => { resolve = done; }));
  setPrefs({ onboardingStep: 6 });
  await render();
  await click(radio("A folder…"));
  expect(props.onOpenFolder).not.toHaveBeenCalled();
  await click(button("Finish"));
  expect(button("Opening picker…").disabled).toBe(true);
  await click(button("Opening picker…"));
  expect(props.onOpenFolder).toHaveBeenCalledOnce();
  await act(async () => resolve(false));
  expect(props.onFinish).not.toHaveBeenCalled();
  expect(heading().textContent).toBe("You're ready.");

  props.onOpenFolder.mockResolvedValueOnce(true);
  await click(button("Finish"));
  expect(props.onFinish).toHaveBeenCalledWith("workspace");

  props.onOpenFolder.mockRejectedValueOnce(new Error("/Users/private: native failure"));
  await click(button("Finish"));
  expect(dialog().querySelector('[role="alert"]')?.textContent).toBe("Could not open the folder picker. Please try again.");
  expect(dialog().textContent).not.toContain("native failure");
});

it("closes before a failed picker answers without touching the next screen", async () => {
  let fail!: (error: Error) => void;
  props.onOpenFolder.mockImplementationOnce(() => new Promise<boolean>((_, reject) => { fail = reject; }));
  setPrefs({ onboardingStep: 6 });
  await render();
  await click(radio("A folder…"));
  await click(button("Finish"));
  await act(async () => root.unmount());
  await act(async () => fail(new Error("/Users/private: native failure")));
  expect(props.onFinish).not.toHaveBeenCalled();
  expect(props.onSkip).not.toHaveBeenCalled();
  expect(document.body.textContent).not.toContain("native failure");
  root = createRoot(host);
});

it("tolerates a malformed legacy display name", async () => {
  hydratePrefsFromNative({ userName: 42, onboardingCompleted: false, onboardingStep: 1 } as never, originalPrefs.aiAgents);
  await render();
  expect(heading().textContent).toBeTruthy();
  expect(dialog().querySelector<HTMLInputElement>('input[autocomplete="given-name"]')!.value).toBe("");
});

it("applies personal choices through the ordinary preferences, with a live preview", async () => {
  setPrefs({ onboardingStep: 1 });
  await render();
  expect(dialog().querySelector('[data-testid="studio-preview"]')).not.toBeNull();
  const name = dialog().querySelector<HTMLInputElement>('input[autocomplete="given-name"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Jules");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(getPrefs().userName).toBe("Jules");
  await click(radio("Light"));
  expect(getPrefs().theme).toBe("light");
  // Carbon is a new profile's default, so pick another surface first.
  await click(radio("Pitch Black"));
  expect(getPrefs()).toMatchObject({ theme: "dark", darkTheme: "pitch-black" });
  await click(radio("Carbon"));
  expect(getPrefs()).toMatchObject({ theme: "dark", darkTheme: "carbon" });
  await click(dialog().querySelector<HTMLInputElement>('input[aria-label="Accent 2 of 2"]')!);
  expect(getPrefs().accentColor).toBe("#8cb9c7");
  await click(radio("Block"));
  await click(radio("Every pane"));
  expect(getPrefs()).toMatchObject({ terminalCursorStyle: "block", terminalWelcomeScope: "every" });
  expect(dialog().textContent).toContain("Reply style");
  expect(dialog().textContent).toContain("without editing your files");
  setPrefs({ aiEnabled: false });
  await render();
  expect(dialog().textContent).not.toContain("Reply style");
  noOutsideCalls();
});

it("shows capability, sign-in and cost from local facts, and checks this Mac only when asked", async () => {
  fx.keys = { anthropic: "sk-test" };
  fx.cliInfo.mockImplementation((tool: string) => Promise.resolve(tool === "claude"
    ? { tool, installed: true, path: "/usr/local/bin/claude", version: "1.0.0", signIn: "found" }
    : { tool, installed: false, path: null, version: null, signIn: "unknown" }));
  setPrefs({ onboardingStep: 3 });
  await render();
  const auth = (id: string) => dialog().querySelector(`[data-provider-auth="${id}"]`)?.textContent;
  expect(auth("claude")).toBe("Not checked");
  expect(auth("codex")).toBe("Not checked");
  expect(auth("api")).toBe("Key saved · Anthropic (Claude)");
  expect(auth("local")).toBe("No key needed");
  expect(dialog().textContent).toContain("Uses your Claude Code subscription, not API billing.");
  expect(dialog().textContent).toContain("Billed to your API key.");
  expect(dialog().textContent).toContain("No API billing through Glyph.");
  expect(dialog().textContent).toContain(`${"Optional."} Glyph works fully without AI.`);
  noOutsideCalls();

  await click(button("Check this Mac"));
  expect(fx.cliInfo.mock.calls.map(([tool]) => tool)).toEqual(["claude", "codex"]);
  expect(auth("claude")).toBe("Ready");
  expect(auth("codex")).toBe("Not installed");
  expect(fetchSpy).not.toHaveBeenCalled();

  await click(button("Open Connections"));
  expect(props.onOpenSettings).toHaveBeenCalledWith("connections");
  expect(props.onSkip).not.toHaveBeenCalled();
  expect(getPrefs()).toMatchObject({ onboardingCompleted: false, onboardingStep: 3 });
});

it("rests on complete, still frames under reduced motion", async () => {
  fx.motion = false;
  setPrefs({ onboardingStep: 2 });
  await render();
  expect(dialog().dataset.motion).toBe("off");
  const demo = dialog().querySelector<HTMLElement>(".ob-demo")!;
  expect(demo.dataset.still).toBe("true");
  expect(demo.textContent).toContain("itch -c feature/outline");
  await click(Array.from(dialog().querySelectorAll<HTMLButtonElement>(".ob-demos__item")).find((el) => el.textContent?.startsWith("Glyph Recall"))!);
  expect(dialog().querySelector(".ob-demo")?.textContent).toContain("npm run deploy:staging");
  expect(dialog().textContent).toContain("Nothing runs.");
  await act(async () => root.unmount());
  fx.motion = true;
  root = createRoot(host);
  await render();
  expect(dialog().dataset.motion).toBe("on");
  expect(dialog().querySelector<HTMLElement>(".ob-demo")!.dataset.still).toBeUndefined();
});

it("says plainly that AI has no unrestricted permission on production, and labels optional integrations", async () => {
  setPrefs({ onboardingStep: 5 });
  await render();
  expect(dialog().textContent).toContain("Ask Glyph has no unrestricted permission to act on production infrastructure.");
  expect(dialog().textContent).toContain("Commands you type yourself are never blocked.");
  expect(dialog().textContent).toContain("Optional · kubectl");
  await key(heading(), "ArrowLeft");
  expect(dialog().textContent).toContain("Optional · GitHub CLI");
  expect(dialog().textContent).toContain("Optional · GitHub account");
  noOutsideCalls();
});
