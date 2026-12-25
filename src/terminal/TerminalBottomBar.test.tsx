// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fixtures = vi.hoisted(() => ({
  status: { state: "ready" } as { state: string }, logs: vi.fn(() => true), copy: vi.fn(), vitals: vi.fn(),
  isRepo: vi.fn(), statusFiles: vi.fn(), branch: vi.fn(), worktree: vi.fn(), send: vi.fn(), sourceControl: vi.fn(), contexts: vi.fn(),
  repositoryKey: vi.fn(), identities: vi.fn(),
}));
vi.mock("./registry", () => ({ getSessionStatus: () => fixtures.status, subscribeSessionStatus: () => () => {}, openTerminalLogs: fixtures.logs }));
vi.mock("../git/client", () => ({ isRepo: fixtures.isRepo, status: fixtures.statusFiles, branchState: fixtures.branch, worktreeLink: fixtures.worktree }));
// Mocked Git reads: the real wording and mismatch rules, no Git or gh runs.
vi.mock("../git/repositoryIdentities", async (importOriginal) => ({
  ...await importOriginal<typeof import("../git/repositoryIdentities")>(), readRepositoryKey: fixtures.repositoryKey, readRepositoryIdentities: fixtures.identities,
}));
const onMain = { branch: "main", detached: false, unborn: false, upstream: "origin/main", upstreamGone: false, ahead: 2, behind: 0 };
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: fixtures.copy }));
vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));
vi.mock("../toast", () => ({ toast: vi.fn() }));
vi.mock("./vitals/useSystemVitals", () => ({ useSystemVitals: (enabled: boolean) => fixtures.vitals(enabled) }));
vi.mock("./useTerminalContexts", () => ({ useTerminalContexts: (...args: unknown[]) => fixtures.contexts(...args) }));
// Test bar decisions independently from Radix positioning, checked in browser.
vi.mock("../components/ui/dropdown-menu", async () => {
  const React = await import("react");
  const Context = React.createContext({ open: false, onOpenChange: (_open: boolean) => {} });
  return {
    DropdownMenu: ({ children, open, onOpenChange }: any) => <Context.Provider value={{ open, onOpenChange }}>{children}</Context.Provider>,
    DropdownMenuTrigger: ({ children }: any) => { const c = React.useContext(Context); return React.cloneElement(children, { onClick: () => c.onOpenChange(!c.open) }); },
    DropdownMenuContent: ({ children, className, ref, onEscapeKeyDown, onPointerMoveCapture, "aria-label": label }: any) => React.useContext(Context).open ? <div ref={ref} role="menu" className={className} aria-label={label} onPointerMoveCapture={onPointerMoveCapture}
      onKeyDown={(event) => { if (event.key === "Escape") onEscapeKeyDown?.(event); }}>{children}</div> : null,
    DropdownMenuLabel: ({ children, ...props }: any) => <div {...props} data-slot="dropdown-menu-label">{children}</div>,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuItem: ({ children, onSelect, ...props }: any) => <button {...props} role="menuitem" onClick={onSelect}>{children}</button>,
    DropdownMenuCheckboxItem: ({ children, checked, onCheckedChange, onSelect: _onSelect, ...props }: any) => <button {...props} role="menuitemcheckbox" aria-checked={checked} onClick={() => onCheckedChange(!checked)}>{children}</button>,
    DropdownMenuRadioGroup: ({ children, value, onValueChange }: any) => <div role="group" data-value={value} onClick={(event: any) => { const v = event.target.closest("[data-radio-value]")?.getAttribute("data-radio-value"); if (v) onValueChange(v); }}>{children}</div>,
    DropdownMenuRadioItem: ({ children, value, onSelect: _onSelect, ...props }: any) => <button {...props} role="menuitemradio" data-radio-value={value}>{children}</button>,
  };
});
import { TerminalBottomBar } from "./TerminalBottomBar";
import { initializeTerminalStatus, observeTerminalStatusScope, observeTerminalStatusPrompt, startTerminalStatusCommand, completeTerminalStatusCommand, disposeTerminalStatus } from "./statusBarState";
import { updateStatusBarPreferences } from "./statusBarPreferences";
import { assignAccount, recordAccountCheck, resetAccountStore } from "../connections/accountAssignments";
import { takeCommitIdentityRequest } from "../git/identityRequests";
import { summarizeRemote } from "../git/commitIdentity";
let root: Root, host: HTMLDivElement;
function local(leaf: number, cwd = "/work/husk") {
  initializeTerminalStatus(leaf, `session-${leaf}`);
  observeTerminalStatusScope(leaf, { observedHost: null, isRemote: false, remoteTarget: null, cwd });
  observeTerminalStatusPrompt(leaf, true);
}
function remote(leaf: number, cwd?: string) {
  observeTerminalStatusScope(leaf, { observedHost: cwd ? "server" : undefined, isRemote: true, remoteTarget: "houseofaki", cwd, boundary: true });
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.clearAllMocks();
  fixtures.vitals.mockReturnValue(null);
  fixtures.contexts.mockReturnValue({ kubernetes: null, docker: null, kubernetesReason: null, dockerReason: null });
  fixtures.status = { state: "ready" }; fixtures.isRepo.mockResolvedValue(true); fixtures.statusFiles.mockResolvedValue([{}]);
  fixtures.branch.mockResolvedValue(onMain); fixtures.worktree.mockResolvedValue({ linked: false, commonDir: "/work/husk/.git" }); fixtures.copy.mockResolvedValue(undefined);
  updateStatusBarPreferences({ pinned: [], machineMetrics: false }); local(1); local(2, "/other");
  fixtures.repositoryKey.mockResolvedValue(null); resetAccountStore(); takeCommitIdentityRequest("/any");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); disposeTerminalStatus(1); disposeTerminalStatus(2); });
async function render(leafId: number | null = 1) { await act(async () => root.render(<TerminalBottomBar leafId={leafId} onSendToTerminal={fixtures.send} onOpenSourceControl={fixtures.sourceControl} />)); }
async function click(selector: string) { const button = host.querySelector<HTMLButtonElement>(selector)!; expect(button).not.toBeNull(); await act(async () => button.click()); }
async function search(value: string) {
  const input = host.querySelector<HTMLInputElement>('[aria-label="Search integrations"]')!;
  expect(input).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** The request the bar sends: every tool off unless named. */
function request(on: Partial<Record<"kubernetes" | "docker" | "aws" | "gcloud" | "terraform" | "azure" | "oci" | "python", boolean>>) {
  return { kubernetes: false, docker: false, aws: false, gcloud: false, terraform: false, azure: false, oci: false, python: false, ...on };
}

it("stages quoted paths from a drop and rejects control characters in the entire batch", async () => {
  await render();
  const drop = async (...names: string[]) => {
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { files: names.map(name => ({ name })) } });
    await act(async () => { host.querySelector(".terminal-status")!.dispatchEvent(event); });
  };
  await drop("project notes.md", "build;test");
  expect(fixtures.send).toHaveBeenCalledExactlyOnceWith("'project notes.md' 'build;test'");
  await drop("good", "bad\nname");
  await drop("bad\rname");
  await drop("bad\x1bname");
  expect(fixtures.send).toHaveBeenCalledOnce();
});

it("preserves search focus against menu hover without blocking result clicks", async () => {
  await render(); await click(".terminal-status__more"); await click(".terminal-status-menu__add");
  const input = host.querySelector<HTMLInputElement>('[aria-label="Search integrations"]')!;
  input.focus();
  const row = host.querySelector<HTMLElement>('[data-catalog-tool="oci"]')!;
  const hover = new PointerEvent("pointermove", { bubbles: true, cancelable: true, pointerType: "mouse" });
  row.dispatchEvent(hover);
  expect(hover.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(input);
  await click('[data-catalog-tool="oci"]');
  expect(row.getAttribute("aria-checked")).toBe("true");
  row.focus();
  const navigationHover = new PointerEvent("pointermove", { bubbles: true, cancelable: true, pointerType: "mouse" });
  row.dispatchEvent(navigationHover);
  expect(navigationHover.defaultPrevented).toBe(false);
});

it("shows local prompt, folder and Git without unrelated installed tools", async () => {
  await render(); expect(host.textContent).toContain("Ready"); expect(host.textContent).toContain("Local");
  expect(host.textContent).toContain("husk"); expect(host.textContent).toContain("main"); expect(host.textContent).toContain("1 change"); expect(host.textContent).not.toContain("1 changes");
  expect(host.querySelectorAll(".terminal-status__tool")).toHaveLength(0);
  expect(fixtures.isRepo).toHaveBeenCalledWith("/work/husk"); expect(fixtures.vitals).toHaveBeenLastCalledWith(false);
});
it("words the branch, changes and upstream as Source Control does, from the last fetch", async () => {
  await render();
  const git = host.querySelector(".terminal-status__git")!;
  expect(git.textContent).toBe("⑂ main1 change↑2");
  expect(git.getAttribute("title")).toBe("main · 1 change · origin/main · ↑2 ↓0 as of the last fetch · Open Source Control");
  await click(".terminal-status__more");
  const item = host.querySelector('[aria-label="Open Source Control"]')!;
  expect([...item.querySelectorAll("span")].map((node) => node.textContent)).toEqual(["main", "1 change", "↑2 ↓0"]);
  expect(host.textContent).not.toContain("Linked worktree");
});
it("names a detached HEAD by its hash and a missing upstream instead of showing 0 ahead, 0 behind", async () => {
  fixtures.branch.mockResolvedValue({ ...onMain, branch: "1a2b3c4d", detached: true, upstream: null, ahead: 0, behind: 0 }); fixtures.statusFiles.mockResolvedValue([]);
  await render();
  const git = host.querySelector(".terminal-status__git")!;
  expect(git.textContent).toBe("⑂ Detached at 1a2b3c4d");
  expect(git.getAttribute("title")).toBe("Detached at 1a2b3c4d · No changes · No upstream · Open Source Control");
  await click(".terminal-status__more");
  expect([...host.querySelector('[aria-label="Open Source Control"]')!.querySelectorAll("span")].map((node) => node.textContent)).toEqual(["Detached at 1a2b3c4d", "No changes", "No upstream"]);
});
it("says when the folder is a linked worktree, read once per folder rather than on every refresh", async () => {
  fixtures.worktree.mockResolvedValue({ linked: true, commonDir: "/work/app/.git" });
  await render();
  expect(host.querySelector(".terminal-status__git")?.getAttribute("title")).toContain(" · Linked worktree · Open Source Control");
  await click(".terminal-status__more"); expect(host.textContent).toContain("Linked worktree of /work/app");
  await act(async () => { startTerminalStatusCommand(1, "git status", 1000); completeTerminalStatusCommand(1, 0, 2000); });
  await act(async () => {});
  expect(fixtures.branch.mock.calls.length).toBeGreaterThan(1); expect(fixtures.worktree).toHaveBeenCalledTimes(1);
  // A failed read is no claim either way.
  fixtures.worktree.mockRejectedValue(new Error("not a worktree")); await act(async () => local(1, "/work/elsewhere")); await act(async () => {});
  expect(host.querySelector(".terminal-status__git")?.getAttribute("title")).not.toContain("Linked worktree");
});
it("keeps the flat terminal footer identifiable and both Source Control actions wired", async () => {
  await render();
  const bar = host.querySelector('[aria-label="Focused terminal status"]');
  expect(bar?.getAttribute("role")).toBe("group");
  expect(bar?.className).toBe("terminal-status");
  await click(".terminal-status__git");
  expect(fixtures.sourceControl).toHaveBeenCalledTimes(1);
  await click(".terminal-status__more");
  await click('[aria-label="Open Source Control"]');
  expect(fixtures.sourceControl).toHaveBeenCalledTimes(2);
  expect(fixtures.send).not.toHaveBeenCalled();
});

/* The GitHub account for the terminal's repository (PHASE10B §12). Fixture
   accounts and mocked Git reads only: nothing runs gh or contacts GitHub. */
const KEY = { repository: "/work/husk/.git", root: "/work/husk", remote: { host: "github.com", owner: "team", name: "app" } };
const WORK = { host: "github.com", login: "fixture-work" };
const identitiesFor = (login: string | null = "fixture-personal") => ({
  repoRoot: "/work/husk", key: KEY, keyRemoteName: "origin", otherRemotes: false,
  transport: { remote: "origin", address: summarizeRemote("https://github.com/team/app.git"), github: KEY.remote, more: 0, helpers: [{ kind: "gh" as const }], username: null, sshCommand: false },
  active: [{ host: "github.com", login, envToken: null }],
});
const knowAccounts = () => recordAccountCheck([{ ...WORK, active: false, state: "ok", storage: "keyring" }, { host: "github.com", login: "fixture-personal", active: true, state: "ok", storage: "keyring" }], 1);
const githubRow = () => host.querySelector<HTMLButtonElement>(".terminal-status-menu__github");
it("names the GitHub account for the terminal’s repository when the menu opens, and asks Source Control to choose it for that repository", async () => {
  knowAccounts(); fixtures.repositoryKey.mockResolvedValue(KEY); fixtures.identities.mockResolvedValue(identitiesFor());
  await render();
  // The bar's own refresh never reads it.
  expect(fixtures.repositoryKey).not.toHaveBeenCalled(); expect(fixtures.identities).not.toHaveBeenCalled();
  await click(".terminal-status__more");
  expect(fixtures.repositoryKey).toHaveBeenCalledExactlyOnceWith("/work/husk"); expect(fixtures.identities).toHaveBeenCalledExactlyOnceWith("/work/husk");
  expect(githubRow()?.textContent).toBe("GitHub as fixture-personalgh’s active account, not assigned");
  // Assigned elsewhere in Glyph: the row follows, and says the push signs in as gh's active account.
  await act(async () => { assignAccount(KEY, WORK); });
  expect(githubRow()?.textContent).toBe("GitHub as fixture-workassigned · pushes as fixture-personal");
  expect(githubRow()?.getAttribute("aria-label")).toBe("GitHub account for team/app: fixture-work, assigned; pushes sign in as fixture-personal. Choose it in Source Control");
  expect(githubRow()?.getAttribute("title")).toBe("Glyph’s GitHub requests for team/app use fixture-work (assigned). Pushes sign in as fixture-personal. Choose the account in Source Control.");
  await act(async () => githubRow()!.click());
  expect(fixtures.sourceControl).toHaveBeenCalledOnce();
  // The request names this repository, so Source Control opens nothing for another.
  expect(takeCommitIdentityRequest("/work/husk")).toEqual({ kind: "account", root: "/work/husk" });
  expect(fixtures.send).not.toHaveBeenCalled();
  // Read again each time the menu opens.
  await click(".terminal-status__more"); await click(".terminal-status__more");
  expect(fixtures.repositoryKey).toHaveBeenCalledTimes(2);
});
it("shows no GitHub row without a GitHub remote or when the read fails, and never reads for a remote terminal", async () => {
  await render(); await click(".terminal-status__more");
  expect(fixtures.repositoryKey).toHaveBeenCalledWith("/work/husk"); expect(fixtures.identities).not.toHaveBeenCalled();
  expect(host.querySelector('[aria-label="Open Source Control"]')).not.toBeNull(); expect(githubRow()).toBeNull();
  fixtures.repositoryKey.mockResolvedValue(KEY); fixtures.identities.mockRejectedValue(new Error("fatal: bad config line 3"));
  await click(".terminal-status__more"); await click(".terminal-status__more");
  expect(githubRow()).toBeNull(); expect(host.textContent).not.toContain("bad config");
  // gh's active account unknown: said so, never guessed.
  fixtures.identities.mockResolvedValue(identitiesFor(null));
  await click(".terminal-status__more"); await click(".terminal-status__more");
  expect(githubRow()?.textContent).toBe("GitHub as gh’s active accountnot assigned");
  await click(".terminal-status__more");
  const reads = fixtures.repositoryKey.mock.calls.length;
  remote(1, "/work/husk"); await render(); await click(".terminal-status__more");
  expect(githubRow()).toBeNull(); expect(fixtures.repositoryKey).toHaveBeenCalledTimes(reads);
});
it("does not treat remote paths as local Git paths, even when they match a local folder", async () => {
  remote(1, "/work/husk"); await render(); expect(host.textContent).toContain("Remote: server");
  expect(host.querySelector(".terminal-status__git")).toBeNull(); expect(fixtures.isRepo).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("Local"); expect(fixtures.send).not.toHaveBeenCalled();
});
it("immediately drops local cwd/Git when entering SSH before remote metadata arrives", async () => {
  await render(); expect(host.querySelector(".terminal-status__git")).not.toBeNull();
  await act(async () => remote(1)); expect(host.textContent).toContain("Remote: houseofaki");
  expect(host.querySelector(".terminal-status__directory, .terminal-status__git")).toBeNull();
  await click(".terminal-status__more"); expect(host.textContent).toContain("Remote folder not reported");
});
it("keeps unknown provenance unknown without issuing local Git reads", async () => {
  initializeTerminalStatus(1, "new-session"); await render(); expect(host.textContent).toContain("Scope unverified");
  expect(host.textContent).toContain("Shell open"); expect(fixtures.isRepo).not.toHaveBeenCalled();
  expect(host.querySelector(".terminal-status__directory")).toBeNull();
});
it("does not leak a command, failure, duration or open menu into another pane", async () => {
  startTerminalStatusCommand(1, "some-command", 1000); completeTerminalStatusCommand(1, 128, 6000); await render();
  expect(host.textContent).toContain("Failed (128)"); expect(host.textContent).toContain("5s"); await click(".terminal-status__more");
  await render(2); expect(host.textContent).toContain("Ready"); expect(host.textContent).not.toContain("some-command");
  expect(host.textContent).not.toContain("5s"); expect(host.querySelector('[role="menu"]')).toBeNull();
  await render(1); expect(host.textContent).toContain("Failed (128)");
});
it("stays neutral while the pane's failure notification shows the failure", async () => {
  const { recordFailure, clearFailure } = await import("./failureStore");
  startTerminalStatusCommand(1, "pnpm test", 1000); completeTerminalStatusCommand(1, 1, 3000);
  recordFailure(1, { command: "pnpm test", output: "failed", exitCode: 1, cwd: "/p", terminalScope: { token: "t", ptyId: 1, cwd: "/p", isRemote: false, host: null } });
  await render();
  expect(host.textContent).not.toContain("Failed (1)"); expect(host.textContent).not.toContain("pnpm test");
  await act(async () => clearFailure(1));
  expect(host.textContent).toContain("Failed (1)");
});
it("ignores late Git responses from the previous terminal scope", async () => {
  let resolveBranch!: (state: typeof onMain) => void;
  fixtures.branch.mockReturnValue(new Promise((resolve) => { resolveBranch = resolve; }));
  await render(); await act(async () => remote(1)); await act(async () => resolveBranch({ ...onMain, branch: "stale-local-branch" }));
  expect(host.textContent).not.toContain("stale-local-branch"); expect(host.querySelector(".terminal-status__git")).toBeNull();
});
it("shows a meaningful target only while its command is running, with last details in the menu", async () => {
  startTerminalStatusCommand(1, "kubectl --context staging get pods", Date.now()); await render();
  expect(host.querySelectorAll(".terminal-status__tool")).toHaveLength(1);
  const tool = host.querySelector<HTMLSpanElement>('.terminal-status__tool[data-tool="kubernetes"]')!;
  expect(tool.querySelector(".terminal-status__override")?.textContent).toBe("staging");
  expect(tool.getAttribute("aria-label")).toContain("Kubernetes");
  expect(tool.getAttribute("aria-label")).toContain("staging"); expect(tool.getAttribute("aria-label")).toContain("not necessarily the next one");
  expect(tool.tagName).toBe("SPAN");
  await act(async () => { completeTerminalStatusCommand(1, 0, Date.now()); observeTerminalStatusPrompt(1, true); });
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[aria-label="Pin Kubernetes"]')?.textContent).toContain("Last context: staging");
  await act(async () => startTerminalStatusCommand(1, "ls", Date.now())); expect(host.querySelector(".terminal-status__tool")).toBeNull();
});
it("keeps unresolved pins in the menu without placeholder information or buttons", async () => {
  await render(); await click(".terminal-status__more");
  expect(host.textContent).toContain("Tools appear as you use them here");
  expect(host.querySelector('[aria-label="Pin Docker"]')).toBeNull();
  await click(".terminal-status-menu__add");
  const pin = host.querySelector<HTMLButtonElement>('[aria-label="Pin Docker"]')!;
  await act(async () => pin.click()); expect(pin.getAttribute("title")).toContain("does not install, connect to or run");
  await click(".terminal-status-menu__back");
  expect(host.querySelector('[aria-label="Pin Docker"]')?.textContent).toContain("Not observed here");
  expect(host.querySelector('.terminal-status__tool[data-tool="docker"]')).toBeNull();
  expect(host.querySelector('.terminal-status__tool-overflow')).toBeNull();
  await render(2); expect(host.querySelector('.terminal-status__tool[data-tool="docker"]')).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[aria-label="Pin Docker"]')?.getAttribute("aria-checked")).toBe("true");
  expect(host.querySelector('[role="menuitemcheckbox"]')?.getAttribute("aria-label")).toBe("Pin Docker");
  expect(host.querySelector('.terminal-status__tools button')).toBeNull();
  expect(fixtures.send).not.toHaveBeenCalled(); expect(localStorage.getItem("husk.terminal.statusbar.v1")).not.toContain("houseofaki");
});
it("starts machine metrics only on explicit display and clearly labels the computer", async () => {
  remote(1); await render(); expect(fixtures.vitals).toHaveBeenLastCalledWith(false);
  await click(".terminal-status__more"); expect(fixtures.vitals).toHaveBeenLastCalledWith(true);
  expect(host.textContent).toContain("This computer"); expect(host.textContent).toContain("not the remote host");
  await click(".terminal-status__more"); expect(fixtures.vitals).toHaveBeenLastCalledWith(false);
});
it("opens logs for the displayed leaf and copies only the observed directory", async () => {
  await render(2); await click(".terminal-status__state"); expect(fixtures.logs).toHaveBeenCalledWith(2);
  await click(".terminal-status__directory"); expect(fixtures.copy).toHaveBeenCalledWith("/other"); expect(fixtures.send).not.toHaveBeenCalled();
});
it("shows real connection errors instead of Ready", async () => {
  fixtures.status = { state: "disconnected" }; await render(); expect(host.textContent).toContain("Disconnected");
  expect(host.textContent).not.toContain("Ready"); expect(fixtures.isRepo).not.toHaveBeenCalled();
});
it("reports an observed command start even when its command text is unavailable", async () => {
  startTerminalStatusCommand(1, "", Date.now()); await render();
  expect(host.textContent).toContain("Running"); expect(fixtures.isRepo).not.toHaveBeenCalled();
});
it("does not expose sensitive command arguments in visible labels or tooltips", async () => {
  startTerminalStatusCommand(1, "aws --profile prod configure --password super-secret", Date.now()); await render();
  expect(host.innerHTML).not.toContain("super-secret"); expect(host.innerHTML).not.toContain("Current command profile: prod");
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
});
it("shows explicitly selected Azure subscriptions without claiming a verified connection", async () => {
  startTerminalStatusCommand(1, "az account show --subscription private-subscription", Date.now()); await render();
  expect(host.querySelector('.terminal-status__tool[data-tool="azure"] .terminal-status__override')?.textContent).toBe("private-subscription");
  await click(".terminal-status__more");
  expect(host.querySelector('[aria-label="Pin Azure"]')?.textContent).toContain("Current subscription: private-subscription");
  expect(host.querySelector('[aria-label="Pin Azure"]')?.getAttribute("title")).toContain("not a verified connection target");
  await render(2); expect(host.querySelector('[data-tool="cli:az"]')).toBeNull();
  expect(host.innerHTML).not.toContain("private-subscription");
  expect(fixtures.send).not.toHaveBeenCalled();
});
it("pins a directly used custom CLI across panes without persisting its arguments", async () => {
  startTerminalStatusCommand(1, "env MODE=check /opt/bin/teamctl status --target internal-cluster", Date.now()); await render();
  await click(".terminal-status__more"); await click('[aria-label="Pin teamctl"]');
  expect(localStorage.getItem("husk.terminal.statusbar.v1")).toContain("cli:teamctl");
  expect(localStorage.getItem("husk.terminal.statusbar.v1")).not.toMatch(/internal-cluster|MODE|\/opt/);
  expect(host.querySelector('.terminal-status__tool[data-tool="cli:teamctl"]')).toBeNull();
  expect(host.querySelector('[aria-label="Pin teamctl"]')?.getAttribute("title")).toContain("Current command activity");
  await render(2); expect(host.querySelector('.terminal-status__tool[data-tool="cli:teamctl"]')).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[aria-label="Pin teamctl"]')?.textContent).toContain("Not observed here");
  await click('[aria-label="Pin teamctl"]'); expect(host.querySelector('[aria-label="Pin teamctl"]')).toBeNull();
});
it("does not add generic tools from a redacted command to the menu", async () => {
  startTerminalStatusCommand(1, "custom-client --password secret-value", Date.now()); await render();
  await click(".terminal-status__more");
  expect(host.querySelector('[aria-label="Pin custom-client"]')).toBeNull();
  expect(host.innerHTML).not.toContain("secret-value");
});
it("renders MiB native memory measurements as GiB, not thousands of GB", async () => {
  fixtures.vitals.mockReturnValue({ cpu_percent: 22, mem_used_mb: 22528, mem_total_mb: 32768 });
  await render(); await click(".terminal-status__more");
  expect(host.querySelector(".terminal-status-menu__metrics")?.getAttribute("aria-label")).toBe("CPU 22% · RAM 22.0 / 32.0 GiB");
  expect(host.querySelector(".terminal-status-menu__metrics")?.textContent).toContain("22.0 / 32.0 GiB");
});
it("keeps unresolved pinned tools out of the bar at idle and during activity-only commands", async () => {
  updateStatusBarPreferences({ pinned: ["kubernetes", "docker", "aws", "terraform", "cli:az"], machineMetrics: false });
  await render(); expect(host.querySelectorAll(".terminal-status__tool")).toHaveLength(0);
  expect(host.querySelector(".terminal-status__tool-overflow")).toBeNull();
  for (const command of ["kubectl get pods", "docker ps", "aws sts get-caller-identity", "terraform plan", "az account show"]) {
    await act(async () => startTerminalStatusCommand(1, command, Date.now()));
    expect(host.querySelector(".terminal-status__tools")).toBeNull();
  }
  expect(fixtures.send).not.toHaveBeenCalled();
});
it.each([
  ["aws --profile dev sts get-caller-identity", "dev"],
  ["AWS_PROFILE=dev aws sts get-caller-identity", "dev"],
  ["DOCKER_CONTEXT=staging docker ps", "staging"],
  ["TF_WORKSPACE=stage terraform plan", "stage"],
  ["helm --kube-context dev list", "dev"],
])("shows explicit values without inventing flag provenance for %s", async (command, label) => {
  startTerminalStatusCommand(1, command, Date.now()); await render();
  expect(host.querySelector(".terminal-status__tool .terminal-status__override")?.textContent).toBe(label);
  expect(fixtures.send).not.toHaveBeenCalled();
});
it.each([
  "kubectl --context prod get pods && kubectl --context staging get svc",
  "kubectl --context prod get pods && kubectl get svc",
  "kubectl get pods && kubectl --context prod get svc",
])("does not claim a single target for mixed command overrides: %s", async (command) => {
  startTerminalStatusCommand(1, command, Date.now()); await render();
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
  await click(".terminal-status__more"); expect(host.textContent).toContain("Mixed / unknown targets");
});
it("shows one badge for repeated consistent overrides in a compound command", async () => {
  startTerminalStatusCommand(1, "kubectl --context dev get pods && kubectl --context dev get svc", Date.now()); await render();
  expect(host.querySelectorAll(".terminal-status__tool")).toHaveLength(1);
  expect(host.querySelector(".terminal-status__tool .terminal-status__override")?.textContent).toBe("dev");
});
it("does not keep a target badge when disconnected even if its command was running", async () => {
  startTerminalStatusCommand(1, "aws --profile prod sts get-caller-identity", Date.now());
  fixtures.status = { state: "disconnected" }; await render();
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
});
it("does not derive tool values beyond the command redaction limit", async () => {
  startTerminalStatusCommand(1, `echo ${"a".repeat(480)}; aws --profile hidden-value --password secret-value sts get-caller-identity`, Date.now()); await render();
  await click(".terminal-status__more");
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
  expect(host.innerHTML).not.toMatch(/hidden-value|secret-value/);
});

it("does not populate an unused terminal with a fixed four-tool list", async () => {
  await render(); await click(".terminal-status__more");
  expect(host.textContent).toContain("Observed here");
  expect(host.textContent).toContain("Tools appear as you use them here");
  for (const label of ["Kubernetes", "Docker", "AWS", "Terraform"]) {
    expect(host.querySelector(`[aria-label="Pin ${label}"]`)).toBeNull();
  }
  expect(host.textContent).not.toContain("Unverified");
});

it("keeps only names from earlier activity and clears them when terminal scope changes", async () => {
  startTerminalStatusCommand(1, "oci --profile dev --region us-ashburn-1 compute instance list", Date.now());
  completeTerminalStatusCommand(1, 0, Date.now());
  startTerminalStatusCommand(1, "teamctl list --target internal-cluster", Date.now());
  completeTerminalStatusCommand(1, 0, Date.now());
  startTerminalStatusCommand(1, "ls", Date.now());
  await render(); await click(".terminal-status__more");
  expect(host.querySelector('[aria-label="Pin Oracle Cloud"]')?.textContent).toContain("Earlier activity");
  expect(host.querySelector('[aria-label="Pin teamctl"]')?.textContent).toContain("Earlier activity");
  expect(host.innerHTML).not.toMatch(/us-ashburn-1|internal-cluster|profile: dev/);
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
  await act(async () => remote(1));
  expect(host.querySelector('[role="menu"]')).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[aria-label="Pin Oracle Cloud"]')).toBeNull();
  expect(host.querySelector('[aria-label="Pin teamctl"]')).toBeNull();
});

it("lists pinned tools once and keeps observed generic tools separate", async () => {
  updateStatusBarPreferences({ pinned: ["cli:az"], machineMetrics: false });
  startTerminalStatusCommand(1, "az account show && pnpm test", Date.now());
  await render(); await click(".terminal-status__more");
  expect(host.textContent).toContain("Pinned"); expect(host.textContent).toContain("Observed here");
  expect(host.querySelectorAll('[aria-label="Pin Azure"]')).toHaveLength(1);
  expect(host.querySelector('[aria-label="Pin Azure"]')?.getAttribute("aria-checked")).toBe("true");
  expect(host.querySelector('[aria-label="Pin pnpm"]')?.textContent).toContain("Current command · activity only");
  expect(host.querySelectorAll(".terminal-status__tool")).toHaveLength(0);
});

it("searches the catalog by executable and category while retaining selected pins", async () => {
  await render(); await click(".terminal-status__more"); await click(".terminal-status-menu__add");
  expect(document.activeElement).toBe(host.querySelector('[aria-label="Search integrations"]'));
  await search("oci");
  expect(host.querySelector('[data-catalog-tool="oci"]')).not.toBeNull();
  expect(host.querySelector('[data-catalog-tool="docker"]')).toBeNull();
  await click('[aria-label="Pin Oracle Cloud"]');
  expect(host.querySelector('[aria-label="Pin Oracle Cloud"]')?.getAttribute("aria-checked")).toBe("true");
  await search("cloud");
  for (const id of ["oci", "aws", "azure", "gcloud"]) expect(host.querySelector(`[data-catalog-tool="${id}"]`)).not.toBeNull();
  expect(host.querySelector('[data-catalog-tool="docker"]')).toBeNull();
  expect(host.querySelector('[aria-label="Pin Oracle Cloud"]')?.getAttribute("aria-checked")).toBe("true");
  await click(".terminal-status-menu__back");
  expect(host.querySelector('[aria-label="Pin Oracle Cloud"]')?.textContent).toContain("Not observed here");
  expect(host.querySelector('.terminal-status__tool[data-tool="oci"]')).toBeNull();
  expect(fixtures.send).not.toHaveBeenCalled();
  expect(fixtures.isRepo).toHaveBeenCalledTimes(1);
});

it("shows a useful empty search and restores the catalog after clearing it", async () => {
  await render(); await click(".terminal-status__more"); await click(".terminal-status-menu__add");
  await search("no-such-integration-123");
  expect(host.querySelector('[role="status"]')?.textContent).toContain("No matching integrations");
  expect(host.querySelectorAll("[data-catalog-tool]")).toHaveLength(0);
  await search("orb");
  expect(host.querySelector('[data-catalog-tool="orbstack"]')).not.toBeNull();
  expect(host.querySelector('[role="status"]')).toBeNull();
  await search(""); expect(host.querySelectorAll("[data-catalog-tool]").length).toBeGreaterThan(10);
});

it("keeps search typing out of menu typeahead and supports arrows and Escape", async () => {
  await render(); await click(".terminal-status__more"); await click(".terminal-status-menu__add");
  const input = host.querySelector<HTMLInputElement>('[aria-label="Search integrations"]')!;
  const bubbled = vi.fn();
  document.addEventListener("keydown", bubbled);
  try {
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "o", bubbles: true, cancelable: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    });
    expect(bubbled).not.toHaveBeenCalled();
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(host.querySelector("[data-catalog-tool]"));
    await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(input);
    await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(host.querySelector('[aria-label="Search integrations"]')).toBeNull();
    expect(host.querySelector('[role="menu"]')?.getAttribute("aria-label")).toBe("Terminal environment");
  } finally { document.removeEventListener("keydown", bubbled); }
});

it("shows all explicit cloud targets without a fixed two-tool cap", async () => {
  startTerminalStatusCommand(1, "oci --profile dev --region us-ashburn-1 compute instance list && az account show --subscription team && gcloud --project sample projects list", Date.now());
  await render();
  expect(host.querySelectorAll(".terminal-status__tool")).toHaveLength(3);
  const oracle = host.querySelector<HTMLSpanElement>('.terminal-status__tool[data-tool="oci"]')!;
  expect(oracle.querySelector(".terminal-status__override")?.textContent).toBe("dev / us-ashburn-1"); expect(oracle.getAttribute("aria-label")).toContain("region: us-ashburn-1");
  expect(host.querySelector(".terminal-status__tool-overflow")).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[aria-label="Pin Oracle Cloud"]')?.textContent).toContain("profile: dev · region: us-ashburn-1");
  expect(host.querySelector('[aria-label="Pin Google Cloud"]')?.textContent).toContain("project: sample");
  expect(fixtures.send).not.toHaveBeenCalled();
});

it("does not infer a coherent cloud target when secondary fields differ", async () => {
  startTerminalStatusCommand(1, "oci --profile dev --region us-ashburn-1 compute instance list && oci --profile dev --region us-phoenix-1 compute instance list", Date.now());
  await render(); expect(host.querySelector(".terminal-status__tools")).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[aria-label="Pin Oracle Cloud"]')?.textContent).toContain("Mixed / unknown targets");
});

it.each([
  ["orb -m dev uname", "OrbStack", "machine: dev"],
  ["podman --connection work ps", "Podman", "connection: work"],
  ["colima --profile dev status", "Colima", "profile: dev"],
])("renders command-selected container details for %s without account probes", async (command, label, expected) => {
  startTerminalStatusCommand(1, command, Date.now()); await render();
  expect(host.querySelector(".terminal-status__tool .terminal-status__override")?.textContent).toBe(expected.split(": ")[1]);
  await click(".terminal-status__more");
  expect(host.querySelector(`[aria-label="Pin ${label}"]`)?.textContent).toContain(expected);
  expect(fixtures.send).not.toHaveBeenCalled(); expect(fixtures.isRepo).not.toHaveBeenCalled();
});

it("groups terminal actions, integrations and local metrics into distinct sections", async () => {
  await render(); await click(".terminal-status__more");
  const menu = host.querySelector('[role="menu"]')!;
  const actions = menu.querySelector(".terminal-status-menu__actions")!;
  const integrations = menu.querySelector(".terminal-status-menu__integrations")!;
  const machine = menu.querySelector(".terminal-status-menu__machine")!;
  expect(actions).not.toBeNull(); expect(integrations).not.toBeNull(); expect(machine).not.toBeNull();
  const actionItems = actions.querySelectorAll('[role="menuitem"]');
  expect(actionItems).toHaveLength(2);
  expect(actionItems[0].parentElement).toBe(actionItems[1].parentElement);
  expect(actionItems[0].textContent).toContain("Logs");
  expect(actionItems[1].textContent).toContain("Copy");
  expect(actions.querySelector('[role="menuitem"] [role="button"], [role="menuitem"] button')).toBeNull();
  expect(integrations.textContent).toContain("Observed here");
  expect(integrations.textContent).toContain("Add integration");
  const toolList = integrations.querySelector('.terminal-status-menu__tool-list')!;
  expect(toolList).not.toBeNull();
  const help = document.getElementById(toolList.getAttribute("aria-describedby")!);
  expect(help?.textContent).toContain("pin or unpin");
  expect(help?.textContent).toContain("first in the status bar");
  expect(toolList.contains(menu.querySelector('.terminal-status-menu__add'))).toBe(false);
  expect(toolList.contains(machine)).toBe(false);
  expect(toolList.contains(menu.querySelector('.terminal-status-menu__identity'))).toBe(false);
  expect(machine.textContent).toContain("This computer");
  expect(machine.querySelector('[aria-label="Show local machine metrics in bar"]')?.textContent).toContain("Show in status bar");
});

it("uses paired menu actions for the focused terminal without writing commands", async () => {
  await render(2); await click(".terminal-status__more");
  const actions = host.querySelectorAll<HTMLButtonElement>('.terminal-status-menu__actions [role="menuitem"]');
  expect(actions).toHaveLength(2);
  await act(async () => actions[0].click()); expect(fixtures.logs).toHaveBeenCalledWith(2);
  await act(async () => actions[1].click()); expect(fixtures.copy).toHaveBeenCalledWith("/other");
  expect(fixtures.send).not.toHaveBeenCalled();
});

it("does not offer a stale copy-path action when a remote folder is unknown", async () => {
  remote(1); await render(); await click(".terminal-status__more");
  const actions = host.querySelectorAll<HTMLButtonElement>('.terminal-status-menu__actions [role="menuitem"]');
  expect(actions).toHaveLength(1); expect(actions[0].textContent).toContain("Logs");
  expect(host.querySelector('[role="menu"]')?.textContent).toContain("Remote folder not reported");
  expect(fixtures.copy).not.toHaveBeenCalled(); expect(fixtures.isRepo).not.toHaveBeenCalled();
});

it("exposes complete tool summaries as accessible descriptions instead of title-only text", async () => {
  startTerminalStatusCommand(1, "oci --profile dev --region us-ashburn-1 compute instance list", Date.now());
  updateStatusBarPreferences({ pinned: ["docker"], machineMetrics: false });
  await render(); await click(".terminal-status__more");
  const oracle = host.querySelector('[data-status-tool="oci"]')!;
  const docker = host.querySelector('[data-status-tool="docker"]')!;
  for (const row of [oracle, docker]) {
    expect(row).not.toBeNull();
    const descriptionId = row.getAttribute("aria-describedby");
    expect(descriptionId).toBeTruthy();
    const description = document.getElementById(descriptionId!);
    expect(description).not.toBeNull(); expect(row.contains(description)).toBe(true);
  }
  expect(document.getElementById(oracle.getAttribute("aria-describedby")!)?.textContent).toBe("Current profile: dev · region: us-ashburn-1");
  expect(document.getElementById(docker.getAttribute("aria-describedby")!)?.textContent).toBe("Not observed here · no target to show");
});

it("does not repeat an empty observed section when all visible tools are pinned", async () => {
  updateStatusBarPreferences({ pinned: ["docker", "aws"], machineMetrics: false });
  await render(); await click(".terminal-status__more");
  const section = host.querySelector(".terminal-status-menu__integrations")!;
  const headings = () => Array.from(section.querySelectorAll('[data-slot="dropdown-menu-label"]'), el => el.firstChild?.textContent);
  expect(headings()).toEqual(["Pinned"]);
  expect(section.textContent).not.toContain("Observed tools are pinned above");
  expect(section.querySelectorAll("[data-status-tool]")).toHaveLength(2);
  await click('[aria-label="Pin Docker"]'); await click('[aria-label="Pin AWS"]');
  expect(headings()).toEqual(["Observed here"]);
  expect(section.textContent).toContain("Tools appear as you use them here");
});

it("restores focus to a tool after pinning moves it between observed and pinned groups", async () => {
  startTerminalStatusCommand(1, "docker ps", Date.now());
  await render(); await click(".terminal-status__more");
  host.querySelector<HTMLElement>('[data-status-tool="docker"]')!.focus();
  await click('[aria-label="Pin Docker"]');
  await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
  expect(document.activeElement).toBe(host.querySelector('[data-status-tool="docker"]'));
  expect(document.activeElement?.getAttribute("aria-checked")).toBe("true");
  await click('[aria-label="Pin Docker"]');
  await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
  expect(document.activeElement).toBe(host.querySelector('[data-status-tool="docker"]'));
  expect(document.activeElement?.getAttribute("aria-checked")).toBe("false");
});

it("returns focus to Add integration when unpinning removes an unobserved tool", async () => {
  updateStatusBarPreferences({ pinned: ["docker"], machineMetrics: false });
  await render(); await click(".terminal-status__more");
  host.querySelector<HTMLElement>('[data-status-tool="docker"]')!.focus();
  await click('[aria-label="Pin Docker"]');
  await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
  expect(host.querySelector('[data-status-tool="docker"]')).toBeNull();
  expect(document.activeElement).toBe(host.querySelector(".terminal-status-menu__add"));
});

it("keeps local metrics attribution and accessible toggle state in the footer", async () => {
  fixtures.vitals.mockReturnValue({ cpu_percent: 22, mem_used_mb: 22528, mem_total_mb: 32768 });
  remote(1); await render(); await click(".terminal-status__more");
  const footer = host.querySelector(".terminal-status-menu__machine")!;
  expect(footer.textContent).toContain("This computer"); expect(footer.textContent).toContain("not the remote host");
  expect(footer.textContent).toContain("CPU"); expect(footer.textContent).toContain("22%");
  expect(footer.textContent).toContain("Memory"); expect(footer.textContent).toContain("22.0 / 32.0");
  expect(footer.textContent).toContain("GiB");
  const toggle = footer.querySelector<HTMLButtonElement>('[aria-label="Show local machine metrics in bar"]')!;
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  await act(async () => toggle.click());
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  expect(host.querySelector(".terminal-status__machine")?.textContent).toContain("This computer");
  expect(fixtures.send).not.toHaveBeenCalled(); expect(fixtures.isRepo).not.toHaveBeenCalled();
});

it.each([0, 1, null])("keeps a completed pinned selector in details only (%s), then drops stale values", async (exitCode) => {
  updateStatusBarPreferences({ pinned: ["aws"], machineMetrics: false });
  startTerminalStatusCommand(1, "aws --profile staging sts get-caller-identity", Date.now());
  await render();
  expect(host.querySelectorAll('.terminal-status__tool[data-tool="aws"]')).toHaveLength(1);
  expect(host.querySelector(".terminal-status__tool .terminal-status__override")?.textContent).toBe("staging");
  await act(async () => completeTerminalStatusCommand(1, exitCode, Date.now()));
  expect(host.querySelector(".terminal-status__tool")).toBeNull();
  await click(".terminal-status__more");
  const row = host.querySelector('[data-status-tool="aws"]')!;
  expect(row.textContent).toContain("Last profile: staging");
  expect(row.getAttribute("title")).toContain("not a verified connection target");
  await act(async () => startTerminalStatusCommand(1, "ls", Date.now()));
  expect(host.querySelector(".terminal-status__tool")).toBeNull();
  expect(row.getAttribute("title")).toContain("Earlier activity");
  expect(host.innerHTML).not.toContain("staging");
  expect(localStorage.getItem("husk.terminal.statusbar.v1")).not.toContain("staging");
});

it("clears pinned tool evidence across panes and SSH boundaries while keeping pins", async () => {
  updateStatusBarPreferences({ pinned: ["docker"], machineMetrics: false });
  startTerminalStatusCommand(1, "docker --context dev ps", Date.now()); await render();
  expect(host.querySelector(".terminal-status__tool .terminal-status__override")?.textContent).toBe("dev");
  await render(2); expect(host.querySelector(".terminal-status__tool")).toBeNull();
  await render(1); await act(async () => remote(1));
  expect(host.querySelector(".terminal-status__tool")).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[data-status-tool="docker"]')?.getAttribute("title")).toContain("Not observed here");
  expect(host.innerHTML).not.toContain("context: dev");
  expect(fixtures.send).not.toHaveBeenCalled();
});

it("does not treat a disconnected pinned tool as live or reuse the last successful target", async () => {
  updateStatusBarPreferences({ pinned: ["aws"], machineMetrics: false });
  startTerminalStatusCommand(1, "aws --profile previous sts get-caller-identity", Date.now());
  completeTerminalStatusCommand(1, 0, Date.now());
  startTerminalStatusCommand(1, "aws --profile new sts get-caller-identity", Date.now());
  fixtures.status = { state: "disconnected" }; await render();
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
});

it.each([
  "aws --profile hidden configure --password secret-value",
  `echo ${"a".repeat(480)}; aws --profile hidden sts get-caller-identity`,
  "aws --profile $DYNAMIC_PROFILE sts get-caller-identity",
])("never exposes a pinned tool selector from sensitive, long or dynamic commands: %s", async (command) => {
  updateStatusBarPreferences({ pinned: ["aws"], machineMetrics: false });
  startTerminalStatusCommand(1, command, Date.now()); await render();
  expect(host.querySelector(".terminal-status__tool")).toBeNull();
  expect(host.innerHTML).not.toMatch(/secret-value|profile: hidden/);
  expect(fixtures.send).not.toHaveBeenCalled();
});

it("keeps ambiguous pinned targets explicitly unknown", async () => {
  updateStatusBarPreferences({ pinned: ["kubernetes"], machineMetrics: false });
  startTerminalStatusCommand(1, "kubectl --context a get pods && kubectl --context b get pods", Date.now()); await render();
  expect(host.querySelector(".terminal-status__tool")).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[data-status-tool="kubernetes"]')?.getAttribute("title")).toContain("No single current target");
});

it("fits actual target widths and available space, counting only meaningful overflow entries", async () => {
  let resize!: ResizeObserverCallback;
  const disconnect = vi.fn();
  const observe = vi.fn();
  let available = 500;
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    return { width: this.classList.contains("terminal-status__tools") ? available
      : this.hasAttribute("data-tool-measure") ? 75 : this.hasAttribute("data-overflow-measure") ? 20 : 0 } as DOMRect;
  });
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) { resize = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  try {
    updateStatusBarPreferences({ pinned: ["kubernetes", "docker", "aws", "cli:az", "azure"], machineMetrics: false });
    startTerminalStatusCommand(1, "aws --profile dev sts get-caller-identity && az --subscription test account show && gcloud --project sample projects list", Date.now()); await render();
    expect(observe).toHaveBeenCalledWith(host.querySelector(".terminal-status__tools"));
    expect(observe).toHaveBeenCalledWith(host.querySelector(".terminal-status__tool-measurer"));
    for (const [width, count] of [[500, 3], [200, 2], [100, 1], [30, 0], [500, 3]]) {
      available = width;
      await act(async () => resize([], {} as ResizeObserver));
      expect(host.querySelectorAll(".terminal-status__tool")).toHaveLength(count);
      const overflow = host.querySelector<HTMLElement>(".terminal-status__tool-overflow");
      if (count === 3) expect(overflow).toBeNull();
      else {
        expect(overflow?.textContent).toBe(`+${3 - count}`);
        expect(overflow?.getAttribute("aria-label")).toContain("Google Cloud: sample");
        expect(overflow?.getAttribute("aria-label")).not.toMatch(/Docker|Kubernetes/);
      }
      if (count) expect(host.querySelector(".terminal-status__tool")?.getAttribute("data-tool")).toBe("aws");
      expect(host.querySelector(".terminal-status__tools button")).toBeNull();
    }
    await render(2); expect(disconnect).toHaveBeenCalledTimes(1);
  } finally { bounds.mockRestore(); vi.unstubAllGlobals(); }
});

it("shows configured context and namespace directly with accessible tool names, not inventory labels", async () => {
  updateStatusBarPreferences({ pinned: ["kubernetes", "docker", "aws"], machineMetrics: false });
  fixtures.contexts.mockReturnValue({ kubernetes: { context: "staging", namespace: "payments", source: "config" },
    docker: { context: "orbstack", source: "config" }, kubernetesReason: null, dockerReason: null });
  await render();
  const kube = host.querySelector<HTMLElement>('.terminal-status__tool[data-tool="kubernetes"]')!;
  const docker = host.querySelector<HTMLElement>('.terminal-status__tool[data-tool="docker"]')!;
  expect(kube.querySelector(".terminal-status__override")?.textContent).toBe("staging / payments");
  expect(docker.querySelector(".terminal-status__override")?.textContent).toBe("orbstack");
  expect(kube.getAttribute("aria-label")).toContain("Kubernetes");
  expect(kube.getAttribute("aria-label")).toContain("Configured does not mean connected");
  // 08C (Context Bar): entries now open a contextual popover, so they are
  // popup triggers; still spans (no nested <button> in the fitted group).
  expect(kube.tagName).toBe("SPAN"); expect(kube.tabIndex).toBe(0);
  expect(kube.getAttribute("role")).toBe("button"); expect(kube.getAttribute("aria-haspopup")).toBe("dialog"); expect(kube.getAttribute("aria-expanded")).toBe("false");
  expect(host.querySelector(".terminal-status__tool-overflow")).toBeNull();
  expect(host.querySelector('.terminal-status__tool[data-tool="aws"]')).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[data-status-tool="kubernetes"]')?.textContent).toContain("Configured · staging / payments");
  expect(host.querySelector('[data-status-tool="docker"]')?.textContent).toContain("Configured · orbstack");
  expect(fixtures.contexts).toHaveBeenLastCalledWith(expect.objectContaining({ leafId: 1 }), true, request({ kubernetes: true, docker: true, aws: true }));
  expect(fixtures.send).not.toHaveBeenCalled();
});

it("shows local cloud, Terraform and Python configuration it asked for, never as signed in", async () => {
  updateStatusBarPreferences({ pinned: ["aws", "gcloud", "terraform", "azure", "oci", "python", "conda"], machineMetrics: false });
  fixtures.contexts.mockReturnValue({ kubernetes: null, docker: null, kubernetesReason: null, dockerReason: null,
    aws: { profile: "sandbox", profileSource: "shell", profileFound: true, region: "eu-west-1", regionSource: "config", account: "123456789012", environmentCredentials: false },
    gcloud: { configuration: "fixture", configurationSource: "config", project: "relay-fixture", projectSource: "config", region: "europe-west1" },
    terraform: { workspace: "staging", source: "config" },
    azure: { subscription: "Fixture subscription", subscriptionId: null, source: "config" },
    oci: { profile: "DEFAULT", profileSource: "default", region: "eu-frankfurt-1" },
    python: { conda: "base", virtualEnvironment: "api/.venv" } });
  await render();
  const value = (tool: string) => host.querySelector(`.terminal-status__tool[data-tool="${tool}"] .terminal-status__override`)?.textContent;
  expect(value("aws")).toBe("sandbox / eu-west-1");
  expect(value("gcloud")).toBe("relay-fixture");
  expect(value("terraform")).toBe("staging");
  expect(value("azure")).toBe("Fixture subscription");
  expect(value("oci")).toBe("DEFAULT / eu-frankfurt-1");
  expect(value("python")).toBe("api/.venv");
  expect(value("conda")).toBe("base");
  for (const tool of ["aws", "gcloud", "azure", "oci"]) {
    expect(host.querySelector(`.terminal-status__tool[data-tool="${tool}"]`)?.getAttribute("aria-label")).toContain("Configured does not mean signed in or connected");
  }
  expect(host.querySelector('.terminal-status__tool[data-tool="aws"]')?.getAttribute("aria-label")).toContain("the credentials file is never read");
  await click(".terminal-status__more");
  expect(host.querySelector('[data-status-tool="aws"]')?.textContent).toContain("Configured · sandbox / eu-west-1");
  expect(host.querySelector('[data-status-tool="terraform"]')?.textContent).toContain("Configured · staging");
  expect(fixtures.contexts).toHaveBeenLastCalledWith(expect.anything(), true,
    request({ aws: true, gcloud: true, terraform: true, azure: true, oci: true, python: true }));
  expect(fixtures.send).not.toHaveBeenCalled();
});

it("gives the native reason when a pinned tool has no local configuration", async () => {
  updateStatusBarPreferences({ pinned: ["aws"], machineMetrics: false });
  fixtures.contexts.mockReturnValue({ kubernetes: null, docker: null, kubernetesReason: null, dockerReason: null,
    aws: null, awsReason: "No AWS profile is selected or configured." });
  await render();
  expect(host.querySelector('.terminal-status__tool[data-tool="aws"] .terminal-status__override')).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[data-status-tool="aws"]')?.textContent).toContain("No AWS profile is selected or configured.");
});

it("enables configuration reads only for pinned or observed integrations", async () => {
  await render();
  expect(fixtures.contexts).toHaveBeenLastCalledWith(expect.anything(), true, request({}));
  await act(async () => startTerminalStatusCommand(1, "kubectl get pods", Date.now()));
  expect(fixtures.contexts).toHaveBeenLastCalledWith(expect.anything(), true, request({ kubernetes: true }));
  await act(async () => {
    completeTerminalStatusCommand(1, 0, Date.now());
    startTerminalStatusCommand(1, "ls", Date.now());
  });
  expect(fixtures.contexts).toHaveBeenLastCalledWith(expect.anything(), true, request({ kubernetes: true }));
  await act(async () => updateStatusBarPreferences({ pinned: ["orbstack"], machineMetrics: false }));
  expect(fixtures.contexts).toHaveBeenLastCalledWith(expect.anything(), true, request({ kubernetes: true, docker: true }));
  await act(async () => {
    completeTerminalStatusCommand(1, 0, Date.now());
    startTerminalStatusCommand(1, "terraform plan", Date.now());
  });
  expect(fixtures.contexts).toHaveBeenLastCalledWith(expect.anything(), true, request({ kubernetes: true, docker: true, terraform: true }));
  await act(async () => updateStatusBarPreferences({ pinned: ["conda"], machineMetrics: false }));
  expect(fixtures.contexts).toHaveBeenLastCalledWith(expect.anything(), true, request({ kubernetes: true, terraform: true, python: true }));
});

it("does not invent OrbStack as Docker's selected context merely because OrbStack is pinned", async () => {
  updateStatusBarPreferences({ pinned: ["orbstack"], machineMetrics: false });
  fixtures.contexts.mockReturnValue({ kubernetes: null, docker: { context: "remote-team", source: "shell" }, kubernetesReason: null, dockerReason: null });
  await render();
  expect(host.querySelector('.terminal-status__tool[data-tool="docker"] .terminal-status__override')?.textContent).toBe("remote-team");
  expect(host.querySelector('.terminal-status__tool[data-tool="orbstack"]')).toBeNull();
  await click(".terminal-status__more");
  expect(host.querySelector('[data-status-tool="docker"]')?.textContent).toContain("Configured · remote-team");
  expect(host.querySelector('[data-status-tool="orbstack"]')?.textContent).toContain("Not observed here");
});

it("prioritizes resolved pinned contexts while leaving other relevant configured contexts automatic", async () => {
  updateStatusBarPreferences({ pinned: ["docker"], machineMetrics: false });
  startTerminalStatusCommand(1, "kubectl get pods", Date.now()); completeTerminalStatusCommand(1, 0, Date.now()); observeTerminalStatusPrompt(1, true);
  fixtures.contexts.mockReturnValue({ kubernetes: { context: "dev", namespace: null, source: "config" },
    docker: { context: "work", source: "shell" }, kubernetesReason: null, dockerReason: null });
  await render();
  expect(Array.from(host.querySelectorAll(".terminal-status__tool"), (node) => node.getAttribute("data-tool"))).toEqual(["docker", "kubernetes"]);
  expect(host.querySelector('.terminal-status__tool[data-tool="kubernetes"] .terminal-status__override')?.textContent).toBe("dev");
});

it("never falls back to configured defaults while a command is running, ambiguous or sensitive", async () => {
  updateStatusBarPreferences({ pinned: ["kubernetes", "docker"], machineMetrics: false });
  fixtures.contexts.mockReturnValue({ kubernetes: { context: "local-dev", namespace: "default", source: "config" },
    docker: { context: "orbstack", source: "config" }, kubernetesReason: null, dockerReason: null });
  startTerminalStatusCommand(1, "kubectl --context staging get pods", Date.now()); await render();
  expect(host.querySelectorAll(".terminal-status__tool")).toHaveLength(1);
  expect(host.querySelector(".terminal-status__tool .terminal-status__override")?.textContent).toBe("staging");
  for (const command of ["kubectl get pods", "kubectl --context a get pods && kubectl --context b get pods", "kubectl --context hidden --token secret-value get pods"]) {
    await act(async () => startTerminalStatusCommand(1, command, Date.now()));
    expect(host.querySelector(".terminal-status__tools")).toBeNull();
  }
  expect(host.innerHTML).not.toMatch(/local-dev|orbstack|secret-value/);
});

it("hides stale configured results on remote, disconnected and unverified prompts", async () => {
  updateStatusBarPreferences({ pinned: ["kubernetes", "docker"], machineMetrics: false });
  fixtures.contexts.mockReturnValue({ kubernetes: { context: "private-local", namespace: "default", source: "config" },
    docker: { context: "orbstack", source: "config" }, kubernetesReason: null, dockerReason: null });
  await render(); expect(host.querySelectorAll(".terminal-status__tool")).toHaveLength(2);
  await act(async () => observeTerminalStatusPrompt(1, false));
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
  await act(async () => remote(1));
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
  await click(".terminal-status__more"); expect(host.innerHTML).not.toMatch(/private-local|orbstack/);
  local(2); fixtures.status = { state: "disconnected" }; await render(2);
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
});

it("explains unresolved configuration in the menu without empty targets in the bar", async () => {
  updateStatusBarPreferences({ pinned: ["kubernetes", "docker"], machineMetrics: false });
  fixtures.contexts.mockReturnValue({ kubernetes: null, docker: null,
    kubernetesReason: "Shell configuration has not been reported.", dockerReason: "Docker host override has no named context." });
  await render(); await click(".terminal-status__more");
  expect(host.querySelector('[data-status-tool="kubernetes"]')?.textContent).toContain("Shell configuration has not been reported");
  expect(host.querySelector('[data-status-tool="docker"]')?.textContent).toContain("Docker host override has no named context");
  expect(host.querySelector(".terminal-status__tools")).toBeNull();
});

it("shows the full target and provenance on keyboard focus without becoming a button", async () => {
  startTerminalStatusCommand(1, "kubectl --context staging get pods", Date.now()); await render();
  const entry = host.querySelector<HTMLElement>('.terminal-status__tool[data-tool="kubernetes"]')!;
  await act(async () => entry.focus());
  const tooltip = document.querySelector('[role="tooltip"]');
  expect(tooltip?.textContent).toContain("Kubernetes");
  expect(tooltip?.textContent).toContain("context: staging");
  expect(tooltip?.textContent).toContain("not necessarily the next one");
  expect(entry.tagName).toBe("SPAN");
  expect(host.querySelector(".terminal-status__tools button")).toBeNull();
  expect(fixtures.send).not.toHaveBeenCalled();
});

describe("Context Bar refinements (08C)", () => {
  it("formats subsecond and short durations precisely, whole seconds while running", async () => {
    const { formatDuration } = await import("./TerminalBottomBar");
    expect([340, 2400, 5000, 65_000].map((ms) => formatDuration(ms))).toEqual(["340ms", "2.4s", "5s", "1m 5s"]);
    expect(formatDuration(5321, true)).toBe("5s");
  });

  it("shows shell readiness separately from the previous command's result", async () => {
    startTerminalStatusCommand(1, "pnpm test", 1000); completeTerminalStatusCommand(1, 2, 1340); observeTerminalStatusPrompt(1, true);
    await render();
    expect(host.querySelector(".terminal-status__state-label")?.textContent).toBe("Ready");
    expect(host.querySelector(".terminal-status__result")?.textContent).toBe("Failed (2)");
    expect(host.querySelector(".terminal-status__state")?.getAttribute("data-state")).toBe("idle");
    expect(host.querySelector(".terminal-status__duration")?.textContent).toContain("340ms");
    expect(host.querySelector(".terminal-status__state")?.getAttribute("aria-label")).toBe("Ready · last command failed (2) · Open terminal logs");
  });

  it("labels each tool's provenance distinctly and never as connected", async () => {
    fixtures.contexts.mockReturnValue({ kubernetes: { context: "staging", namespace: null, source: "config" }, docker: null, kubernetesReason: null, dockerReason: null });
    startTerminalStatusCommand(1, "aws --profile dev s3 ls", 1000); completeTerminalStatusCommand(1, 0, 2000); observeTerminalStatusPrompt(1, true);
    updateStatusBarPreferences({ pinned: ["kubernetes", "terraform"], machineMetrics: false });
    await render(); await click(".terminal-status__more");
    const chip = (tool: string) => host.querySelector(`[data-status-tool="${tool}"] .terminal-status-provenance`)?.textContent;
    expect([chip("kubernetes"), chip("aws"), chip("terraform")]).toEqual(["Local config", "Command-selected", "Unknown"]);
    expect(host.querySelector('[role="menu"]')?.textContent).not.toMatch(/\bConnected\b|\bVerified\b/);
  });

  it("opens a contextual popover from a visible entry without running anything", async () => {
    fixtures.contexts.mockReturnValue({ kubernetes: { context: "staging", namespace: null, source: "config" }, docker: null, kubernetesReason: null, dockerReason: null });
    await render();
    const entry = host.querySelector<HTMLElement>('.terminal-status__tool[data-tool="kubernetes"]')!;
    await act(async () => { entry.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    const dialog = document.querySelector('[aria-label="Kubernetes context"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain("Local config");
    expect(dialog.textContent).toContain("staging");
    expect(Array.from(dialog.querySelectorAll("button"), (button) => button.textContent)).toEqual(["Copy", "Pin", "Details"]);
    expect(fixtures.copy).not.toHaveBeenCalled();
  });

  it("always-show-pinned mode shows a pinned tool by name only, never a stale selector", async () => {
    startTerminalStatusCommand(1, "aws --profile old-prod s3 ls", 1000); completeTerminalStatusCommand(1, 0, 2000); observeTerminalStatusPrompt(1, true);
    updateStatusBarPreferences({ pinned: ["aws"], machineMetrics: false, mode: "pinned" });
    await render();
    const aws = host.querySelector<HTMLElement>('.terminal-status__tool[data-tool="aws"]')!;
    expect(aws.getAttribute("data-evidence")).toBe("pinned");
    expect(aws.textContent).toBe("AWS");
    expect(aws.getAttribute("aria-label")).not.toContain("old-prod");
  });

  it("icons-only mode hides values but keeps them in the accessible name", async () => {
    fixtures.contexts.mockReturnValue({ kubernetes: { context: "staging", namespace: null, source: "config" }, docker: null, kubernetesReason: null, dockerReason: null });
    updateStatusBarPreferences({ pinned: [], machineMetrics: false, mode: "minimal" });
    await render();
    const kube = host.querySelector<HTMLElement>('.terminal-status__tool[data-tool="kubernetes"]')!;
    expect(kube.querySelector(".terminal-status__override")).toBeNull();
    expect(kube.getAttribute("aria-label")).toContain("staging");
  });
});

it("shows pinned entries in the person's pin order and moves them from an entry's details", async () => {
  updateStatusBarPreferences({ pinned: ["terraform", "aws", "gcloud"], machineMetrics: false, mode: "pinned" });
  await render();
  const order = () => [...host.querySelectorAll<HTMLElement>('.terminal-status__tool[data-evidence="pinned"]')].map((entry) => entry.dataset.tool);
  expect(order()).toEqual(["terraform", "aws", "gcloud"]);
  const aws = host.querySelector<HTMLElement>('.terminal-status__tool[data-tool="aws"]')!;
  await act(async () => aws.click());
  const left = document.querySelector<HTMLButtonElement>('[aria-label^="Move AWS"][aria-label$="left"]')
    ?? document.querySelector<HTMLButtonElement>('[aria-label$=" left"]')!;
  expect(left).not.toBeNull();
  await act(async () => left.click());
  expect(order()).toEqual(["aws", "terraform", "gcloud"]);
  // The first pin cannot move further left.
  const first = document.querySelector<HTMLButtonElement>('[aria-label$=" left"]');
  expect(first?.disabled).toBe(true);
});
