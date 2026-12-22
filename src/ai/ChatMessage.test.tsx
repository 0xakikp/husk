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
  expect(host.querySelectorAll("button")).toHaveLength(1);
  await act(async () => host.querySelector("button")!.click());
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
