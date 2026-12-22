import { expect, it, vi } from "vitest";

vi.mock("@/tools", () => ({ detectInstalled: vi.fn(async () => ({})) }));
import { remoteScriptSource } from "./SetupAssistantDialog";

it("names the host of every copied command that pipes a remote script into a shell", () => {
  expect(remoteScriptSource('sh -c "$(curl -fsSL https://raw.githubusercontent.com/ohmyzsh/ohmyzsh/master/tools/install.sh)"')).toBe("raw.githubusercontent.com");
  expect(remoteScriptSource("curl -sS https://starship.rs/install.sh | sh")).toBe("starship.rs");
  expect(remoteScriptSource("curl -sS https://webinstall.dev/k9s | bash")).toBe("webinstall.dev");
  expect(remoteScriptSource("curl https://mise.run | sh")).toBe("mise.run");
  expect(remoteScriptSource("curl --proto '=https' --tlsv1.2 -sSf https://setup.atuin.sh | sh")).toBe("setup.atuin.sh");
});

it("does not flag package-manager installs or signed repository setup", () => {
  expect(remoteScriptSource("brew install starship")).toBeNull();
  expect(remoteScriptSource("git clone --depth=1 https://github.com/romkatv/powerlevel10k.git ~/p10k")).toBeNull();
  expect(remoteScriptSource("curl -fsSL https://repo.charm.sh/apt/gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/charm.gpg")).toBeNull();
});
