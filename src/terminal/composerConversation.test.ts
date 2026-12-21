import { expect, it } from "vitest";
import { createSession, getActiveSessionId, getSession, updateSession } from "../ai/sessionStore";
import { createFullComposerConversation } from "./composerConversation";

it("starts a distinct full-screen chat without clearing the previous messages or draft", () => {
  const previous = createSession({ workspacePath: "/workspace", workspaceEditAccess: true });
  updateSession(previous.id, (session) => ({ ...session, input: "Unsent draft", messages: [{ role: "user", content: "Keep this history" }] }));
  const before = getSession(previous.id);
  const created = createFullComposerConversation(before);
  expect(created.id).not.toBe(previous.id);
  expect(getActiveSessionId()).toBe(created.id);
  expect(getSession(previous.id)).toEqual(before);
  expect(created).toMatchObject({ source: "ai-tab", workspacePath: "/workspace", messages: [], input: "" });
  expect(created.workspaceEditAccess).toBeUndefined();
  expect(created.task).toBeUndefined();
});

it("preserves an explicit remote scope without borrowing the currently focused terminal", () => {
  const previous = createSession({ remoteWorkspace: { kind: "ssh", host: "staging", path: "/srv/project" }, workspaceEditAccess: true });
  const created = createFullComposerConversation(previous);
  expect(created.remoteWorkspace).toEqual(previous.remoteWorkspace);
  expect(created.workspacePath).toBeUndefined();
  expect(created.workspaceEditAccess).toBeUndefined();
});
