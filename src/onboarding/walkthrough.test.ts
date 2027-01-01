// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { LAST_STAGE, SHOW_WALKTHROUGH_EVENT, WALKTHROUGH_STAGES, requestWalkthrough, stageIndex } from "./walkthrough";

it("keeps the seven stages within the saved step's range", () => {
  expect(WALKTHROUGH_STAGES.map((stage) => stage.id)).toEqual(["meet", "yours", "terminal", "ask", "developer", "operations", "ready"]);
  expect(LAST_STAGE).toBe(6);
  expect([stageIndex(3), stageIndex(9), stageIndex(-2), stageIndex(2.5), stageIndex("3"), stageIndex(undefined)]).toEqual([3, 6, 0, 0, 0, 0]);
});

it("can be revisited from Settings → General, the Command Center and Home", () => {
  const listener = vi.fn();
  window.addEventListener(SHOW_WALKTHROUGH_EVENT, listener);
  requestWalkthrough();
  expect(listener).toHaveBeenCalledOnce();
  window.removeEventListener(SHOW_WALKTHROUGH_EVENT, listener);

  const general = readFileSync(resolve("src/settings/files/GeneralFile.tsx"), "utf8");
  expect(general).toMatch(/<CfgRow name="walkthrough"[^>]*>\s*<CfgAct onClick=\{requestWalkthrough\}>Show again<\/CfgAct>/);
  const app = readFileSync(resolve("src/App.tsx"), "utf8");
  expect(app).toContain('{ id: "welcome", label: "Show the walkthrough"');
  expect(app).toMatch(/window\.addEventListener\(SHOW_WALKTHROUGH_EVENT, showWelcome\)/);
  // Home (page and sidebar) shares one action set; its walkthrough link shows the welcome.
  expect(app).toContain("onShowWalkthrough: showWelcome,");
});
