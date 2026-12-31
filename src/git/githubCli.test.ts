import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ invoke: vi.fn(), key: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mock.invoke }));
vi.mock("./repositoryIdentities", () => ({ readRepositoryKey: mock.key }));
import { repositoryRequestAccount, requestAccountText, runGitHubCli } from "./githubCli";
import { assignAccount, recordAccountCheck, resetAccountStore, setAccountLabel, setWorkspaceDefault } from "../connections/accountAssignments";

/* The native runner is mocked; fixture accounts only. */
const WORK = { host: "github.com", login: "fixture-work" };
const KEY = { repository: "/work/app/.git", root: "/work/app", remote: { host: "github.com", owner: "team", name: "app" } };
const output = { stdout: "[]", stderr: "", exit_code: 0, timed_out: false, truncated: false, account: null };

beforeEach(() => {
  resetAccountStore();
  recordAccountCheck([{ ...WORK, active: false, state: "ok", storage: "keyring" }], 1);
  mock.invoke.mockReset().mockResolvedValue(output);
  mock.key.mockReset().mockResolvedValue(KEY);
});

it("runs gh through Glyph's runner with an argument list, the folder and only the account's name", async () => {
  await runGitHubCli(["issue", "list"], { cwd: "/work/app", account: { ...WORK, label: "Work", token: "fixture-not-a-real-token" } as typeof WORK, timeoutSecs: 30 });
  expect(mock.invoke).toHaveBeenCalledWith("connection_gh_run", { args: ["issue", "list"], cwd: "/work/app", account: WORK, timeoutSecs: 30 });
  await runGitHubCli(["--version"], { cwd: null, account: null });
  expect(mock.invoke).toHaveBeenLastCalledWith("connection_gh_run", { args: ["--version"], cwd: null, account: null, timeoutSecs: null });
});

it("passes on the runner's own words when it refuses", async () => {
  mock.invoke.mockRejectedValue("The GitHub CLI has no sign-in for fixture-work on github.com. Add it again in Settings → Connections, or choose another account. Nothing was sent to GitHub.");
  await expect(runGitHubCli(["issue", "list"], { cwd: "/work/app", account: WORK })).rejects.toThrow(/no sign-in for fixture-work/);
  mock.invoke.mockRejectedValue({});
  await expect(runGitHubCli(["issue", "list"], { cwd: "/work/app", account: WORK })).rejects.toThrow(/could not run the GitHub CLI/);
});

it("uses the repository's assignment, else its workspace default, else gh's own choice", async () => {
  expect(await repositoryRequestAccount("/work/app/src")).toEqual({ host: "github.com", account: null, source: "gh-active" });
  setWorkspaceDefault("/work", "github.com", WORK, 2);
  expect(await repositoryRequestAccount("/work/app/src")).toMatchObject({ account: WORK, source: "workspace" });
  assignAccount(KEY, WORK, 3);
  expect(await repositoryRequestAccount("/work/app/src", "github.com")).toMatchObject({ account: WORK, source: "repository" });
  // An assignment on github.com does not apply to another host.
  expect(await repositoryRequestAccount("/work/app/src", "ghe.example.invalid")).toMatchObject({ account: null, source: "gh-active" });
  expect(mock.key).toHaveBeenCalledWith("/work/app/src");
});

it("names a token in Glyph's environment when gh would use it for an unassigned repository", async () => {
  mock.invoke.mockImplementation(async (command: string) => command === "connection_github_active_account" ? { host: "github.com", login: null, envToken: "GH_TOKEN" } : output);
  const effective = await repositoryRequestAccount("/work/app");
  expect(effective).toEqual({ host: "github.com", account: null, source: "gh-active", envToken: "GH_TOKEN" });
  expect(requestAccountText(effective)).toBe("gh uses GH_TOKEN from the environment Glyph started in");
  // An assignment wins, and the active account is not asked about.
  mock.invoke.mockClear();
  assignAccount(KEY, WORK, 3);
  expect(await repositoryRequestAccount("/work/app")).toMatchObject({ account: WORK, source: "repository" });
  expect(mock.invoke).not.toHaveBeenCalled();
  // When it cannot be read, the line says what it said before.
  resetAccountStore();
  mock.invoke.mockRejectedValue(new Error("gh is missing"));
  expect(requestAccountText(await repositoryRequestAccount("/work/app"))).toBe("gh’s active account, not assigned");
});

it("fails, rather than falling back, when the repository cannot be read", async () => {
  assignAccount(KEY, WORK, 3);
  mock.key.mockRejectedValue(new Error("fatal: not a git repository"));
  await expect(repositoryRequestAccount("/work/app")).rejects.toThrow(/not a git repository/);
});

it("says which account a request uses, and where it comes from", () => {
  setAccountLabel(WORK, "Work");
  expect(requestAccountText({ host: "github.com", account: WORK, source: "repository" })).toBe("Work (fixture-work), assigned to this repository");
  expect(requestAccountText({ host: "github.com", account: null, source: "gh-active" })).toBe("gh’s active account, not assigned");
  expect(requestAccountText({ host: "github.com", account: null, source: "gh-active", envToken: "GH_TOKEN" })).toBe("gh uses GH_TOKEN from the environment Glyph started in");
});
