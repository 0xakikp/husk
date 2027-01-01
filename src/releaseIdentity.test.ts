import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/* People see Glyph. Installed HUSK copies, their data and their updates rely
   on the identities below, so changing one breaks an upgrade
   (docs/design-transformation/GLYPH_REPOSITORY_MIGRATION.md). */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bytes = (path: string) => readFileSync(join(root, path));
// Text as committed: a Windows checkout may turn LF into CRLF.
const read = (path: string) => bytes(path).toString("utf8").replace(/\r\n/g, "\n");
const sha = (path: string) => createHash("sha256").update(bytes(path)).digest("hex");
const config = JSON.parse(read("src-tauri/tauri.conf.json"));

describe("release identity", () => {
  it("shows Glyph and keeps HUSK's identifiers", () => {
    expect(config.productName).toBe("Glyph");
    expect(config.app.windows[0].title).toBe("Glyph");
    expect(read("index.html")).toContain("<title>Glyph</title>");
    // Application data, WebKit storage and the keychain follow the identifier.
    expect(config.identifier).toBe("com.akikp.husk");
    // The executable stays husk: restart paths, shell integration, and no
    // bare glyph command.
    expect(config.mainBinaryName).toBeUndefined();
    expect(read("src-tauri/Cargo.toml")).toMatch(/^\[package\]\nname = "husk"$/m);
  });

  it("lets installers replace HUSK in place where they can", () => {
    // uuid5(DNS, "husk.exe.app.x64"), Tauri's default for the old name.
    expect(config.bundle.windows.wix.upgradeCode).toBe("13fe2d3d-bc54-5e23-b6c7-095fb6d1ff03");
    expect(config.bundle.linux.deb).toMatchObject({ conflicts: ["husk"], replaces: ["husk"] });
    expect(config.bundle.linux.rpm).toMatchObject({ obsoletes: ["husk"] });
  });

  it("keeps the update key and the address HUSK 0.8 reads", () => {
    const key = Buffer.from(config.plugins.updater.pubkey, "base64").toString("utf8");
    expect(key).toContain("minisign public key: 1FD75FEA2038A6AE");
    expect(config.plugins.updater.endpoints).toEqual([
      "https://github.com/0xakikp/glyph/releases/latest/download/latest.json",
      "https://github.com/0xakikp/husk/releases/latest/download/latest.json",
    ]);
  });

  it("ships the approved Glyph icons", () => {
    const names = readdirSync(join(root, "design/glyph/icons")).sort();
    expect(readdirSync(join(root, "src-tauri/icons")).sort()).toEqual(names);
    for (const name of names) expect(sha(`src-tauri/icons/${name}`), name).toBe(sha(`design/glyph/icons/${name}`));
    expect(sha("public/logo.png")).toBe(sha("design/glyph/public/logo.png"));
  });
});
