import { describe, expect, it } from "vitest";
import type { TerminalStatusSnapshot } from "../terminal/statusBarState";
import type { TerminalSessionStatus } from "../terminal/sessionLifecycle";
import type { ClosedTerminal } from "../terminal/closedTerminals";
import type { AiSession } from "../ai/sessionStore";
import type { Pane } from "../terminalPanes";
import {
  changedFileCode, closedSessions, commandPreview, describePane, greeting, isLive, outcomeLabel, paneSessions, recentConversations,
  recentNotes, relativeTime, savedWorkflows, unfinishedTasks, workspaceLists,
} from "./homeModel";

const at = (hour: number, minute = 0) => new Date(2026, 11, 31, hour, minute);
const ready: TerminalSessionStatus = { state: "ready" };

function status(patch: Partial<TerminalStatusSnapshot> = {}): TerminalStatusSnapshot {
  return {
    leafId: 1, scopeKey: "local", scope: "local", host: null, cwd: "/work/glyph", atPrompt: true,
    promptRevision: 1, command: "", startedAt: null, lastRun: null, ...patch,
  };
}
const leaf = (id: number, extra: Partial<Extract<Pane, { kind: "leaf" }>> = {}): Pane => ({ kind: "leaf", id, ...extra });
const tab = (root: Pane, title = "glyph") => ({ id: 7, title, root });

function session(patch: Partial<AiSession>): AiSession {
  return { id: "s", name: "Chat", messages: [], input: "", source: "ai-tab", createdAt: 0, updatedAt: 0, ...patch } as AiSession;
}
const message = { id: "m", role: "user", content: "hello" } as unknown as AiSession["messages"][number];

describe("greeting", () => {
  it("follows the time of day", () => {
    expect(greeting(at(4, 59), "")).toBe("Good evening.");
    expect(greeting(at(5), "")).toBe("Good morning.");
    expect(greeting(at(11, 59), "")).toBe("Good morning.");
    expect(greeting(at(12), "")).toBe("Good afternoon.");
    expect(greeting(at(16, 59), "")).toBe("Good afternoon.");
    expect(greeting(at(17), "")).toBe("Good evening.");
    expect(greeting(at(23, 30), "")).toBe("Good evening.");
  });

  it("uses a display name only when it is a real, short string", () => {
    expect(greeting(at(9), "  Jules ")).toBe("Good morning, Jules.");
    expect(greeting(at(9), 17)).toBe("Good morning.");
    expect(greeting(at(9), { name: "x" })).toBe("Good morning.");
    expect(greeting(at(9), "   ")).toBe("Good morning.");
    const long = greeting(at(9), "x".repeat(80));
    expect(long.length).toBeLessThan(80);
    expect(long.endsWith("….")).toBe(true);
  });
});

describe("relativeTime", () => {
  const now = at(15).getTime();
  it("says how long ago without inventing precision", () => {
    expect(relativeTime(now - 10_000, now)).toBe("just now");
    expect(relativeTime(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe("3 h ago");
    expect(relativeTime(at(15).getTime() - 20 * 3_600_000, now)).toBe("Yesterday");
    expect(relativeTime(now - 4 * 86_400_000, now)).toBe("4 days ago");
    expect(relativeTime(now + 60_000, now)).toBe("just now");
  });
});

describe("terminal sessions", () => {
  it("shows a running command only while the shell runs it", () => {
    const running = describePane(tab(leaf(1)), 1, status({ atPrompt: false, command: "npm test", startedAt: 100 }), ready);
    expect(running.state).toBe("running");
    expect(running.command).toMatchObject({ text: "npm test", outcome: "running" });
    expect(outcomeLabel(running.command!)).toBe("Running");

    // The same observation after the shell exited is not running any more.
    const exited = describePane(tab(leaf(1)), 1, status({ atPrompt: false, command: "npm test", startedAt: 100 }), { state: "exited" });
    expect(exited.state).toBe("exited");
    expect(exited.stateLabel).toBe("Exited");
    expect(exited.command).toBeNull();
    expect(isLive(exited)).toBe(false);
  });

  it("reports the last command's outcome, never its output", () => {
    const pane = describePane(tab(leaf(1)), 1, status({ lastRun: { command: "cargo build", exitCode: 1, durationMs: 2400, at: 50 } }), ready);
    expect(pane.state).toBe("prompt");
    expect(pane.command).toEqual({ text: "cargo build", sensitive: false, outcome: "failed", exitCode: 1, durationMs: 2400, at: 50 });
    expect(outcomeLabel(pane.command!)).toBe("Exit 1 · 2.4 s");
    expect(outcomeLabel({ ...pane.command!, outcome: "succeeded", exitCode: 0, durationMs: 120 })).toBe("Succeeded · 120 ms");
    expect(JSON.stringify(pane)).not.toMatch(/output|stdout/i);
  });

  it("hides the text of a sensitive command entirely", () => {
    for (const raw of [
      "export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789",
      "curl -H 'Authorization: Bearer abc.def.ghi' https://example.test",
      "mysql --password=hunter2 app",
      "git clone https://jules:s3cret@example.test/repo.git",
    ]) {
      const preview = commandPreview(raw, "succeeded")!;
      expect(preview.sensitive).toBe(true);
      expect(preview.text).toBeNull();
      const pane = describePane(tab(leaf(1)), 1, status({ atPrompt: false, command: raw, startedAt: 1 }), ready);
      expect(JSON.stringify(pane)).not.toContain(raw);
      expect(pane.command?.text).toBeNull();
    }
    expect(commandPreview("   ", "running")).toBeNull();
  });

  it("names split panes and marks panes restored from a saved layout", () => {
    const root: Pane = { kind: "split", id: 9, dir: "row", ratio: 0.5, a: leaf(1, { restored: true, initialCwd: "/work/api" }), b: leaf(2) };
    const panes = paneSessions([tab(root, "api")], (id) => (id === 2 ? status({ leafId: 2 }) : null), () => ready);
    expect(panes.map((pane) => pane.title)).toEqual(["api · pane 1", "api · pane 2"]);
    expect(panes[0]).toMatchObject({ restored: true, cwd: "/work/api", state: "open", command: null });
    expect(panes[1]).toMatchObject({ restored: false, state: "prompt" });
  });

  it("keeps disconnected and failed shells out of the live set", () => {
    const states: TerminalSessionStatus["state"][] = ["starting", "slow-start", "ready", "unresponsive", "exited", "disconnected", "error"];
    const live = states.map((state) => isLive(describePane(tab(leaf(1)), 1, null, { state })));
    expect(live).toEqual([true, true, true, true, false, false, false]);
  });

  it("separates closed terminals that still run from saved layouts", () => {
    const now = 1_000_000;
    const base = { color: undefined, root: leaf(1), focused: 1, closedAt: now - 1000 } as const;
    const closed: ClosedTerminal[] = [
      { ...base, id: 1, title: "server", live: true, expiresAt: now + 90_000, cwd: "/work/api", panes: 1 },
      { ...base, id: 2, title: "old", live: true, expiresAt: now - 1, cwd: "/work/web", panes: 2 },
      { ...base, id: 3, title: "notes", live: false, expiresAt: null, panes: 1 },
    ];
    const rows = closedSessions(closed, now);
    expect(rows[0]).toMatchObject({ live: true, detail: "Closed · still running for 2 min" });
    // Expired is not running any more, whatever the flag said.
    expect(rows[1]).toMatchObject({ live: false, detail: "Saved layout · 2 panes · web · starts new shells" });
    expect(rows[2]).toMatchObject({ live: false, detail: "Saved layout · 1 pane · starts new shells" });
  });
});

describe("workspaces", () => {
  const sessions = [
    session({ workspacePath: "/work/web", updatedAt: 5_000_000 }),
    session({ workspacePath: "/work/old", updatedAt: 9_000_000, archived: true }),
  ];

  it("lists pinned folders first, then recent ones newest first", () => {
    const lists = workspaceLists({
      current: "/work/glyph",
      pinned: ["/work/glyph", "/work/api", "/work/api"],
      buckets: [{ workspace_id: "/work/cli", last_ts: 4_000 }, { workspace_id: "/work/api", last_ts: 9_999 }, { workspace_id: "/work/private", last_ts: 8_000 }],
      sessions,
      recordingEnabled: (path) => path !== "/work/private",
    });
    expect(lists.pinned.map((entry) => [entry.name, entry.current])).toEqual([["glyph", true], ["api", false]]);
    // Timeline seconds become milliseconds; a paused timeline and archived chats add nothing.
    expect(lists.recent.map((entry) => [entry.path, entry.lastUsed])).toEqual([["/work/web", 5_000_000], ["/work/cli", 4_000_000]]);
  });

  it("keeps the current folder reachable before anything recorded it", () => {
    const lists = workspaceLists({ current: "/work/new", pinned: [], buckets: [], sessions: [], recordingEnabled: () => true });
    expect(lists.recent).toEqual([{ path: "/work/new", name: "new", lastUsed: null, current: true }]);
    expect(workspaceLists({ current: "", pinned: [], buckets: [], sessions: [], recordingEnabled: () => true })).toEqual({ pinned: [], recent: [] });
  });
});

describe("pick up here", () => {
  // Local mid-afternoon, so "1 h ago" stays today in every time zone.
  const now = at(15).getTime();
  const task = (status: "running" | "paused" | "completed" | "stopped", updatedAt: number) => ({
    id: "t", objective: `Fix ${status}`, workspacePath: "/work/glyph", status, createdAt: 0, updatedAt, events: [],
  });

  it("lists unfinished tasks without resuming them, and conversations by title only", () => {
    const sessions = [
      session({ id: "a", name: "Paused task", messages: [message], task: task("paused", now - 120_000), updatedAt: now - 120_000 }),
      session({ id: "b", name: "Done task", messages: [message], task: task("completed", now - 60_000), updatedAt: now - 60_000 }),
      session({ id: "c", name: "Ports", messages: [message], source: "terminal", tabId: 3, updatedAt: now - 30_000 }),
      session({ id: "d", name: "Empty", messages: [], updatedAt: now }),
      session({ id: "e", name: "Archived", messages: [message], archived: true, updatedAt: now }),
      session({ id: "f", name: "Review", messages: [message], workspacePath: "/work/api", updatedAt: now - 3_600_000 }),
    ];
    expect(unfinishedTasks(sessions, now)).toEqual([
      { kind: "task", id: "a", title: "Fix paused", detail: "Task · Paused · 2 min ago", at: now - 120_000 },
    ]);
    const conversations = recentConversations(sessions, now);
    expect(conversations.map((item) => [item.id, item.detail])).toEqual([
      ["c", "Terminal chat · just now"],
      ["b", "Ask Glyph · 1 min ago"],
      ["f", "api · 1 h ago"],
    ]);
    expect(JSON.stringify(conversations)).not.toContain("hello");
  });

  it("lists notes and saved workflows, never single saved commands", () => {
    expect(recentNotes([{ path: "/notes/Deploy plan.md", openedAt: now - 60_000 }, { path: "/notes/old.md" }], now)).toEqual([
      { kind: "note", id: "/notes/Deploy plan.md", title: "Deploy plan", detail: "Note · 1 min ago", at: now - 60_000 },
      { kind: "note", id: "/notes/old.md", title: "old", detail: "Note", at: null },
    ]);
    expect(savedWorkflows([
      { id: "w1", name: "Release", steps: ["npm test", "npm run build"] },
      { id: "c1", name: "ls", steps: ["ls"], kind: "command" },
      { id: "w2", name: "Lint", steps: ["npm run lint"] },
    ]).map((item) => [item.title, item.detail])).toEqual([["Release", "2 steps"], ["Lint", "1 step"]]);
  });
});

describe("changed files", () => {
  it("names a change with the letter Files and the Working Set use", () => {
    const file = (index: string, work: string, conflicted = false) => ({ index, work, conflicted });
    expect(changedFileCode(file(" ", "M"))).toBe("M");
    expect(changedFileCode(file("M", " "))).toBe("M");
    // The work tree's change comes first, as in Files.
    expect(changedFileCode(file("A", "M"))).toBe("M");
    expect(changedFileCode(file("R", " "))).toBe("R");
    expect(changedFileCode(file(" ", "D"))).toBe("D");
    expect(changedFileCode(file("?", "?"))).toBe("U");
    expect(changedFileCode(file("U", "U", true))).toBe("!");
    expect(changedFileCode(file("A", "A", true))).toBe("!");
  });
});
