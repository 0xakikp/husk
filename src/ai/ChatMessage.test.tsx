// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { ChatMessage } from "./ChatMessage";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn(async () => {}) }));

const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); });

it("formats mixed prose and shell commands in order and copies only the code", async () => {
  const code = "ls\n  echo '$HOME'";
  const content = ["The command `sadads` failed.", "", "**Try this:**", "```sh", code, "```", "", "Then check `ssh`."].join("\n");
  await act(async () => root.render(<ChatMessage role="assistant" content={content} />));
  expect(host.querySelector(".wb-inline-code")?.textContent).toBe("sadads");
  expect(host.querySelector("strong")?.textContent).toBe("Try this:");
  expect(host.querySelector("pre code")?.textContent).toBe(code);
  expect(host.textContent).not.toContain("```");
  expect(host.textContent).toMatch(/failed.*Try this:.*ls.*Then check/s);
  expect(host.querySelectorAll(".popout-snippet button")).toHaveLength(1);
  await act(async () => host.querySelector<HTMLButtonElement>(".popout-snippet button")!.click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(code);
  expect(host.textContent).toContain("Copied");
});

it("preserves partial streamed snippets, lists and literal HTML without executing markup", async () => {
  const content = "## Example\n- First\n- Second\n<img src='example'>\n```html\n  <div>";
  await act(async () => root.render(<ChatMessage role="assistant" streaming content={content} />));
  expect(host.querySelector('[role="heading"]')?.textContent).toBe("Example");
  expect(host.querySelectorAll(".wb-md-li")).toHaveLength(2);
  expect(host.querySelector("pre")?.textContent).toBe("  <div>");
  expect(host.querySelector("img")).toBeNull();
});

it("offers the docked reply actions and saved provenance in the detached window", async () => {
  const onAskAgain = vi.fn(), onSaveNote = vi.fn();
  const provenance = { summary: "gpt-5 · API · 1 source", label: "Response details: OpenAI, gpt-5", rows: [
    { key: "workspace" as const, label: "Workspace", value: "relay", items: ["/sandbox/projects/relay"], code: true },
  ] };
  await act(async () => root.render(<ChatMessage role="assistant" content="Answer" provenance={provenance} onAskAgain={onAskAgain} onSaveNote={onSaveNote} />));
  const details = host.querySelector<HTMLButtonElement>(".popout-reply-summary")!;
  expect(details.getAttribute("aria-expanded")).toBe("false");
  await act(async () => details.click());
  expect(host.querySelector(".ai-reply-trace-details")?.textContent).toContain("/sandbox/projects/relay");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Copy message"]')!.click());
  expect(writeText).toHaveBeenLastCalledWith("Answer");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Save response to Vault"]')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Ask again"]')!.click());
  expect(onSaveNote).toHaveBeenCalledOnce();
  expect(onAskAgain).toHaveBeenCalledOnce();
});

it("hides Ask again when the main window would refuse it", async () => {
  await act(async () => root.render(<ChatMessage role="assistant" content="Answer" />));
  expect(host.querySelector('[aria-label="Ask again"]')).toBeNull();
  expect(host.querySelector('[aria-label="Copy message"]')).not.toBeNull();
});

it("sets the question on its own surface, named for screen readers only, and replies under Glyph", async () => {
  await act(async () => root.render(<ChatMessage role="user" content="synthetic question" />));
  expect(host.querySelector(".popout-author")).toBeNull();
  expect(host.querySelector(".sr-only")?.textContent).toBe("You");
  expect(host.querySelector(".popout-question")?.textContent).toBe("synthetic question");
  await act(async () => root.render(<ChatMessage role="assistant" content="Answer" />));
  expect(host.querySelector(".popout-author")?.textContent).toBe("Glyph");
});

it("says Reading until a reply's first words, and shows a stopped or failed reply's notice with its mark", async () => {
  await act(async () => root.render(<ChatMessage role="assistant" content="" streaming />));
  expect(host.querySelector('.popout-status[role="status"]')?.textContent).toBe("Reading");
  expect(host.querySelector(".popout-author .glyph-activity")?.getAttribute("data-state")).toBe("reading");
  await act(async () => root.render(<ChatMessage role="assistant" content="" notice="Synthetic provider error" />));
  const notice = host.querySelector('.popout-notice[role="status"]')!;
  expect(notice.textContent).toBe("Synthetic provider error");
  expect(notice.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  // Nothing to copy or save in a reply that failed before any words.
  expect(host.querySelector('[aria-label="Copy message"]')).toBeNull();
  expect(host.querySelector(".popout-author .glyph-activity")?.getAttribute("data-state")).toBe("idle");
});
