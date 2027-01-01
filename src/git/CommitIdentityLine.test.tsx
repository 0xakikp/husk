// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ identity: vi.fn(), setAuthor: vi.fn(), cleaned: vi.fn(), remove: vi.fn() }));
vi.mock("./commitIdentity", async (importOriginal) => ({
  ...await importOriginal<typeof import("./commitIdentity")>(),
  readCommitIdentity: mock.identity, setRepositoryAuthor: mock.setAuthor, cleanedAddress: mock.cleaned, removeRemoteCredentials: mock.remove,
}));
import { CommitIdentityLine, addressText, signingText, sourceText, type IdentityRequest } from "./CommitIdentityLine";
import type { CommitIdentity } from "./commitIdentity";

const config = (scope: string, origin: string, key = "user.email") => ({ kind: "config", key, scope, origin }) as const;
const SET: CommitIdentity = { author: { status: "set", name: "Ada", email: "ada@example.invalid", nameSource: config("global", "/home/.gitconfig", "user.name"), emailSource: config("global", "/home/.gitconfig") }, signing: { on: false }, remotes: [] };
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>((yes) => { resolve = yes; }); return { promise, resolve }; };
let host: HTMLDivElement; let root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mock.identity.mockReset().mockImplementation(async () => SET); handled.mockReset();
  mock.setAuthor.mockReset().mockResolvedValue(undefined); mock.cleaned.mockReset().mockResolvedValue("https://example.invalid/org/repo.git"); mock.remove.mockReset().mockResolvedValue(undefined);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const handled = vi.fn();
const render = async (props: { repoRoot?: string; version?: number; disabled?: boolean; request?: IdentityRequest | null } = {}) => {
  await act(async () => root.render(<CommitIdentityLine repoRoot="/repo" version={0} disabled={false} request={null} onRequestHandled={handled} {...props} />));
};
const toggle = () => host.querySelector<HTMLButtonElement>(".git-identity-toggle")!;
/* The toggle's words; the chevron beside them is hidden from assistive technology. */
const line = () => toggle().querySelector(".git-identity-text")!.textContent;
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((node) => node.textContent?.trim() === label)!;
const click = async (label: string) => { const target = button(label); expect(target).toBeDefined(); await act(async () => target.click()); };
const type = async (label: string, value: string) => {
  const field = [...host.querySelectorAll("label")].find((node) => node.textContent?.startsWith(label))!.querySelector("input")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });
};
const details = () => host.querySelector('[role="region"][aria-label="Commit identity"]');

it("names each problem Git would hit, with a correction where Glyph can offer one", async () => {
  mock.identity.mockImplementation(async (): Promise<CommitIdentity> => ({
    author: { status: "missing" },
    signing: { on: true, format: "ssh", key: null, keySource: null, keyCommand: false },
    remotes: [
      { name: "origin", fetch: [{ host: "example.invalid", transport: "https", credentials: true }], push: [{ host: "example.invalid", transport: "https", credentials: true }], pushConfigured: false },
      { name: "mirror", fetch: [{ host: null, transport: "local", credentials: false }], push: [{ host: "example.invalid", transport: "https", credentials: true }], pushConfigured: true },
    ],
  }));
  await render();
  expect(line()).toBe("No commit author set");
  expect(toggle().querySelector(".git-identity-count")?.textContent).toBe("4 problems");
  expect(toggle().querySelector(".git-identity-chevron")?.getAttribute("aria-hidden")).toBe("true");
  expect(toggle().getAttribute("aria-expanded")).toBe("false");
  await act(async () => toggle().click());
  const text = details()!.textContent!;
  expect(text).toContain("Git will refuse to commit here until an author name and email are set in Git config.");
  expect(text).toContain("must be signed with an SSH key, but none is set");
  expect(text).toContain("origin’s address includes a password or token");
  expect(text).toContain("mirror’s push address includes a password or token");
  // origin pushes to its fetch address: one problem, not two.
  expect(text.match(/origin’s/g)).toHaveLength(1);
  expect(text).toContain("origin · example.invalid over HTTPS, with a password or token in the address");
  expect(text).toContain("mirror · a folder on this computer · push: example.invalid over HTTPS, with a password or token in the address");
  expect(button("Set an author for this repository…")).toBeDefined();
  expect([...host.querySelectorAll("button")].filter((node) => node.textContent === "Remove it from the address…")).toHaveLength(2);
});

it("sets an author for this repository after checking it, never offering a fallback address back", async () => {
  mock.identity.mockImplementation(async (): Promise<CommitIdentity> => ({ author: { status: "fallback", name: "Dev", email: "dev@host.invalid", nameSource: { kind: "fallback" }, emailSource: { kind: "fallback" } }, signing: { on: false }, remotes: [] }));
  await render();
  expect(toggle().textContent).toContain("Commits as Dev <dev@host.invalid> · not set in Git config");
  await act(async () => toggle().click()); await click("Set an author for this repository…");
  const fields = [...host.querySelectorAll<HTMLInputElement>(".git-identity-form input")];
  expect(fields.map((field) => field.value)).toEqual(["Dev", ""]); expect(document.activeElement).toBe(fields[0]);
  expect(fields.every((field) => field.getAttribute("autocorrect") === "off" && field.getAttribute("spellcheck") === "false")).toBe(true);
  await type("Email", "not-an-address"); await click("Save for this repository");
  expect(mock.setAuthor).not.toHaveBeenCalled(); expect(host.querySelector('.git-identity-form [role="alert"]')?.textContent).toMatch(/one @/);
  mock.identity.mockImplementation(async () => SET); const reads = mock.identity.mock.calls.length;
  await type("Email", "dev@example.invalid"); await click("Save for this repository");
  expect(mock.setAuthor).toHaveBeenCalledWith("/repo", "Dev", "dev@example.invalid");
  expect(host.querySelector(".git-identity-form")).toBeNull(); expect(mock.identity.mock.calls.length).toBe(reads + 1);
  // Set in Git config: the line names the author, and the address moves to its title and the details.
  expect(line()).toBe("Commits as Ada"); expect(toggle().title).toContain("Commits as Ada <ada@example.invalid>.");
  // A failed write is shown beside the form, which stays open.
  mock.identity.mockImplementation(async (): Promise<CommitIdentity> => ({ ...SET, author: { status: "missing" } }));
  await act(async () => toggle().click()); await act(async () => toggle().click());
  mock.setAuthor.mockRejectedValueOnce(new Error("could not lock config file"));
  await click("Set an author for this repository…"); await type("Name", "Ada"); await type("Email", "ada@example.invalid"); await click("Save for this repository");
  expect(host.querySelector('.git-identity-form [role="alert"]')?.textContent).toBe("could not lock config file");
});

it("removes a password or token from an address only after showing the address that will be saved", async () => {
  mock.identity.mockImplementation(async (): Promise<CommitIdentity> => ({ ...SET, remotes: [{ name: "origin", fetch: [{ host: "example.invalid", transport: "https", credentials: true }], push: [{ host: "example.invalid", transport: "https", credentials: true }], pushConfigured: false }] }));
  await render(); await act(async () => toggle().click()); await click("Remove it from the address…");
  expect(mock.cleaned).toHaveBeenCalledWith("/repo", "origin", false); expect(mock.remove).not.toHaveBeenCalled();
  const ask = host.querySelector<HTMLElement>(".git-identity-details [role='group']")!;
  expect(ask.textContent).toContain("It will be saved as https://example.invalid/org/repo.git"); expect(document.activeElement).toBe(ask);
  // Escape closes it in place and returns to the line.
  await act(async () => ask.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(host.querySelector(".git-identity-details [role='group']")).toBeNull(); expect(document.activeElement).toBe(toggle()); expect(details()).not.toBeNull();
  await click("Remove it from the address…");
  mock.identity.mockImplementation(async () => SET);
  await click("Remove password or token");
  expect(mock.remove).toHaveBeenCalledWith("/repo", "origin", false); expect(details()!.textContent).not.toContain("password or token");
  // An address Glyph cannot clean is left to the terminal.
  mock.identity.mockImplementation(async (): Promise<CommitIdentity> => ({ ...SET, remotes: [{ name: "origin", fetch: [{ host: "example.invalid", transport: "https", credentials: true }], push: [], pushConfigured: false }] }));
  await act(async () => toggle().click()); await act(async () => toggle().click());
  mock.cleaned.mockResolvedValueOnce(null); await click("Remove it from the address…");
  expect(host.querySelector(".git-identity-details [role='alert']")?.textContent).toContain("git remote set-url");
  expect(button("Remove password or token")).toBeUndefined();
});

it("reads again on opening and for another repository, never showing the previous one's author", async () => {
  await render(); expect(mock.identity).toHaveBeenCalledTimes(1);
  await act(async () => toggle().click()); expect(mock.identity).toHaveBeenCalledTimes(2);
  await act(async () => toggle().click()); expect(mock.identity).toHaveBeenCalledTimes(2);
  await render({ version: 1 }); expect(mock.identity).toHaveBeenCalledTimes(3);
  await act(async () => toggle().click());
  const pending = deferred<CommitIdentity>(); mock.identity.mockReturnValueOnce(pending.promise);
  await render({ repoRoot: "/other" });
  expect(mock.identity).toHaveBeenLastCalledWith("/other"); expect(line()).toBe("Reading the commit author…"); expect(details()).toBeNull();
  await act(async () => pending.resolve({ ...SET, author: { ...SET.author, name: "Other" } as CommitIdentity["author"] }));
  expect(toggle().textContent).toContain("Commits as Other");
});

it("spells out control characters, and describes sources, signing and transports in words", async () => {
  mock.identity.mockImplementation(async (): Promise<CommitIdentity> => ({ ...SET, author: { ...SET.author, name: "Ad\u202ea" } as CommitIdentity["author"] }));
  await render(); expect(toggle().textContent).toContain("Ad\\u202ea"); expect(toggle().textContent).not.toMatch(/[\u202a-\u202e]/);
  expect(sourceText(config("local", ".git/config"), "email")).toBe("this repository’s config (.git/config)");
  expect(sourceText({ kind: "environment" }, "email")).toBe("GIT_AUTHOR_EMAIL in the environment Glyph started with");
  expect(sourceText({ kind: "fallback" }, "email")).toBe("the EMAIL variable, or a guess from this computer’s user and host names");
  expect(sourceText({ kind: "fallback" }, "name")).toBe("your account name on this computer");
  expect(signingText({ on: false })).toBe("Not signed");
  expect(signingText({ on: true, format: "ssh", key: "/home/.ssh/id.pub", keySource: null, keyCommand: false })).toBe("Signed with SSH, key /home/.ssh/id.pub");
  expect(signingText({ on: true, format: "ssh", key: "key::ssh-ed25519 AAAAC3Nza", keySource: null, keyCommand: false })).toBe("Signed with SSH, a key written in config");
  expect(signingText({ on: true, format: "openpgp", key: null, keySource: null, keyCommand: false })).toBe("Signed with OpenPGP, default key");
  expect(addressText({ host: "github.com", transport: "ssh", credentials: false })).toBe("github.com over SSH");
  expect(addressText({ host: null, transport: "file", credentials: false })).toBe("a folder on this computer");
});

it("opens the details on request from the Command Center, reads again, and handles each request once", async () => {
  await render();
  expect(details()).toBeNull(); expect(mock.identity).toHaveBeenCalledTimes(1);
  await render({ request: "details" });
  expect(details()).not.toBeNull(); expect(toggle().getAttribute("aria-expanded")).toBe("true");
  // Read again on request: config may have changed in a terminal.
  expect(mock.identity).toHaveBeenCalledTimes(2);
  expect(handled).toHaveBeenCalledTimes(1);
  expect(host.querySelector(".git-identity-form")).toBeNull();
  // The owner cleared it; a remount without a request stays closed.
  await render({ request: null });
  await act(async () => root.unmount()); root = createRoot(host);
  await render({ request: null });
  expect(details()).toBeNull(); expect(handled).toHaveBeenCalledTimes(1);
  // A form request opens the details with the form.
  await render({ request: "form" });
  expect(details()).not.toBeNull(); expect(host.querySelector(".git-identity-form")).not.toBeNull();
  expect(handled).toHaveBeenCalledTimes(2);
});

/* PHASE10B §12: the GitHub account and how pushes sign in, apart from the
   author. Fixture accounts; the identities are given, not read. */
it("names the GitHub account and how pushes sign in, offers to change the author, and keeps the three apart", async () => {
  const { assignAccount, recordAccountCheck, resetAccountStore } = await import("../connections/accountAssignments");
  const { summarizeRemote } = await import("./commitIdentity");
  resetAccountStore();
  recordAccountCheck([{ host: "github.com", login: "fixture-work", active: false, state: "ok", storage: "keyring" }], 1);
  const key = { repository: "/repo/.git", root: "/repo", remote: { host: "github.com", owner: "team", name: "app" } };
  assignAccount(key, { host: "github.com", login: "fixture-work" }, 2);
  const reload = vi.fn();
  const identities = { root: "/repo", error: null, value: {
    repoRoot: "/repo", key, keyRemoteName: "origin", otherRemotes: false, active: [{ host: "github.com", login: "fixture-personal", envToken: null }],
    transport: { remote: "origin", address: summarizeRemote("https://github.com/team/app.git"), github: key.remote, more: 0, helpers: [{ kind: "gh" as const }], username: null, sshCommand: false },
  } };
  await act(async () => root.render(<CommitIdentityLine repoRoot="/repo" version={0} disabled={false} request={null} onRequestHandled={handled} identities={identities} onReloadIdentities={reload} />));
  await act(async () => toggle().click());
  expect(reload).toHaveBeenCalledTimes(1);
  const text = details()!.textContent;
  expect(text).toContain("GitHubfixture-workAssigned to this repository. Used for Glyph’s GitHub requests only.");
  expect(text).toContain("Pushes to origin (github.com) over HTTPS sign in as fixture-personal, gh’s active account, through gh’s Git credential helper.");
  expect(text).toContain("This push signs in as fixture-personal, gh’s active account, not as fixture-work (assigned to this repository).");
  await click("Change the author for this repository…");
  expect(host.querySelector('form[aria-label="Author for this repository"]')).not.toBeNull();
  expect(button("Change the author for this repository…")).toBeUndefined();
  resetAccountStore();
});
