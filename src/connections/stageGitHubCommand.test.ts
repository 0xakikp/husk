import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ stage: vi.fn() }));
// The shared writer (verified local idle prompt, never Return) is mocked.
vi.mock("../tools-hub/stageLocalToolCommand", () => ({ stageLocalToolCommand: mock.stage }));
import { gitHubCliCommand, stageGitHubCommand } from "./stageGitHubCommand";

beforeEach(() => { mock.stage.mockReset().mockResolvedValue(undefined); });

it("builds only gh's own login, switch and logout commands, for a host and login it can name", () => {
  expect(gitHubCliCommand({ kind: "login", host: "github.com" })).toBe("gh auth login --hostname github.com");
  expect(gitHubCliCommand({ kind: "switch", host: "ghe.example.invalid", login: "fixture-work" })).toBe("gh auth switch --hostname ghe.example.invalid --user fixture-work");
  expect(gitHubCliCommand({ kind: "logout", host: "github.com", login: "fixture-work" })).toBe("gh auth logout --hostname github.com --user fixture-work");
  for (const host of ["github.com; rm -rf ~", "github.com --with-token", "$(whoami).example.invalid", "", "GitHub.com"]) {
    expect(() => gitHubCliCommand({ kind: "login", host })).toThrow(/host is not valid/);
  }
  for (const login of ["--help", "fixture work", "fixture;id", "`id`", ""]) {
    expect(() => gitHubCliCommand({ kind: "switch", host: "github.com", login })).toThrow(/account name is not valid/);
  }
});

it("types the command through the shared local-terminal writer, and never for a command it refused", async () => {
  expect(await stageGitHubCommand({ kind: "login", host: "github.com" })).toBe("gh auth login --hostname github.com");
  expect(mock.stage).toHaveBeenCalledWith("gh auth login --hostname github.com");
  await expect(stageGitHubCommand({ kind: "logout", host: "github.com", login: "-x" })).rejects.toThrow(/not valid/);
  expect(mock.stage).toHaveBeenCalledTimes(1);
  mock.stage.mockRejectedValue(new Error("Focus a verified local terminal first. This tool cannot stage commands into SSH."));
  await expect(stageGitHubCommand({ kind: "login", host: "github.com" })).rejects.toThrow(/local terminal/);
});
