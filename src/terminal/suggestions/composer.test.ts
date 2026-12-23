import { describe, expect, it } from "vitest";
import { composeSuggestions, lastSimpleCommand } from "./composer";

const commands = (input: string) => composeSuggestions(input).map((c) => c.command);

describe("Command Composer", () => {
  it("completes subcommands with their description", () => {
    expect(composeSuggestions("git sta")).toEqual([
      { command: "git status", detail: "Show the working tree status" },
      { command: "git stash", detail: "Set changes aside" },
    ]);
    expect(commands("kubectl ro")).toEqual(["kubectl rollout"]);
  });

  it("completes flags for the subcommand, skipping ones already typed", () => {
    expect(commands("git commit --am")).toEqual(["git commit --amend"]);
    expect(commands("git log --oneline --")).not.toContain("git log --oneline --oneline");
    expect(commands("cargo test --off")).toEqual(["cargo test --offline"]);
  });

  it("completes the last command of a pipeline or list, keeping what came before", () => {
    expect(commands("cd app && npm ru")).toEqual(["cd app && npm run"]);
    expect(commands("FOO=1 sudo docker lo")).toEqual(["FOO=1 sudo docker logs"]);
  });

  it("makes no claim about syntax it cannot read reliably", () => {
    for (const input of ['git commit -m "wip', "echo $(git sta", "cat <<EOF", "git", "unknown-tool sub", "git frobnicate --"]) {
      expect(commands(input)).toEqual([]);
    }
    expect(lastSimpleCommand("echo 'a | b' | gre")?.tokens.map((t) => t.text)).toEqual(["gre"]);
  });

  it("every candidate extends exactly what was typed and stays on one line", () => {
    for (const input of ["git ", "docker run --", "kubectl get pods -", "ssh -", "pnpm "]) {
      for (const c of composeSuggestions(input)) {
        expect(c.command.startsWith(input)).toBe(true);
        expect(c.command).not.toMatch(/[\r\n]/);
      }
    }
  });
});
