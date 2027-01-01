// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { connectionInheritsSshConfig, type SshConnection } from "./connectionManager";

const legacy: SshConnection = {
  id: "imported", name: "Home", host: "houseofaki", port: 22, user: "",
  authType: "agent", tags: ["ssh-config"], connectCount: 0,
};

describe("SSH-config profile inheritance", () => {
  it("recognizes only the untouched legacy import shape", () => {
    expect(connectionInheritsSshConfig(legacy)).toBe(true);
    expect(connectionInheritsSshConfig({ ...legacy, name: "Renamed", color: "#3b82f6", connectCount: 10 })).toBe(true);
  });

  it.each<Partial<SshConnection>>([
    { tags: [] }, { user: "deploy" }, { port: 1243 }, { authType: "key" },
    { authType: "password" }, { privateKeyPath: "/fixture/key" }, { jumpHost: "bastion" },
  ])("preserves customized legacy and manual profile settings: %j", (custom) => {
    expect(connectionInheritsSshConfig({ ...legacy, ...custom })).toBe(false);
  });

  it("honors the explicit inheritance choice rather than re-inferring it from tags", () => {
    expect(connectionInheritsSshConfig({ ...legacy, inheritSshConfig: false })).toBe(false);
    expect(connectionInheritsSshConfig({ ...legacy, inheritSshConfig: true, user: "inactive-manual-user", port: 1243, tags: [] })).toBe(true);
  });
});

describe("saved SSH passwords and passphrases (infrastructure review)", () => {
  it("are removed from storage on load, keeping the profile a customized one", async () => {
    const key = "huskv2.ssh.connections";
    localStorage.setItem(key, JSON.stringify({ connections: [{ ...legacy, password: "fixture-password", passphrase: "fixture-passphrase" }], portForwards: [] }));
    vi.resetModules();
    const store = await import("./connectionManager");
    const [loaded] = store.getConnections();
    expect(loaded).not.toHaveProperty("password");
    expect(loaded).not.toHaveProperty("passphrase");
    expect(store.connectionInheritsSshConfig(loaded)).toBe(false);
    expect(localStorage.getItem(key)).not.toContain("fixture-pass");
    localStorage.removeItem(key);
  });
});
