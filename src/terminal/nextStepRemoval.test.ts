import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/* Operator-approved removal (2026-12-23): the standalone NEXT strip shown
   after successful commands. No replacement notification under another name;
   the separate command follow-up (Ask Glyph Auto follow-up) stays. */
const root = resolve(__dirname, "..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("Next Step Strip removal", () => {
  it("leaves no strip, store or lifecycle hook behind", () => {
    expect(existsSync(resolve(root, "terminal/NextStepStrip.tsx"))).toBe(false);
    expect(existsSync(resolve(root, "terminal/nextSteps.ts"))).toBe(false);
    for (const file of ["shell/WorkspacePanels.tsx", "terminal/registry.ts", "ai/assist.ts"]) {
      expect(read(file)).not.toMatch(/NextStep|nextSteps|suggestNextCommand/);
    }
  });

  it("keeps the separate command follow-up architecture", () => {
    expect(existsSync(resolve(root, "terminal/CommandFollowupBar.tsx"))).toBe(true);
    expect(existsSync(resolve(root, "ai/commandFollowup.ts"))).toBe(true);
  });
});
