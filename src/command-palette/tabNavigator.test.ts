import { describe, expect, it, vi } from "vitest";
import type { Pane } from "../terminalPanes";
import type { TerminalStatusSnapshot } from "../terminal/statusBarState";
import type { TabRef } from "../shell/tabOrder";
import { BRAND } from "../brand/brand";
import { tabNavigatorItems, type TabNavigatorSource } from "./tabNavigator";

const leaf = (id: number, initialCwd?: string): Pane => ({ kind: "leaf", id, initialCwd });
const status = (leafId: number, overrides: Partial<TerminalStatusSnapshot>): TerminalStatusSnapshot => ({
  leafId, scopeKey: `s${leafId}:0`, scope: "local", host: null, cwd: null, atPrompt: true, promptRevision: 1,
  command: "", startedAt: null, lastRun: null, ...overrides,
});

const TOKEN = "abcdef1234567890";

function source(overrides: Partial<TabNavigatorSource> = {}): TabNavigatorSource {
  const statuses = new Map<number, TerminalStatusSnapshot>([
    [11, status(11, { command: "claude --resume", startedAt: 100, atPrompt: false })],
    // A remote folder at the same path as a local repository: neither shortened
    // with the local home nor given the local repository's branch.
    [21, status(21, { scope: "remote", host: "deploy@prod", cwd: "/Users/dev/code/relay" })],
    [31, status(31, { command: `curl -H "Authorization: Bearer ${TOKEN}" https://api.example.invalid`, startedAt: 200, atPrompt: false })],
  ]);
  const heads: [string, string][] = [["/Users/dev/code/relay", "main"], ["/Users/dev/code/web", "feature/x"], ["/srv", "prod-branch"]];
  const visits = new Map([["term:3", 5], ["file:/Users/dev/code/relay/src/index.ts", 4], ["term:2", 3], ["term:1", 6]]);
  return {
    order: [
      { kind: "term", id: 1 }, { kind: "term", id: 2 }, { kind: "term", id: 3 },
      { kind: "file", path: "/Users/dev/code/relay/src/index.ts" }, { kind: "file", path: "/srv/app.conf" },
      { kind: "settings" }, { kind: "ai" },
    ],
    current: { kind: "term", id: 1 },
    terminals: new Map([
      [1, { title: "relay", root: leaf(11, "/Users/dev/code/relay"), focused: 11 }],
      [2, { title: "prod", root: leaf(21, "/Users/dev"), focused: 21 }],
      [3, {
        title: "web", pinned: true, focused: 32,
        root: { kind: "split", id: 30, dir: "row", ratio: 0.5, a: leaf(31, "/Users/dev/code/web"), b: leaf(32, "/Users/dev/code/web/api") },
      }],
    ]),
    files: new Map([
      ["/Users/dev/code/relay/src/index.ts", { name: "index.ts" }],
      ["/srv/app.conf", { name: "app.conf", remoteHost: "deploy@prod" }],
    ]),
    home: "/Users/dev",
    workspace: "/Users/dev/code",
    status: (id) => statuses.get(id) ?? null,
    unsaved: (path) => path.endsWith("index.ts") ? "modified" : null,
    head: (path) => {
      const match = heads.filter(([root]) => path === root || path.startsWith(`${root}/`)).sort((a, b) => b[0].length - a[0].length)[0];
      return match ? { root: match[0], label: match[1] } : null;
    },
    visit: (key) => visits.get(key) ?? 0,
    activate: vi.fn(),
    ...overrides,
  };
}

const byId = (items: ReturnType<typeof tabNavigatorItems>, id: string) => items.find((item) => item.id === id)!;

describe("tabNavigatorItems", () => {
  it("lists the most recent tabs first, tabs never visited in strip order, and the current tab last", () => {
    const items = tabNavigatorItems(source());
    expect(items.map((item) => item.id)).toEqual([
      "tab:term:3", "tab:file:/Users/dev/code/relay/src/index.ts", "tab:term:2",
      "tab:file:/srv/app.conf", "tab:settings", "tab:ai", "tab:term:1",
    ]);
    expect(items.map((item) => item.order)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (const item of items) {
      expect(item).toMatchObject({ kind: "tab", group: "Tabs", transient: true, scopeOnly: true });
    }
  });

  it("switches to the chosen tab and nothing else", () => {
    const activate = vi.fn();
    const items = tabNavigatorItems(source({ activate }));
    void items[0].run();
    expect(activate).toHaveBeenCalledExactlyOnceWith({ kind: "term", id: 3 } satisfies TabRef);
    void byId(items, "tab:ai").run();
    expect(activate).toHaveBeenLastCalledWith({ kind: "ai" });
  });

  it("describes a local terminal by its folder, branch and the agent it runs", () => {
    const row = byId(tabNavigatorItems(source()), "tab:term:1");
    expect(row.label).toBe("relay");
    expect(row.hint).toBe("claude running · current");
    expect(row.detail).toBe("Terminal · ~/code/relay · main · running claude --resume");
    for (const word of ["terminal", "local", "/Users/dev/code/relay", "~/code/relay", "workspace code", "branch main", "repository relay", "agent", "claude"]) {
      expect(row.keywords).toContain(word);
    }
    expect(row.keywords).not.toContain("remote");
  });

  it("names a remote shell's host and keeps its remote folder as reported", () => {
    const row = byId(tabNavigatorItems(source()), "tab:term:2");
    expect(row.hint).toBe("ssh deploy@prod");
    expect(row.detail).toBe("SSH deploy@prod · /Users/dev/code/relay");
    expect(row.keywords).toContain("remote ssh deploy@prod");
    expect(row.keywords).toContain("/Users/dev/code/relay");
    expect(row.keywords).not.toContain("~/code/relay");
    expect(row.keywords).not.toMatch(/\blocal\b/);
    // Branches and the workspace are read only for local folders.
    expect(row.keywords).not.toContain("branch");
    expect(row.keywords).not.toContain("main");
    expect(row.keywords).not.toContain("workspace");
  });

  it("covers every pane of a split and never shows a sensitive command", () => {
    const row = byId(tabNavigatorItems(source()), "tab:term:3");
    expect(row.hint).toBe("running · 2 panes · pinned");
    expect(row.detail).toBe("Terminal · ~/code/web/api · feature/x · running [sensitive command]");
    expect(row.keywords).toContain("/Users/dev/code/web/api");
    expect(row.keywords).toContain("split panes");
    for (const text of [row.label, row.hint, row.detail, row.keywords]) {
      expect(text ?? "").not.toContain(TOKEN);
      expect(text ?? "").not.toContain("Authorization");
    }
  });

  it("claims neither local nor remote for a shell whose scope was not observed", () => {
    const row = byId(tabNavigatorItems(source({ status: () => null })), "tab:term:1");
    expect(row.hint).toBe("current");
    expect(row.keywords).not.toMatch(/\b(local|remote|running)\b/);
    expect(row.detail).toBe("Terminal · ~/code/relay · main");
  });

  it("shows file tabs with their unsaved state, and reads no branch for a remote file", () => {
    const items = tabNavigatorItems(source());
    const local = byId(items, "tab:file:/Users/dev/code/relay/src/index.ts");
    expect(local).toMatchObject({ label: "index.ts", hint: "unsaved", file: { path: "/Users/dev/code/relay/src/index.ts" } });
    expect(local.detail).toBe("/Users/dev/code/relay/src/index.ts · main");
    // The row shows the file's folder; the footer adds only its branch.
    expect(local.context).toBe("main");
    for (const word of ["file", "local", "unsaved", "branch main", "repository relay", "workspace code", "~/code/relay/src/index.ts"]) {
      expect(local.keywords).toContain(word);
    }
    const remote = byId(items, "tab:file:/srv/app.conf");
    expect(remote).toMatchObject({ label: "app.conf", hint: "ssh deploy@prod", file: { path: "/srv/app.conf", host: "deploy@prod" } });
    expect(remote.detail).toBe("deploy@prod:/srv/app.conf");
    expect(remote.context).toBeUndefined();
    expect(remote.keywords).not.toContain("prod-branch");
  });

  it("includes Settings and the Ask tab, and marks whichever is current", () => {
    const items = tabNavigatorItems(source({ current: { kind: "settings" } }));
    expect(byId(items, "tab:settings")).toMatchObject({ label: "Settings", hint: "current" });
    expect(byId(items, "tab:ai")).toMatchObject({ label: BRAND.ask, hint: undefined });
    expect(items[items.length - 1].id).toBe("tab:settings");
    expect(byId(items, "tab:term:1").hint).toBe("claude running");
  });

  it("skips a tab that has gone from the strip's state", () => {
    const items = tabNavigatorItems(source({ terminals: new Map(), files: new Map() }));
    expect(items.map((item) => item.id)).toEqual(["tab:settings", "tab:ai"]);
    expect(items.map((item) => item.order)).toEqual([0, 1]);
  });
});

describe("preview tabs", () => {
  it("are rows like any tab: title, where they show, and their address", () => {
    const activate = vi.fn();
    const items = tabNavigatorItems(source({
      activate,
      order: [{ kind: "term", id: 1 }, { kind: "preview", id: "p1" }, { kind: "preview", id: "p2" }],
      current: { kind: "preview", id: "p2" },
      previews: new Map([
        ["p1", { title: "Vite App", address: "http://localhost:5173/", local: false, quick: true, presentation: "side" as const }],
        ["p2", { title: "index.html", address: "/site/index.html", local: true, quick: false, presentation: "window" as const }],
      ]),
    }));
    const vite = byId(items, "tab:preview:p1");
    expect(vite).toMatchObject({ label: "Vite App", hint: "quick preview · beside", detail: "Preview · http://localhost:5173/" });
    expect(vite.keywords).toContain("localhost");
    const local = byId(items, "tab:preview:p2");
    expect(local).toMatchObject({ hint: "own window · current", detail: "Local preview · /site/index.html" });
    // The current tab is last, as for every kind.
    expect(items[items.length - 1].id).toBe("tab:preview:p2");
    local.run();
    expect(activate).toHaveBeenCalledWith({ kind: "preview", id: "p2" });
  });

  it("skip a preview that is no longer open", () => {
    const items = tabNavigatorItems(source({ order: [{ kind: "preview", id: "gone" }], current: null, previews: new Map() }));
    expect(items).toEqual([]);
  });
});

describe("AI tasks in their terminals (10C, roadmap §7)", () => {
  it("names a terminal's task, its state and its engine, beside its folder and branch, and finds it by them", () => {
    const task = vi.fn((tabId: number) => tabId === 2 ? { objective: "Fix the flaky login test", status: "running" as const, engine: "Codex (my subscription)" } : null);
    const items = tabNavigatorItems(source({ task }));
    const row = byId(items, "tab:term:2");
    expect(row.hint?.split(" · ")[0]).toBe("task running");
    expect(row.detail).toContain("Task: Fix the flaky login test (Codex (my subscription))");
    expect(row.keywords).toContain("task ai running Fix the flaky login test Codex (my subscription)");
    // Terminals without one say nothing about tasks.
    expect(byId(items, "tab:term:1").detail).not.toContain("Task:");
    expect(byId(items, "tab:term:1").keywords).not.toContain("task ai");
    const long = tabNavigatorItems(source({ task: () => ({ objective: "x".repeat(200), status: "paused", engine: "Local model" }) }));
    expect(byId(long, "tab:term:1").detail).toContain(`Task: ${"x".repeat(79)}… (Local model)`);
  });
});
