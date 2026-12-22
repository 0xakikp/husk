/**
 * Glyph development profile.
 *
 * Set only by `scripts/glyph-dev.sh build`, which compiles the frontend with
 * VITE_GLYPH_DEV_PROFILE=1 and launches the debug binary against an isolated
 * HOME. Production and ordinary `pnpm build` output never define it.
 *
 * While it is active the build must not contact production services on the
 * user's behalf: no self-update (which would replace the dev bundle with a
 * signed HUSK release) and no crash reports tagged as a production release.
 * Every other feature keeps its real implementation.
 */
export function isGlyphDevProfile(): boolean {
  return import.meta.env.VITE_GLYPH_DEV_PROFILE === "1";
}

export type DevProfileInfo = { active: boolean; sandbox: boolean };

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
type SandboxTarget = {
  __TAURI_INTERNALS__?: { invoke: Invoke };
  navigator: { clipboard?: unknown };
  addEventListener?: (type: string, listener: (event: Event) => void, capture: boolean) => void;
  getSelection?: () => { toString(): string } | null;
};

let sandbox = false;

/** True once the native side confirmed the Glyph Dev sandbox profile. */
export function isGlyphDevSandbox(): boolean {
  return sandbox;
}

/**
 * Sandbox evidence profile only: WebKit's navigator.clipboard reads the
 * profile-local clipboard too. The clipboard-manager plugin is redirected by
 * the dev-build alias (src/clipboard/sandboxClipboard.ts), because Tauri's
 * IPC entry point is read-only.
 */
export function installSandboxClipboard(target: SandboxTarget): void {
  const internals = target.__TAURI_INTERNALS__;
  if (!internals) throw new Error("Tauri internals unavailable");
  const clipboard = {
    readText: () => internals.invoke("dev_sandbox_clipboard_read") as Promise<string>,
    writeText: (text: string) => internals.invoke("dev_sandbox_clipboard_write", { text }) as Promise<void>,
  };
  Object.defineProperty(target.navigator, "clipboard", { configurable: true, get: () => clipboard });
  guardNativeClipboardEvents(target, clipboard);
}

const replayed = new WeakSet<Event>();

/**
 * The native Edit menu's Copy/Cut/Paste make WebKit use the system
 * pasteboard directly. In the sandbox those DOM events are stopped before any
 * handler runs: copies go to the sandbox store, and a paste is replayed on the
 * same element carrying the sandbox text, so paste handling stays real.
 */
function guardNativeClipboardEvents(
  target: SandboxTarget,
  clipboard: { readText(): Promise<string>; writeText(text: string): Promise<void> },
): void {
  const listen = target.addEventListener;
  if (!listen) return;
  const block = (event: Event) => {
    if (replayed.has(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const copy = (event: Event) => {
    if (replayed.has(event)) return;
    block(event);
    const text = target.getSelection?.()?.toString() ?? "";
    if (text) void clipboard.writeText(text);
  };
  listen.call(target, "copy", copy, true);
  listen.call(target, "cut", copy, true);
  listen.call(target, "paste", (event) => {
    if (replayed.has(event)) return;
    block(event);
    const element = event.target;
    if (typeof DataTransfer === "undefined" || typeof ClipboardEvent === "undefined" || !element) return;
    void clipboard.readText().then((text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      const replay = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
      replayed.add(replay);
      element.dispatchEvent(replay);
    });
  }, true);
}

/** Ask the native side which dev profile is running, once, at startup. */
export async function initDevProfile(target: SandboxTarget = window as unknown as SandboxTarget): Promise<DevProfileInfo> {
  const none = { active: false, sandbox: false };
  if (!isGlyphDevProfile() || !target.__TAURI_INTERNALS__) return none;
  const info = (await target.__TAURI_INTERNALS__.invoke("dev_profile_info").catch(() => none)) as DevProfileInfo;
  if (info.sandbox) {
    installSandboxClipboard(target);
    sandbox = true;
  }
  return info;
}
