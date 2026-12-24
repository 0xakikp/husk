import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ common: vi.fn(), runGit: vi.fn(), runGitOutput: vi.fn(), remotes: vi.fn(), active: vi.fn() }));
vi.mock("./client", () => ({ repositoryCommonDir: mock.common, runGit: mock.runGit, runGitOutput: mock.runGitOutput }));
vi.mock("./workspaceActions", () => ({ listRemotes: mock.remotes }));
vi.mock("../connections/connectionModel", async (importOriginal) => ({ ...await importOriginal<typeof import("../connections/connectionModel")>(), readActiveGitHubAccount: mock.active }));
import {
  checkPushAccount, credentialHelpers, credentialSectionMatches, describeHelper, identitiesMismatch, keyRemote, parseConfigPairs, parseGitHubRemote, pushIdentity, pushIdentityText,
  pushMismatch, pushMismatchText, readRepositoryIdentities, readRepositoryKey, sameMismatch, transportFor, type Transport,
} from "./repositoryIdentities";
import { assignAccount, recordAccountCheck, resetAccountStore, setWorkspaceDefault, type EffectiveAccount } from "../connections/accountAssignments";

/* Synthetic remotes and config only. Helper commands are fixtures; none is run. */
const github = (host: string) => host === "github.com" || host === "ghe.example.invalid";
const pairs = (...entries: [string, string | null][]) => entries.map(([key, value]) => ({ key, value }));
const remote = (name: string, url: string, push: string[] = []) => ({ name, fetchUrls: [url], pushUrls: push.length ? push : [url] });
const WORK = { host: "github.com", login: "fixture-work" };
const assigned: EffectiveAccount = { host: "github.com", account: WORK, source: "repository" };
const unassigned: EffectiveAccount = { host: "github.com", account: { host: "github.com", login: "fixture-personal" }, source: "gh-active" };

beforeEach(() => {
  resetAccountStore();
  mock.common.mockReset().mockResolvedValue("/work/app/.git");
  mock.runGit.mockReset().mockResolvedValue("/work/app\n");
  mock.runGitOutput.mockReset().mockResolvedValue({ stdout: "", stderr: "", exit_code: 1 });
  mock.remotes.mockReset().mockResolvedValue([remote("origin", "git@github.com:team/app.git")]);
  mock.active.mockReset().mockImplementation(async (host: string) => ({ host, login: "fixture-personal", envToken: null }));
});

describe("GitHub remotes", () => {
  it.each([
    ["git@github.com:team/app.git", "github.com"],
    ["https://github.com/team/app", "github.com"],
    ["https://fixture-not-a-real-token@github.com/team/app.git/", "github.com"],
    ["ssh://git@github.com:22/team/app.git", "github.com"],
    ["ssh://git@ssh.github.com:443/team/app.git", "github.com"],
    ["https://ghe.example.invalid/team/app.git", "ghe.example.invalid"],
  ])("reads %s as a GitHub repository, without its user", (url, host) => {
    const parsed = parseGitHubRemote(url, github);
    expect(parsed).toEqual({ host, owner: "team", name: "app" });
    expect(JSON.stringify(parsed)).not.toContain("fixture-not-a-real-token");
  });

  it.each([
    "git@github-work:team/app.git", "https://gitlab.example.invalid/team/app.git", "https://github.com/team", "https://github.com/team/app/extra",
    "https://github.com/team/app?token=x", "/local/path/app", "file:///work/app", "git@github.com:team/../app", "https://github.com.evil.example.invalid/team/app",
  ])("does not invent a GitHub repository for %s", (url) => {
    expect(parseGitHubRemote(url, github)).toBeNull();
  });

  it("keeps a web port as part of an Enterprise Server host, and drops an SSH port", () => {
    expect(parseGitHubRemote("https://ghe.example.invalid:8443/team/app.git", (host) => host === "ghe.example.invalid:8443")?.host).toBe("ghe.example.invalid:8443");
    expect(parseGitHubRemote("ssh://git@ghe.example.invalid:2222/team/app.git", github)?.host).toBe("ghe.example.invalid");
  });

  it("recognises a repository by origin first, else by the first GitHub remote", () => {
    expect(keyRemote([remote("fork", "git@github.com:me/app.git"), remote("origin", "git@github.com:team/app.git")], github)?.name).toBe("origin");
    expect(keyRemote([remote("gitlab", "https://gitlab.example.invalid/x/y"), remote("upstream", "git@github.com:team/app.git"), remote("z", "git@github.com:me/app.git")], github)).toEqual({ name: "upstream", remote: { host: "github.com", owner: "team", name: "app" } });
    expect(keyRemote([remote("origin", "git@github-work:team/app.git")], github)).toBeNull();
  });
});

describe("credential helpers, by Git's rules", () => {
  it("parses NUL-separated config, with and without values", () => {
    expect(parseConfigPairs("credential.helper\nosxkeychain\0credential.https://github.com.helper\n\0core.sshcommand\0")).toEqual([
      { key: "credential.helper", value: "osxkeychain" }, { key: "credential.https://github.com.helper", value: "" }, { key: "core.sshcommand", value: null },
    ]);
  });

  it("matches a credential section by scheme, host, port, user and path prefix", () => {
    const url = "https://fixture-work@github.com/team/app.git";
    for (const section of ["https://github.com", "https://github.com/", "https://github.com/team", "https://*.com", "https://fixture-work@github.com", "github.com", "https://github.com:443"]) expect(credentialSectionMatches(section, url)).toBe(true);
    for (const section of ["http://github.com", "https://gist.github.com", "https://github.com/teams", "https://github.com/other", "https://fixture-personal@github.com", "https://github.com:8443", "https://*.github.com", "gist.github.com"]) expect(credentialSectionMatches(section, url)).toBe(false);
  });

  it("asks every matching helper in config order, an empty value clearing those before it", () => {
    const url = "https://github.com/team/app.git";
    const config = pairs(["credential.helper", "osxkeychain"], ["credential.https://github.com.helper", ""], ["credential.https://github.com.helper", "!/opt/fixture/bin/gh auth git-credential"], ["credential.https://gitlab.example.invalid.helper", "store"]);
    expect(credentialHelpers(config, url)).toEqual({ helpers: [{ kind: "gh" }], username: null });
    expect(credentialHelpers(config, "https://gitlab.example.invalid/x/y.git")).toEqual({ helpers: [{ kind: "named", name: "osxkeychain" }, { kind: "named", name: "store" }], username: null });
    expect(credentialHelpers(pairs(["credential.helper", "cache --timeout=3600"], ["credential.helper", "!gh auth git-credential"]), url).helpers).toEqual([{ kind: "named", name: "cache" }, { kind: "gh" }]);
  });

  it("takes the username from the address, else the last matching credential.username", () => {
    const config = pairs(["credential.username", "fixture-personal"], ["credential.https://github.com/team.username", "fixture-work"]);
    expect(credentialHelpers(config, "https://github.com/team/app.git").username).toBe("fixture-work");
    expect(credentialHelpers(config, "https://github.com/other/app.git").username).toBe("fixture-personal");
    expect(credentialHelpers(config, "https://fixture-octocat@github.com/team/app.git").username).toBe("fixture-octocat");
  });

  it("names a helper command without keeping its text", () => {
    expect(describeHelper("!f() { echo password=fixture-not-a-real-token; }; f")).toEqual({ kind: "command" });
    expect(describeHelper("/opt/fixture/bin/git-credential-custom --flag")).toEqual({ kind: "command" });
    expect(describeHelper("'/Applications/Fixture Tools/gh' auth git-credential")).toEqual({ kind: "gh" });
    expect(describeHelper("manager")).toEqual({ kind: "named", name: "manager" });
    expect(JSON.stringify(credentialHelpers(pairs(["credential.helper", "!echo fixture-not-a-real-token"]), "https://github.com/a/b"))).not.toContain("fixture-not-a-real-token");
  });
});

describe("who a push signs in as", () => {
  const transport = (url: string, config = pairs()): Transport => transportFor(remote("origin", url), config, github)!;
  const ghHelper = pairs(["credential.https://github.com.helper", ""], ["credential.https://github.com.helper", "!gh auth git-credential"]);

  it("uses gh's active account through gh's helper, or a token in the environment", () => {
    const https = transport("https://github.com/team/app.git", ghHelper);
    expect(pushIdentity(https, [{ host: "github.com", login: "fixture-personal", envToken: null }])).toEqual({ kind: "gh", host: "github.com", login: "fixture-personal", envToken: null });
    expect(pushIdentity(https, [{ host: "github.com", login: "fixture-personal", envToken: "GH_TOKEN" }])).toEqual({ kind: "gh", host: "github.com", login: null, envToken: "GH_TOKEN" });
    expect(pushIdentity(https, [])).toEqual({ kind: "gh", host: "github.com", login: null, envToken: null });
  });

  it("tells SSH, other helpers, an address with a token, and no helper apart", () => {
    expect(pushIdentity(transport("git@github.com:team/app.git", pairs(["core.sshcommand", "ssh -i fixture-key"])), [])).toEqual({ kind: "ssh", command: true });
    expect(pushIdentity(transport("https://github.com/team/app.git", pairs(["credential.helper", "osxkeychain"], ["credential.helper", "!gh auth git-credential"])), [])).toEqual({ kind: "helper", helper: { kind: "named", name: "osxkeychain" }, username: null, others: 1 });
    expect(pushIdentity(transport("https://fixture-work:fixture-not-a-real-token@github.com/team/app.git", ghHelper), [])).toEqual({ kind: "address" });
    expect(pushIdentity(transport("https://github.com/team/app.git"), [])).toEqual({ kind: "prompt" });
    expect(pushIdentity(transport("/work/mirror.git"), [])).toEqual({ kind: "none" });
    expect(pushIdentity(null, [])).toEqual({ kind: "none" });
  });

  it("pushes to the push address, and counts the others", () => {
    const entry = { name: "origin", fetchUrls: ["https://github.com/team/app.git"], pushUrls: ["git@github.com:team/app.git", "git@github.com:me/app.git"] };
    expect(transportFor(entry, [], github)).toMatchObject({ address: { transport: "ssh" }, more: 1, github: { owner: "team" } });
  });

  it("reports a push that signs in as someone other than the assigned account", () => {
    const gh = (login: string | null, envToken: string | null = null) => ({ kind: "gh" as const, host: "github.com", login, envToken });
    expect(pushMismatch(assigned, gh("fixture-personal"))).toMatchObject({ reason: "other-account", uses: "fixture-personal" });
    expect(pushMismatch(assigned, gh("Fixture-Work"))).toBeNull();
    expect(pushMismatch(assigned, gh(null))).toMatchObject({ reason: "unknown-active" });
    expect(pushMismatch(assigned, gh(null, "GH_TOKEN"))).toMatchObject({ reason: "environment-token" });
    expect(pushMismatch(assigned, { kind: "helper", helper: { kind: "named", name: "osxkeychain" }, username: "fixture-personal", others: 0 })).toMatchObject({ reason: "other-user" });
    // Unknowable is not a mismatch: it is said in the details instead.
    expect(pushMismatch(assigned, { kind: "helper", helper: { kind: "named", name: "osxkeychain" }, username: null, others: 0 })).toBeNull();
    expect(pushMismatch(assigned, { kind: "ssh", command: false })).toBeNull();
    // Nothing assigned: both are gh's choice.
    expect(pushMismatch(unassigned, gh("fixture-octocat"))).toBeNull();
    // Another host's helper says nothing about this host's assignment.
    expect(pushMismatch(assigned, { kind: "gh", host: "ghe.example.invalid", login: "fixture-personal", envToken: null })).toBeNull();
  });

  it("says it in words that name both accounts and never a token", () => {
    const https = transport("https://github.com/team/app.git", ghHelper);
    const text = pushIdentityText(pushIdentity(https, [{ host: "github.com", login: "fixture-personal", envToken: null }]), https);
    expect(text).toBe("Pushes to origin (github.com) over HTTPS sign in as fixture-personal, gh’s active account, through gh’s Git credential helper.");
    expect(pushMismatchText({ assigned: WORK, source: assigned, uses: "fixture-personal", reason: "other-account" })).toBe("This push signs in as fixture-personal, gh’s active account, not as fixture-work (assigned to this repository).");
    expect(pushIdentityText({ kind: "ssh", command: false }, transport("git@github.com:team/app.git"))).toMatch(/over SSH sign in with your SSH keys. Glyph cannot tell/);
  });
});

describe("reading a repository", () => {
  it("reads the key, the push transport and gh's active account, all locally", async () => {
    mock.remotes.mockResolvedValue([remote("origin", "https://github.com/team/app.git"), remote("fork", "git@github.com:me/app.git")]);
    mock.runGitOutput.mockResolvedValue({ stdout: "credential.https://github.com.helper\n!gh auth git-credential\0", stderr: "", exit_code: 0 });
    const identities = await readRepositoryIdentities("/work/app", "fork");
    expect(identities).toMatchObject({
      key: { repository: "/work/app/.git", root: "/work/app", remote: { host: "github.com", owner: "team", name: "app" } },
      keyRemoteName: "origin", otherRemotes: false, transport: { remote: "fork", address: { transport: "ssh" } },
      active: [{ host: "github.com", login: "fixture-personal" }],
    });
    expect(mock.runGitOutput).toHaveBeenCalledWith(["config", "-z", "--get-regexp", "^(credential\\..*|core\\.sshcommand)$"], "/work/app", { acceptedExitCodes: [1] });
    expect(mock.active).toHaveBeenCalledTimes(1);
  });

  it("says when remotes exist but none is a GitHub repository it recognises", async () => {
    mock.remotes.mockResolvedValue([remote("origin", "git@github-work:team/app.git")]);
    expect(await readRepositoryIdentities("/work/app")).toMatchObject({ key: null, otherRemotes: true, active: [] });
    expect(mock.active).not.toHaveBeenCalled();
  });

  it("recognises an Enterprise Server host once Glyph has seen an account there", async () => {
    mock.remotes.mockResolvedValue([remote("origin", "https://ghe.example.invalid/team/app.git")]);
    expect(await readRepositoryKey("/work/app/src")).toBeNull();
    recordAccountCheck([{ host: "ghe.example.invalid", login: "fixture-work", active: true, state: "ok", storage: "keyring" }], 1);
    expect(await readRepositoryKey("/work/app/src")).toEqual({ repository: "/work/app/.git", root: "/work/app", remote: { host: "ghe.example.invalid", owner: "team", name: "app" } });
  });

  it("treats gh's active account as unknown when it cannot be read", async () => {
    mock.active.mockRejectedValue(new Error("gh is not installed"));
    expect((await readRepositoryIdentities("/work/app")).active).toEqual([{ host: "github.com", login: null, envToken: null }]);
  });

  it("fails when Git cannot read the repository", async () => {
    mock.common.mockRejectedValue(new Error("fatal: not a git repository"));
    await expect(readRepositoryIdentities("/work/app")).rejects.toThrow(/not a git repository/);
    await expect(readRepositoryKey("/work/app")).rejects.toThrow(/not a git repository/);
  });
});

describe("the check before a push or publish", () => {
  const gh = "credential.https://github.com.helper\n\0credential.https://github.com.helper\n!gh auth git-credential\0";
  const KEY = { repository: "/work/app/.git", root: "/work/app", remote: { host: "github.com", owner: "team", name: "app" } };
  beforeEach(() => {
    recordAccountCheck([{ ...WORK, active: false, state: "ok", storage: "keyring" }, { host: "github.com", login: "fixture-personal", active: true, state: "ok", storage: "keyring" }], 1);
    mock.remotes.mockResolvedValue([remote("origin", "https://github.com/team/app.git")]);
    mock.runGitOutput.mockResolvedValue({ stdout: gh, stderr: "", exit_code: 0 });
  });

  it("reads everything again and compares with the assignment as it is now", async () => {
    expect(await checkPushAccount("/work/app", "origin")).toBeNull();
    assignAccount(KEY, WORK, 2);
    expect(await checkPushAccount("/work/app", "origin")).toMatchObject({ reason: "other-account", uses: "fixture-personal", assigned: WORK, source: { source: "repository" } });
    // gh's active account is the assigned one: nothing to ask.
    mock.active.mockImplementation(async (host: string) => ({ host, login: "fixture-work", envToken: null }));
    expect(await checkPushAccount("/work/app", "origin")).toBeNull();
  });

  it("applies a workspace default too, and only on the push's own host", async () => {
    setWorkspaceDefault("/work", "github.com", WORK, 2);
    const identities = await readRepositoryIdentities("/work/app", "origin");
    expect(identitiesMismatch(identities)).toMatchObject({ reason: "other-account", source: { source: "workspace" } });
    expect(identitiesMismatch({ ...identities, transport: { ...identities.transport!, github: null } })).toBeNull();
  });

  it("fails rather than answering when the configuration cannot be read", async () => {
    mock.remotes.mockRejectedValue(new Error("fatal: bad config line 3"));
    await expect(checkPushAccount("/work/app", "origin")).rejects.toThrow(/bad config/);
  });

  it("tells a question that still holds from one that changed", () => {
    const one = { assigned: WORK, source: assigned, uses: "fixture-personal", reason: "other-account" as const };
    expect(sameMismatch(one, { ...one, assigned: { host: "github.com", login: "Fixture-Work" } })).toBe(true);
    expect(sameMismatch(one, { ...one, uses: "fixture-octocat" })).toBe(false);
    expect(sameMismatch(one, { ...one, reason: "unknown-active", uses: null })).toBe(false);
    expect(sameMismatch(one, null)).toBe(false);
    expect(sameMismatch(null, null)).toBe(true);
  });
});
