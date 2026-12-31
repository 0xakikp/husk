// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  ACCOUNT_STORE_KEY, accountSourceText, assignAccount, assignmentsFull, assignmentsUsing, MAX_ASSIGNMENTS, cleanLabel, effectiveAccount, forgetAccount, getAccountStore,
  notePendingSignIn, clearPendingSignIn, parseAccountStore, recordAccountCheck, remoteKey, resetAccountStore, restoreAccount,
  setAccountLabel, setWorkspaceDefault, workspaceDefaultFor, type RepositoryKey,
} from "./accountAssignments";
import type { GitHubCliAccount } from "./connectionModel";

/* Synthetic accounts only: fixture logins on github.com and an Enterprise
   Server host under example.invalid. */
const WORK = { host: "github.com", login: "fixture-work" };
const PERSONAL = { host: "github.com", login: "fixture-personal" };
const SERVER = { host: "ghe.example.invalid", login: "fixture-work" };
const listed = (account: { host: string; login: string }, active = false): GitHubCliAccount => ({ ...account, active, state: "ok", storage: "keyring" });
const key = (repository: string, root: string, owner = "team", name = "app"): RepositoryKey => ({ repository, root, remote: { host: "github.com", owner, name } });
const APP = key("/work/app/.git", "/work/app");
const ACTIVE = { host: "github.com", login: "fixture-personal", envToken: null };

beforeEach(() => {
  localStorage.clear();
  resetAccountStore();
  recordAccountCheck([listed(WORK), listed(PERSONAL, true), listed(SERVER, true)], 100);
});

describe("accounts Glyph knows", () => {
  it("remembers what a requested check listed, and assigns nothing", () => {
    const store = getAccountStore();
    expect(store.accounts.map((account) => `${account.host}/${account.login}`)).toEqual(["github.com/fixture-work", "github.com/fixture-personal", "ghe.example.invalid/fixture-work"]);
    expect(store.accounts[1]).toMatchObject({ inGh: true, seen: { active: true, state: "ok", storage: "keyring", at: 100 } });
    expect(store.assignments).toEqual([]);
    expect(store.defaults).toEqual([]);
    expect(store.checkedAt).toBe(100);
  });

  it("keeps an account gh no longer lists, marked, with its assignments", () => {
    assignAccount(APP, WORK, 1);
    recordAccountCheck([listed(PERSONAL, true)], 200);
    const work = getAccountStore().accounts.find((account) => account.login === "fixture-work" && account.host === "github.com");
    expect(work).toMatchObject({ inGh: false, seen: { at: 100 } });
    expect(getAccountStore().assignments).toHaveLength(1);
    recordAccountCheck([listed(WORK), listed(PERSONAL, true)], 300);
    expect(getAccountStore().accounts.find((account) => account.login === "fixture-work")).toMatchObject({ inGh: true, seen: { at: 300 } });
  });

  it("treats logins case-insensitively, as GitHub does", () => {
    recordAccountCheck([listed({ host: "github.com", login: "Fixture-Work" })], 200);
    expect(getAccountStore().accounts.filter((account) => account.host === "github.com" && account.login.toLowerCase() === "fixture-work")).toHaveLength(1);
  });

  it("labels an account, and clears the label when it is emptied", () => {
    setAccountLabel(WORK, "  Work\u202e\n ");
    expect(getAccountStore().accounts[0].label).toBe("Work");
    setAccountLabel(WORK, "   ");
    expect(getAccountStore().accounts[0]).not.toHaveProperty("label");
    setAccountLabel({ host: "github.com", login: "fixture-unknown" }, "Ghost");
    expect(getAccountStore().accounts.some((account) => account.label === "Ghost")).toBe(false);
    expect(cleanLabel("x".repeat(80))).toHaveLength(40);
  });

  it("forgets an account in Glyph only: its assignments go, others stay, and a check does not bring it back", () => {
    const other = key("/work/site/.git", "/work/site", "team", "site");
    assignAccount(APP, WORK, 1);
    assignAccount(other, PERSONAL, 2);
    setWorkspaceDefault("/work", "github.com", WORK, 3);
    expect(assignmentsUsing(WORK)).toEqual({ repositories: 1, workspaces: 1 });
    forgetAccount(WORK);
    const store = getAccountStore();
    expect(store.accounts.some((account) => account.host === "github.com" && account.login === "fixture-work")).toBe(false);
    expect(store.assignments.map((assignment) => assignment.repository)).toEqual(["/work/site/.git"]);
    expect(store.defaults).toEqual([]);
    // The same login on another host is another account.
    expect(store.accounts.some((account) => account.host === "ghe.example.invalid")).toBe(true);
    recordAccountCheck([listed(WORK), listed(PERSONAL, true)], 400);
    expect(getAccountStore().accounts.some((account) => account.host === "github.com" && account.login === "fixture-work")).toBe(false);
    restoreAccount(WORK);
    expect(getAccountStore().accounts.some((account) => account.host === "github.com" && account.login === "fixture-work")).toBe(true);
    expect(getAccountStore().removed).toEqual([]);
  });
});

describe("assignments", () => {
  it("assigns only an account Glyph knows, on the repository's own host", () => {
    expect(assignAccount(APP, { host: "github.com", login: "fixture-stranger" })).toBe(false);
    expect(assignAccount(APP, SERVER)).toBe(false);
    expect(getAccountStore().assignments).toEqual([]);
    expect(assignAccount(APP, WORK, 5)).toBe(true);
    expect(getAccountStore().assignments).toEqual([{ repository: "/work/app/.git", remote: "github.com/team/app", account: WORK, at: 5 }]);
  });

  it("refuses a new repository when every slot is taken, instead of dropping the oldest", () => {
    const repo = (index: number) => key(`/work/r${index}/.git`, `/work/r${index}`, "team", `r${index}`);
    for (let index = 0; index < MAX_ASSIGNMENTS; index++) expect(assignAccount(repo(index), WORK, index)).toBe(true);
    expect(assignmentsFull(repo(MAX_ASSIGNMENTS))).toBe(true);
    expect(assignAccount(repo(MAX_ASSIGNMENTS), WORK)).toBe(false);
    const store = getAccountStore();
    expect(store.assignments).toHaveLength(MAX_ASSIGNMENTS);
    expect(store.assignments[0].repository).toBe("/work/r0/.git");
    // A repository that has one can still change it, and removing one frees a slot.
    expect(assignmentsFull(repo(0))).toBe(false);
    expect(assignAccount(repo(0), PERSONAL)).toBe(true);
    expect(assignAccount(repo(1), null)).toBe(true);
    expect(assignAccount(repo(MAX_ASSIGNMENTS), WORK)).toBe(true);
    expect(getAccountStore().assignments).toHaveLength(MAX_ASSIGNMENTS);
  });

  it("changes one repository without touching another", () => {
    const other = key("/work/site/.git", "/work/site", "team", "site");
    assignAccount(APP, WORK, 1);
    assignAccount(other, WORK, 2);
    assignAccount(APP, PERSONAL, 3);
    expect(getAccountStore().assignments.map((assignment) => [assignment.repository, assignment.account.login])).toEqual([["/work/site/.git", "fixture-work"], ["/work/app/.git", "fixture-personal"]]);
    assignAccount(APP, null);
    expect(getAccountStore().assignments.map((assignment) => assignment.repository)).toEqual(["/work/site/.git"]);
  });

  it("keys a repository by its shared Git directory and its GitHub remote", () => {
    assignAccount(APP, WORK, 1);
    // Another worktree of the same repository: the same shared directory.
    expect(effectiveAccount(key("/work/app/.git", "/work/app-feature"), "github.com", ACTIVE)).toMatchObject({ account: WORK, source: "repository" });
    // Moved or re-cloned: another directory, so no match.
    expect(effectiveAccount(key("/elsewhere/app/.git", "/elsewhere/app"), "github.com", ACTIVE)).toMatchObject({ account: PERSONAL, source: "gh-active" });
    // The folder now holds another repository: the record stays but is not used.
    const replaced = effectiveAccount(key("/work/app/.git", "/work/app", "someone", "else"), "github.com", ACTIVE);
    expect(replaced).toMatchObject({ account: PERSONAL, source: "gh-active", stale: { remote: "github.com/team/app" } });
    expect(remoteKey({ host: "github.com", owner: "Team", name: "App" })).toBe("github.com/team/app");
  });

  it("falls back to the closest workspace default, then to gh's active account, said as such", () => {
    setWorkspaceDefault("/work", "github.com", WORK, 1);
    setWorkspaceDefault("/work/clients", "github.com", PERSONAL, 2);
    expect(effectiveAccount(APP, "github.com", ACTIVE)).toMatchObject({ account: WORK, source: "workspace", workspace: "/work" });
    expect(effectiveAccount(key("/work/clients/a/.git", "/work/clients/a"), "github.com", ACTIVE)).toMatchObject({ account: PERSONAL, workspace: "/work/clients" });
    // A folder that only starts with the same letters is not inside it.
    expect(effectiveAccount(key("/workshop/x/.git", "/workshop/x"), "github.com", ACTIVE)).toMatchObject({ source: "gh-active", account: PERSONAL });
    // A default for one host says nothing about another.
    expect(workspaceDefaultFor("/work/app", "ghe.example.invalid")).toBeNull();
    // The repository's own assignment wins.
    assignAccount(APP, PERSONAL, 3);
    expect(effectiveAccount(APP, "github.com", ACTIVE)).toMatchObject({ account: PERSONAL, source: "repository" });
    // An assignment on github.com is not used for another host.
    expect(effectiveAccount(APP, "ghe.example.invalid", { host: "ghe.example.invalid", login: "fixture-work", envToken: null })).toMatchObject({ source: "gh-active", account: SERVER });
  });

  it("names a token in the environment instead of gh's active account, and never a login it does not know", () => {
    expect(effectiveAccount(null, "github.com", { host: "github.com", login: "fixture-personal", envToken: "GH_TOKEN" })).toEqual({ host: "github.com", account: null, source: "gh-active", envToken: "GH_TOKEN" });
    expect(effectiveAccount(null, "github.com", null)).toEqual({ host: "github.com", account: null, source: "gh-active" });
    expect(effectiveAccount(null, "github.com", { host: "ghe.example.invalid", login: "fixture-work", envToken: null })).toEqual({ host: "github.com", account: null, source: "gh-active" });
  });

  it("says where the account comes from", () => {
    expect(accountSourceText({ host: "github.com", account: WORK, source: "repository" })).toBe("assigned to this repository");
    expect(accountSourceText({ host: "github.com", account: WORK, source: "workspace", workspace: "/work/clients" })).toBe("the default for clients");
    expect(accountSourceText({ host: "github.com", account: PERSONAL, source: "gh-active" })).toBe("gh’s active account, not assigned");
    expect(accountSourceText({ host: "github.com", account: null, source: "gh-active", envToken: "GH_TOKEN" })).toBe("gh uses GH_TOKEN from the environment Glyph started in");
  });
});

describe("storage", () => {
  it("persists, and reads back defensively", () => {
    assignAccount(APP, WORK, 1);
    setAccountLabel(WORK, "Work");
    const saved = localStorage.getItem(ACCOUNT_STORE_KEY);
    expect(saved).not.toBeNull();
    expect(saved).not.toMatch(/token|oauth/i);
    expect(parseAccountStore(saved)).toEqual(getAccountStore());
    for (const raw of [null, "", "not json", "[]", "42", JSON.stringify({ accounts: "x", assignments: {} })]) {
      expect(parseAccountStore(raw)).toMatchObject({ accounts: [], assignments: [], defaults: [], pendingSignIn: null });
    }
  });

  it("drops anything malformed, and caps every list", () => {
    const parsed = parseAccountStore(JSON.stringify({
      accounts: [
        { host: "GitHub.com", login: "fixture-a" }, { host: "github.com", login: "-bad" }, { host: "github.com", login: "fixture-b", label: "\u0007" },
        { host: "github.com", login: "fixture-b" }, ...Array.from({ length: 40 }, (_, index) => ({ host: "github.com", login: `fixture-${index}` })),
      ],
      assignments: [
        { repository: "/r/.git", remote: "github.com/team/app", account: { host: "github.com", login: "fixture-b" }, at: 1 },
        { repository: "/r/.git", remote: "github.com/team/app", account: { host: "github.com", login: "fixture-c" }, at: 2 },
        { repository: "relative\u0000", remote: "github.com/team/app", account: { host: "github.com", login: "fixture-b" } },
        { repository: "/s/.git", remote: "not a remote", account: { host: "github.com", login: "fixture-b" } },
      ],
      pendingSignIn: { host: "github.com", previous: "--user" },
    }));
    expect(parsed.accounts[0]).toMatchObject({ login: "fixture-b" });
    expect(parsed.accounts[0]).not.toHaveProperty("label");
    expect(parsed.accounts).toHaveLength(32);
    expect(parsed.assignments).toEqual([{ repository: "/r/.git", remote: "github.com/team/app", account: { host: "github.com", login: "fixture-c" }, at: 2 }]);
    expect(parsed.pendingSignIn).toEqual({ host: "github.com", previous: null, at: 0 });
  });

  it("follows a change made in another window", () => {
    const other = { ...getAccountStore(), assignments: [{ repository: "/work/app/.git", remote: "github.com/team/app", account: WORK, at: 9 }] };
    window.dispatchEvent(new StorageEvent("storage", { key: ACCOUNT_STORE_KEY, newValue: JSON.stringify(other) }));
    expect(getAccountStore().assignments).toHaveLength(1);
    window.dispatchEvent(new StorageEvent("storage", { key: "something.else", newValue: "{}" }));
    expect(getAccountStore().assignments).toHaveLength(1);
  });

  it("remembers a staged sign-in and the account that was active before it", () => {
    notePendingSignIn("github.com", "fixture-personal", 7);
    expect(getAccountStore().pendingSignIn).toEqual({ host: "github.com", previous: "fixture-personal", at: 7 });
    notePendingSignIn("not a host", "fixture-personal");
    expect(getAccountStore().pendingSignIn?.host).toBe("github.com");
    clearPendingSignIn();
    expect(getAccountStore().pendingSignIn).toBeNull();
  });
});
