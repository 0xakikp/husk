import { expect, it } from "vitest";
import { checkAuthor, gitBoolean, parseConfigEntries, parseIdent, signingWithoutKey, summarizeRemote, withoutCredentials } from "./commitIdentity";

it("reads Git's NUL-separated config listing, keeping scope, file and a value-less key", () => {
  const out = "global\0file:/home/.gitconfig\0user.name\nGlobal Person\0global\0file:/home/.gitconfig-work\0user.email\nwork@example.invalid\0local\0file:.git/config\0commit.gpgsign\0";
  expect(parseConfigEntries(out)).toEqual([
    { scope: "global", origin: "/home/.gitconfig", key: "user.name", value: "Global Person" },
    { scope: "global", origin: "/home/.gitconfig-work", key: "user.email", value: "work@example.invalid" },
    { scope: "local", origin: ".git/config", key: "commit.gpgsign", value: null },
  ]);
  // A value may hold a newline after the first; only the first separates the key.
  expect(parseConfigEntries("local\0file:.git/config\0user.name\nTwo\nLines\0")[0].value).toBe("Two\nLines");
  expect(parseConfigEntries("")).toEqual([]);
});

it("reads booleans as Git does", () => {
  const entry = (value: string | null) => ({ key: "commit.gpgsign", value, scope: "local", origin: ".git/config" });
  for (const value of [null, "true", "YES", "on", "1", "-2"]) expect(gitBoolean(entry(value))).toBe(true);
  for (const value of ["false", "no", "off", "0", "", "maybe"]) expect(gitBoolean(entry(value))).toBe(false);
  expect(gitBoolean(undefined)).toBe(false);
});

it("reads the author from git var's line", () => {
  expect(parseIdent("Ada Lovelace <ada@example.invalid> 1735689600 +0100\n")).toEqual({ name: "Ada Lovelace", email: "ada@example.invalid" });
  expect(parseIdent("A <b> c")).toBeNull();
});

it("reduces a remote address to host and transport, and flags a password or token without keeping it", () => {
  expect(summarizeRemote("https://github.com/org/repo.git")).toEqual({ host: "github.com", transport: "https", credentials: false });
  expect(summarizeRemote("https://user:secret@github.com/org/repo.git")).toEqual({ host: "github.com", transport: "https", credentials: true });
  expect(summarizeRemote("https://ghp_abcdef@github.com/org/repo.git").credentials).toBe(true);
  expect(summarizeRemote("https://github_pat_123@ghe.example.test:8443/org/repo").host).toBe("ghe.example.test");
  // A username alone is how many hosts and helpers pick an account.
  expect(summarizeRemote("https://octo-cat@github.com/org/repo.git").credentials).toBe(false);
  expect(summarizeRemote("git@github.com:org/repo.git")).toEqual({ host: "github.com", transport: "ssh", credentials: false });
  expect(summarizeRemote("ssh://git@ghe.example.test:2222/org/repo")).toEqual({ host: "ghe.example.test", transport: "ssh", credentials: false });
  expect(summarizeRemote("git://example.invalid/repo")).toMatchObject({ transport: "git" });
  expect(summarizeRemote("http://example.invalid/repo")).toMatchObject({ transport: "http" });
  expect(summarizeRemote("file:///srv/repo.git")).toEqual({ host: null, transport: "file", credentials: false });
  expect(summarizeRemote("/srv/repo.git")).toEqual({ host: null, transport: "local", credentials: false });
  expect(summarizeRemote("../sibling")).toMatchObject({ transport: "local" });
  expect(summarizeRemote("C:\\work\\repo")).toMatchObject({ transport: "local" });
  expect(summarizeRemote("https://[::1]:8080/repo").host).toBe("[::1]");
  expect(JSON.stringify(summarizeRemote("https://user:secret@github.com/org/repo.git"))).not.toContain("secret");
});

it("removes the user information from an address, and declines when it cannot", () => {
  expect(withoutCredentials("https://user:secret@github.com/org/repo.git")).toBe("https://github.com/org/repo.git");
  expect(withoutCredentials("https://ghp_abc@ghe.example.test:8443/org/repo")).toBe("https://ghe.example.test:8443/org/repo");
  expect(withoutCredentials("https://github.com/org/repo.git")).toBeNull();
  expect(withoutCredentials("git@github.com:org/repo.git")).toBeNull();
  // A query may carry a token of its own.
  expect(withoutCredentials("https://user:secret@example.invalid/repo?token=x")).toBeNull();
});

it("checks an author before it is written", () => {
  expect(checkAuthor("Ada", "ada@example.invalid")).toBeNull();
  expect(checkAuthor(" ", "ada@example.invalid")).toBe("Enter a name.");
  expect(checkAuthor("Ada", "")).toBe("Enter an email address.");
  expect(checkAuthor("Ada\nEvil", "ada@example.invalid")).toMatch(/line breaks/);
  expect(checkAuthor("Ada", "ada@example\u202e.invalid")).toMatch(/control characters/);
  expect(checkAuthor("Ada <x>", "ada@example.invalid")).toMatch(/< or >/);
  expect(checkAuthor("Ada", "ada @example.invalid")).toMatch(/spaces/);
  expect(checkAuthor("-Ada", "ada@example.invalid")).toMatch(/hyphen/);
  expect(checkAuthor("Ada", "ada.example.invalid")).toMatch(/one @/);
  expect(checkAuthor("A".repeat(201), "ada@example.invalid")).toMatch(/too long/);
});

it("states SSH signing without a key, and nothing else, as a failure", () => {
  expect(signingWithoutKey({ on: true, format: "ssh", key: null, keySource: null, keyCommand: false })).toBe(true);
  expect(signingWithoutKey({ on: true, format: "ssh", key: null, keySource: null, keyCommand: true })).toBe(false);
  expect(signingWithoutKey({ on: true, format: "ssh", key: "~/.ssh/id.pub", keySource: null, keyCommand: false })).toBe(false);
  // OpenPGP without a key uses the default key for the committer.
  expect(signingWithoutKey({ on: true, format: "openpgp", key: null, keySource: null, keyCommand: false })).toBe(false);
  expect(signingWithoutKey({ on: false })).toBe(false);
});
