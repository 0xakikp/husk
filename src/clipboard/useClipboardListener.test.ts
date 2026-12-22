// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ signal: null as null | { changeCount: number | null; private: boolean }, text: "", reads: 0, sandbox: false }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (command: string) => {
  if (command !== "clipboard_signal") throw new Error(command);
  if (!native.signal) throw new Error("unavailable");
  return native.signal;
}) }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ readText: vi.fn(async () => { native.reads++; return native.text; }) }));
vi.mock("../devProfile", () => ({ isGlyphDevSandbox: () => native.sandbox }));
const pushed = vi.hoisted(() => [] as string[]);
vi.mock("./store", () => ({ pushClip: (text: string) => { pushed.push(text); return null; } }));

import { setPrefs } from "../settings/preferences";
import { invoke } from "@tauri-apps/api/core";
import { pollClipboard } from "./useClipboardListener";

beforeEach(() => {
  Object.assign(native, { signal: null, text: "", reads: 0, sandbox: false });
  pushed.length = 0;
  vi.mocked(invoke).mockClear();
  setPrefs({ clipboardHistory: "saved" });
});

it("never reads the contents of a value a password manager marked private", async () => {
  native.signal = { changeCount: 7, private: true };
  native.text = "s3cret-from-password-manager";
  await pollClipboard({ changeCount: null });
  expect(native.reads).toBe(0);
  expect(pushed).toEqual([]);
});

it("reads only when the pasteboard actually changed", async () => {
  const last = { changeCount: null as number | null };
  native.signal = { changeCount: 1, private: false };
  native.text = "ls -la";
  await pollClipboard(last);
  await pollClipboard(last);
  expect(native.reads).toBe(1);
  expect(pushed).toEqual(["ls -la"]);
});

it("falls back to reading text where no native signal exists", async () => {
  native.text = "echo hi";
  await pollClipboard({ changeCount: null });
  expect(pushed).toEqual(["echo hi"]);
});

it("does not touch the clipboard at all when history is off", async () => {
  setPrefs({ clipboardHistory: "off" });
  native.signal = { changeCount: 2, private: false };
  await pollClipboard({ changeCount: null });
  expect(invoke).not.toHaveBeenCalled();
  expect(native.reads).toBe(0);
});

it("never consults the operator's pasteboard from the Glyph Dev sandbox", async () => {
  native.sandbox = true;
  native.signal = { changeCount: 3, private: false };
  native.text = "sandbox text";
  await pollClipboard({ changeCount: null });
  expect(invoke).not.toHaveBeenCalled();
  expect(pushed).toEqual(["sandbox text"]);
});
