import { describe, expect, it } from "vitest";
import { engineCapabilities, engineKind } from "./engineCapabilities";
import { PROVIDERS } from "./providers";

const rows = (id: string) => Object.fromEntries(engineCapabilities(PROVIDERS.find((provider) => provider.id === id)!).map((row) => [row.name, row.value]));

describe("what each engine can do in Glyph (10C, roadmap §6)", () => {
  it("names every provider's kind from how Glyph runs it", () => {
    for (const provider of PROVIDERS) {
      expect(engineKind(provider)).toBe(provider.kind === "cli" ? "cli" : provider.id === "local" ? "local" : "api");
      expect(engineCapabilities(provider).length).toBeGreaterThan(5);
    }
  });

  it("gives a signed-in CLI no Glyph tools, no images and no start where the work is protected", () => {
    for (const id of PROVIDERS.filter((provider) => provider.kind === "cli").map((provider) => provider.id)) {
      const cli = rows(id);
      expect(cli.actions).toMatch(/^proposals only/);
      expect(cli.its_own_tools).toContain("cannot enforce");
      expect(cli.images).toBe("not sent");
      expect(cli.production_protected).toBe("does not start there");
      expect(cli.conversation).toContain("the CLI's sessions are not used");
    }
  });

  it("gives API and local models Glyph's tools under the Production Guard, and only analysis where protected", () => {
    for (const id of PROVIDERS.filter((provider) => provider.kind !== "cli").map((provider) => provider.id)) {
      const model = rows(id);
      expect(model.actions).toContain("Production Guard");
      expect(model.production_protected).toBe("analysis and reviewed suggestions only");
      expect(model.its_own_tools).toBeUndefined();
    }
    expect(rows("local").engine).toBe("a model server you name, OpenAI-compatible");
  });
});
