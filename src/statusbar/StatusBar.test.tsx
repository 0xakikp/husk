// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fixtures = vi.hoisted(() => ({
  workspace: "/work/project",
  exit: 0 as number | null,
  isRepo: vi.fn(),
  headState: vi.fn(),
}));
vi.mock("../workspace/store", () => ({ useWorkspaceRoot: () => fixtures.workspace }));
vi.mock("../ai/terminalContext", () => ({ useActiveTerminalExit: () => fixtures.exit }));
vi.mock("../git/client", () => ({ isRepo: fixtures.isRepo, headState: fixtures.headState }));
const on = (branch: string) => ({ branch, detached: false, unborn: false });
vi.mock("@hugeicons/react", () => ({ HugeiconsIcon: () => null }));
import { StatusBar } from "./StatusBar";

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  fixtures.workspace = "/work/project";
  fixtures.exit = 0;
  fixtures.isRepo.mockResolvedValue(true);
  fixtures.headState.mockResolvedValue(on("main"));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("shows the branch without duplicating workspace identity or the Files control", async () => {
  const toggle = vi.fn();
  await act(async () => root.render(<StatusBar sidebarOpen onToggleSidebar={toggle} />));
  expect(host.querySelector('[aria-label="Workspace status"]')).not.toBeNull();
  expect(host.textContent).toBe("main");
  expect(host.textContent).not.toMatch(/Files|project|\/work/);
  expect(host.querySelector("button")).toBeNull();
  expect(toggle).not.toHaveBeenCalled();
});

it("only offers error explanation when it is wired to an action", async () => {
  fixtures.exit = 127;
  await act(async () => root.render(<StatusBar />));
  expect(host.querySelector("button")).toBeNull();
  const explain = vi.fn();
  await act(async () => root.render(<StatusBar onExplainError={explain} />));
  const action = host.querySelector<HTMLButtonElement>('[aria-label="Explain terminal error, exit 127"]');
  expect(action).not.toBeNull();
  await act(async () => action!.click());
  expect(explain).toHaveBeenCalledTimes(1);
  fixtures.exit = 0;
  await act(async () => root.render(<StatusBar onExplainError={explain} />));
  expect(host.querySelector("button")).toBeNull();
});

it("does not reserve an empty footer when there is no useful status", async () => {
  fixtures.isRepo.mockResolvedValue(false);
  await act(async () => root.render(<StatusBar />));
  expect(host.childElementCount).toBe(0);
  expect(fixtures.headState).not.toHaveBeenCalled();
});

it("can still explain an error when the workspace has no Git repository", async () => {
  fixtures.isRepo.mockResolvedValue(false);
  fixtures.exit = 1;
  await act(async () => root.render(<StatusBar onExplainError={vi.fn()} />));
  expect(host.textContent).toBe("Exit 1 · Explain");
});

it("never retains a branch from the previous workspace during a slow lookup", async () => {
  await act(async () => root.render(<StatusBar />));
  expect(host.textContent).toBe("main");
  let resolveBranch!: (value: ReturnType<typeof on>) => void;
  fixtures.headState.mockReturnValue(new Promise<ReturnType<typeof on>>((resolve) => { resolveBranch = resolve; }));
  fixtures.workspace = "/work/another-project";
  await act(async () => root.render(<StatusBar />));
  expect(host.textContent).toBe("");
  await act(async () => resolveBranch(on("feature/new")));
  expect(host.textContent).toBe("feature/new");
});

it("handles failed branch reads without retaining stale context", async () => {
  await act(async () => root.render(<StatusBar />));
  fixtures.headState.mockRejectedValue(new Error("unavailable"));
  fixtures.workspace = "/work/other-project";
  await act(async () => root.render(<StatusBar />));
  expect(host.childElementCount).toBe(0);
});

it("names a detached HEAD and a branch without commits as every other Git view does", async () => {
  fixtures.headState.mockResolvedValue({ branch: "1a2b3c4d", detached: true, unborn: false });
  await act(async () => root.render(<StatusBar />));
  expect(host.textContent).toBe("Detached at 1a2b3c4d");
  expect(host.querySelector("[title]")?.getAttribute("title")).toBe("Workspace Git: Detached at 1a2b3c4d");
  fixtures.headState.mockResolvedValue({ branch: "main", detached: false, unborn: true }); fixtures.workspace = "/work/new";
  await act(async () => root.render(<StatusBar />));
  expect(host.textContent).toBe("main · no commits yet");
});
