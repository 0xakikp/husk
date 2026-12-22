/**
 * Glyph Dev builds only (vite.config.ts aliases
 * "@tauri-apps/plugin-clipboard-manager" here when VITE_GLYPH_DEV_PROFILE=1;
 * production bundles and tests resolve the real plugin).
 *
 * Outside the sandbox each function sends exactly the IPC call the plugin
 * sends. In the sandbox every read and write goes to the profile-local
 * clipboard, so automation never reads or replaces the operator's pasteboard.
 */
import { invoke } from "@tauri-apps/api/core";
import { isGlyphDevSandbox } from "../devProfile";

export async function readText(): Promise<string> {
  if (isGlyphDevSandbox()) return invoke<string>("dev_sandbox_clipboard_read");
  return invoke<string>("plugin:clipboard-manager|read_text");
}

export async function writeText(text: string, opts?: { label?: string }): Promise<void> {
  if (isGlyphDevSandbox()) return invoke("dev_sandbox_clipboard_write", { text });
  await invoke("plugin:clipboard-manager|write_text", { label: opts?.label, text });
}

export async function writeHtml(html: string, altText?: string): Promise<void> {
  if (isGlyphDevSandbox()) return invoke("dev_sandbox_clipboard_write", { text: altText ?? html });
  await invoke("plugin:clipboard-manager|write_html", { html, altText });
}

export async function clear(): Promise<void> {
  if (isGlyphDevSandbox()) return invoke("dev_sandbox_clipboard_write", { text: "" });
  await invoke("plugin:clipboard-manager|clear");
}
