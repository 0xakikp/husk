import { test, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  toast: vi.fn(), check: vi.fn(), ask: vi.fn(), relaunch: vi.fn(), flush: vi.fn(),
}));
vi.mock("@/toast", () => ({ toast: mocks.toast }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: mocks.check }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: mocks.ask }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: mocks.relaunch }));
vi.mock("./settings/nativeConfig", () => ({ flushNativeConfig: vi.fn() }));
vi.mock("./ai/sessionStore", () => ({ flushSessionPersistence: mocks.flush, hasUnsavedSessions: () => false }));
vi.mock("./terminal/scrollbackPersistence", () => ({ flushTerminalHistories: async () => true }));
import {checkForUpdates} from "./updater";
test.each(["success","cancel","save","download","install","restart"])("update %s", async scenario => {
  vi.clearAllMocks();
  const item={version:"1.0.0",download:vi.fn(),install:vi.fn(),close:vi.fn().mockResolvedValue(undefined)};
  mocks.check.mockResolvedValue(item);
  mocks.ask.mockResolvedValue(scenario!=="cancel");
  mocks.flush.mockResolvedValue(scenario!=="save");
  if(scenario==="download")item.download.mockRejectedValueOnce(Error("signature"));
  if(scenario==="install")item.install.mockRejectedValueOnce(Error("install"));
  if(scenario==="restart")mocks.relaunch.mockRejectedValueOnce(Error("restart"));
  await checkForUpdates();
  const click=mocks.toast.mock.calls[0][0].action.onClick;
  click();click();
  await vi.waitFor(()=>expect(item.close).toHaveBeenCalledOnce());
  expect(item.download).toHaveBeenCalledOnce();
  expect(item.install).toHaveBeenCalledTimes(["success","install","restart"].includes(scenario)?1:0);
  expect(mocks.relaunch).toHaveBeenCalledTimes(["success","restart"].includes(scenario)?1:0);
  if(scenario==="restart")expect(mocks.toast).toHaveBeenLastCalledWith(expect.objectContaining({title:"Update installed — restart manually"}));
});

test("the Glyph development profile never checks or installs updates", async () => {
  vi.clearAllMocks();
  vi.stubEnv("VITE_GLYPH_DEV_PROFILE", "1");
  try {
    await checkForUpdates();
    expect(mocks.check).not.toHaveBeenCalled();
    expect(mocks.toast).not.toHaveBeenCalled();
    await checkForUpdates(true);
    expect(mocks.check).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Updates are disabled in the Glyph development profile" }));
  } finally {
    vi.unstubAllEnvs();
  }
});
