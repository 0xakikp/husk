import { check, type Update } from "@tauri-apps/plugin-updater";
import { isGlyphDevProfile } from "./devProfile";
import { relaunch } from "@tauri-apps/plugin-process";
import { ask } from "@tauri-apps/plugin-dialog";
import { toast } from "@/toast";

let checking = false;
let installing = false;
let pending: Update | null = null;

async function install(update: Update) {
  if (pending !== update || installing || checking) return;
  installing = true;
  pending = null;
  let phase = "Download or signature verification failed";
  try {
    let total = 0, received = 0, last = 0;
    await update.download(event => {
      if (event.event === "Started") {
        total = event.data.contentLength ?? 0;
        toast({ title: "Downloading update…", variant: "info" });
      } else if (event.event === "Progress" && total) {
        received += event.data.chunkLength;
        const pct = Math.min(100, Math.floor(received * 100 / total));
        if (pct >= last + 10) {
          last = pct;
          toast({ title: "Downloading… " + pct + "%", variant: "info", duration: 1200 });
        }
      }
    });
    phase = "Could not prepare for restart";
    if (!await ask("Save open files and finish running commands first. Installing this update will restart the app and end live terminal processes.", {
      title: "Install v" + update.version + " and restart?", kind: "warning", okLabel: "Install and restart", cancelLabel: "Not now"
    })) return;
    const [{ flushNativeConfig }, sessions, history] = await Promise.all([
      import("./settings/nativeConfig"), import("./ai/sessionStore"), import("./terminal/scrollbackPersistence"),
    ]);
    await flushNativeConfig();
    if (!await sessions.flushSessionPersistence() || !await history.flushTerminalHistories() || sessions.hasUnsavedSessions())
      throw new Error("Pending changes could not be saved. Retry after saving.");
    phase = "Install failed";
    await update.install();
    phase = "Update installed — restart manually";
    await relaunch();
  } catch (error) {
    toast({ title: phase, message: String(error), variant: "error", duration: 0 });
  } finally {
    installing = false;
    await update.close().catch(() => {});
  }
}

export async function checkForUpdates(manual = false): Promise<void> {
  if (checking || installing) return;
  // An update would replace the isolated dev bundle with a signed HUSK release.
  if (isGlyphDevProfile()) {
    if (manual) toast({ title: "Updates are disabled in the Glyph development profile", variant: "info", duration: 4000 });
    return;
  }
  checking = true;
  try {
    if (manual) toast({ title: "Checking for updates…", variant: "info", duration: 3000 });
    const update = await check();
    const previous = pending;
    pending = update;
    if (previous) await previous.close().catch(() => {});
    if (!update) {
      if (manual) toast({ title: "You're on the latest version", variant: "success", duration: 3000 });
      return;
    }
    toast({
      title: "Update available: v" + update.version,
      message: update.body ?? "Confirm installation after download.",
      variant: "info", duration: 0,
      action: { label: "Download update", onClick: () => { void install(update); } },
    });
  } catch (error) {
    if (manual) toast({ title: "Update check failed", message: String(error), variant: "error", duration: 5000 });
  } finally {
    checking = false;
  }
}
