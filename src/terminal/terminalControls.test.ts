import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const source = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

it("keeps terminal dismiss controls legible without enlarging status or text actions", () => {
  const css = source("terminalControls.css");
  const button = css.match(/\.terminal-strip-dismiss \{([^}]+)\}/)![1];
  expect(button).toContain("box-sizing:border-box");
  expect(button).toContain("width:28px"); expect(button).toContain("height:28px"); expect(button).toContain("padding:0");
  expect(css).toContain("min-height:30px"); // Includes both strip borders around the 28px target.
  expect(css).toContain("width:16px; height:16px");
  expect(css).toContain(".terminal-strip-dismiss:focus-visible");
  for (const name of ["EnvironmentWarningStrip", "FailureStrip", "NextStepStrip", "SensitiveOutputStrip", "PortDetectedStrip", "TaskStrip", "GitActivityStrip"]) {
    const view = source(`${name}.tsx`);
    expect(view, name).toContain('import "./terminalControls.css"');
    expect(view, name).toContain("terminal-action-strip");
    const dismiss = view.split("<button").find(part => part.includes('className="terminal-strip-dismiss'))!.split("</button>")[0];
    expect(dismiss, name).toContain("aria-label=");
    expect(dismiss, name).toContain("icon={Cancel01Icon} size={16}");
  }
});

it("resets padding and size for secondary terminal close controls", () => {
  for (const [name, selector] of [
    ["TerminalWelcome.css", ".terminal-welcome__dismiss"],
    ["RememberFixStrip.css", ".remember-fix button.remember-fix__dismiss"],
    ["OutputExplorePanel.css", ".output-explore-heading > button"],
    ["TerminalSelectionActions.css", ".terminal-selection-actions .terminal-selection-dismiss"],
    ["TerminalNavigation.css", ".terminal-navigation button.terminal-navigation-icon"],
  ]) {
    const css = source(name);
    const rule = css.slice(css.indexOf(`${selector} {`)).split("}")[0];
    expect(rule, name).toMatch(/width:\s*28px/); expect(rule, name).toMatch(/height:\s*28px/);
    expect(rule, name).toMatch(/padding:\s*0/);
    expect(rule, name).toMatch(/font:\s*(16|18)px\/1 var\(--font-sans\)/);
  }
});
