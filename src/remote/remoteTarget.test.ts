// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn(async () => []);
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...(args as [])) }));
vi.mock("./connectionManager", async (original) => ({
  ...(await original<typeof import("./connectionManager")>()),
  getConnectionByHost: (host: string) => host === "saved" ? { id: "1", name: "Saved", host: "saved", user: "deploy", port: 2200, authType: "key", privateKeyPath: "/keys/saved", jumpHost: "bastion", tags: [], connectCount: 0 } : undefined,
}));

import { parseRemoteTargetLabel, parseSshShellCommand, remoteLabelForHost, remoteTargetLabel, rememberRemoteTarget, resolveRemoteTarget } from "./remoteTarget";
import { sshReadDir } from "./remoteFs";

beforeEach(() => invoke.mockClear());

describe("remote target labels", () => {
  it("round-trip the user, host, port and jump host, and nothing else", () => {
    const label = remoteTargetLabel({ host: "prod", user: "deploy", port: 2222, jumpHost: "ops@bastion:22", identityFile: "/k" });
    expect(label).toBe("deploy@prod:2222 via ops@bastion:22");
    expect(parseRemoteTargetLabel(label)).toEqual({ host: "prod", user: "deploy", port: 2222, jumpHost: "ops@bastion:22" });
    expect(parseRemoteTargetLabel("prod")).toEqual({ host: "prod" });
    expect(parseRemoteTargetLabel("[::1]:22")).toEqual({ host: "[::1]", port: 22 });
    for (const bad of ["", "-oProxyCommand=x", "prod via", "prod; id", "a b", "deploy@prod:99999"]) expect(parseRemoteTargetLabel(bad), bad).toBeNull();
  });

  it("remembers identity files for this launch only, and resolves labels exactly or not at all", () => {
    const label = rememberRemoteTarget({ host: "prod", user: "deploy", identityFile: "/keys/prod" });
    expect(resolveRemoteTarget(label)).toEqual({ host: "prod", user: "deploy", identityFile: "/keys/prod" });
    expect(resolveRemoteTarget("other")).toEqual({ host: "other" });
    expect(() => resolveRemoteTarget("prod; id")).toThrow(/did not connect/);
  });

  it("gives a saved connection its full target and leaves an alias to the SSH config", () => {
    expect(remoteLabelForHost("saved")).toBe("deploy@saved:2200 via bastion");
    expect(resolveRemoteTarget("deploy@saved:2200 via bastion").identityFile).toBe("/keys/saved");
    expect(remoteLabelForHost("alias")).toBe("alias");
    expect(remoteLabelForHost("bad host")).toBeNull();
  });
});

describe("reading an interactive ssh command", () => {
  it("carries -l, -p, -J and -i, attached or separate, and the ssh:// form", () => {
    expect(parseSshShellCommand("ssh -p 2222 -l deploy -J bastion -i ~/.ssh/k prod")).toEqual({ remote: true, label: "deploy@prod:2222 via bastion" });
    expect(parseSshShellCommand("ssh -p2222 -ldeploy prod")).toEqual({ remote: true, label: "deploy@prod:2222" });
    expect(parseSshShellCommand("ssh -tt -A deploy@prod")).toEqual({ remote: true, label: "deploy@prod" });
    expect(parseSshShellCommand("ssh ssh://deploy@prod:2222/")).toEqual({ remote: true, label: "deploy@prod:2222" });
    expect(parseSshShellCommand("TERM=xterm command /usr/bin/ssh -- prod")).toEqual({ remote: true, label: "prod" });
    expect(parseSshShellCommand("mosh deploy@prod")).toEqual({ remote: true, label: "deploy@prod" });
    expect(parseSshShellCommand("mosh --ssh='ssh -p 2200 -J bastion' deploy@prod")).toEqual({ remote: true, label: "deploy@prod:2200 via bastion" });
    expect(parseSshShellCommand("ssh -o ServerAliveInterval=30 prod")).toEqual({ remote: true, label: "prod" });
    expect(resolveRemoteTarget("deploy@prod:2222 via bastion").identityFile).toBe("~/.ssh/k");
  });

  it("keeps the session remote but refuses a target when the command could go elsewhere", () => {
    for (const [command, reason] of [
      ["ssh -F ./config prod", /-F/], ["ssh -o ProxyCommand='nc x 22' prod", /ProxyCommand/], ["ssh -o HostName=other prod", /HostName/],
      ["ssh -S /tmp/sock prod", /control socket/], ["mosh --ssh='ssh -F x' prod", /-F/], ["mosh --ssh='rsh' prod", /mosh --ssh/], ["ssh -p abc prod", /not a number/],
      ["ssh -l a b@prod", /two different users/], ["ssh -p 22 ssh://prod:23", /two different ports/], ["ssh -vp 22 prod", /combined/], ["ssh -p", /incomplete/], ["ssh", /names no host/],
    ] as const) {
      const parsed = parseSshShellCommand(command);
      expect(parsed, command).toMatchObject({ remote: true, label: null });
      expect((parsed as { reason: string }).reason, command).toMatch(reason);
    }
    expect(parseSshShellCommand("scp a prod:b")).toEqual({ remote: false });
    expect(parseSshShellCommand("ssh prod; rm -rf /")).toEqual({ remote: true, label: null, reason: expect.stringMatching(/hostname|valid/i) });
  });
});

describe("remote file operations", () => {
  it("hand the native side the resolved target, never a bare name", async () => {
    await sshReadDir("deploy@prod:2222 via bastion", "/srv");
    expect(invoke).toHaveBeenCalledWith("ssh_read_dir", { target: { host: "prod", user: "deploy", port: 2222, jumpHost: "bastion", identityFile: "~/.ssh/k" }, path: "/srv" });
  });

  it("refuse before connecting when the label cannot be resolved", async () => {
    await expect(sshReadDir("prod -oProxyCommand=x", "/")).rejects.toThrow(/did not connect/);
    expect(invoke).not.toHaveBeenCalled();
  });
});
