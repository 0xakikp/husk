import { describe, expect, it, vi } from "vitest";

vi.mock("../editor/monacoEnv", () => ({ monaco: {} }));

import { languageFor } from "../editor/languages";
import manifest from "./servers.json";
import {
  BUILTIN_ADAPTERS, adapterForPath, adapterVerification, allAdapters, languageIdFor, serverEnabled, validateLanguageServerSettings, VERIFIED,
} from "./registry";

describe("built-in manifest", () => {
  it("covers every language the editor promises (Phase 10A brief)", () => {
    const wanted: Record<string, string> = {
      TypeScript: "a.ts", JavaScript: "a.js", Rust: "a.rs", Kotlin: "a.kt", Python: "a.py", Go: "a.go", Java: "A.java", C: "a.c", "C++": "a.cpp",
      "C#": "a.cs", Swift: "a.swift", PHP: "a.php", Ruby: "a.rb", Lua: "a.lua", Bash: "a.sh", HTML: "a.html", CSS: "a.css", JSON: "a.json",
      YAML: "a.yaml", Terraform: "main.tf", Dockerfile: "Dockerfile", SQL: "a.sql", Vue: "a.vue", Svelte: "a.svelte", Dart: "a.dart", Zig: "a.zig",
    };
    for (const [language, file] of Object.entries(wanted)) {
      expect(adapterForPath(`/w/${file}`, BUILTIN_ADAPTERS), language).not.toBeNull();
    }
  });

  it("has unique ids, safe executable names and fixed arguments", () => {
    const ids = manifest.servers.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const server of BUILTIN_ADAPTERS) {
      expect(server.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(server.launch.length).toBeGreaterThan(0);
      for (const candidate of server.launch) {
        // Bare names only: the native side resolves them on PATH and refuses
        // shells and wrappers.
        expect(candidate.command, server.id).toMatch(/^[A-Za-z0-9._+-]+$/);
        expect(candidate.args.every((arg) => typeof arg === "string" && !/[;&|`$<>]/.test(arg)), server.id).toBe(true);
      }
      expect(server.install, server.id).toBeTruthy();
      expect(server.homepage, server.id).toMatch(/^https:\/\//);
    }
  });

  it("opens every served file type in a real editor language", () => {
    for (const server of BUILTIN_ADAPTERS) {
      for (const extension of server.extensions) expect(languageFor(`/w/file.${extension}`), `${server.id} .${extension}`).not.toBe("plaintext");
      for (const name of server.fileNames ?? []) expect(languageFor(`/w/${name}`), `${server.id} ${name}`).not.toBe("plaintext");
    }
    expect(languageFor("/w/Dockerfile.dev")).toBe("dockerfile");
    expect(languageFor("/w/README")).toBe("plaintext");
  });

  it("marks nothing verified without a recorded integration run", () => {
    for (const server of BUILTIN_ADAPTERS) {
      const record = VERIFIED[server.id];
      expect(adapterVerification(server)).toBe(record?.level ?? "unverified");
      if (record) expect(record.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(adapterVerification({ ...BUILTIN_ADAPTERS[0], custom: true })).toBe("unverified");
  });
});

describe("lookup", () => {
  it("prefers exact file names, then extensions, and custom servers over built-ins", () => {
    expect(adapterForPath("/w/go.mod", BUILTIN_ADAPTERS)?.id).toBe("gopls");
    expect(adapterForPath("/w/Containerfile", BUILTIN_ADAPTERS)?.id).toBe("dockerfile");
    expect(adapterForPath("/w/Dockerfile.prod", BUILTIN_ADAPTERS)?.id).toBe("dockerfile");
    const settings = validateLanguageServerSettings({ custom: [{ id: "my-ts", name: "Mine", extensions: ["ts"], command: "my-ts-ls", args: [] }] });
    expect(adapterForPath("/w/a.ts", allAdapters(settings))?.id).toBe("my-ts");
    expect(adapterForPath("/w/a.unknown", BUILTIN_ADAPTERS)).toBeNull();
  });

  it("gives servers the language ids they key behaviour on", () => {
    expect(languageIdFor("/w/a.tsx", "typescript")).toBe("typescriptreact");
    expect(languageIdFor("/w/a.jsx", "javascript")).toBe("javascriptreact");
    expect(languageIdFor("/w/a.sh", "shell")).toBe("shellscript");
    expect(languageIdFor("/w/main.tf", "hcl")).toBe("terraform");
    expect(languageIdFor("/w/x.tfvars", "hcl")).toBe("terraform-vars");
    expect(languageIdFor("/w/go.mod", "gomod")).toBe("go.mod");
    expect(languageIdFor("/w/a.mm", "objective-c")).toBe("objective-cpp");
    expect(languageIdFor("/w/a.rs", "rust")).toBe("rust");
  });

  it("switches servers per settings; HTML, CSS and JSON start off (Monaco's own support stays)", () => {
    const html = BUILTIN_ADAPTERS.find((a) => a.id === "html")!;
    const rust = BUILTIN_ADAPTERS.find((a) => a.id === "rust-analyzer")!;
    const none = validateLanguageServerSettings(undefined);
    expect(serverEnabled(html, none)).toBe(false);
    expect(serverEnabled(rust, none)).toBe(true);
    const settings = validateLanguageServerSettings({ overrides: { html: { enabled: true }, "rust-analyzer": { enabled: false } } });
    expect(serverEnabled(html, settings)).toBe(true);
    expect(serverEnabled(rust, settings)).toBe(false);
  });

  it("applies a command override as the only launch candidate", () => {
    const settings = validateLanguageServerSettings({ overrides: { python: { command: "/opt/py/bin/pylsp", args: [] } } });
    expect(allAdapters(settings).find((a) => a.id === "python")!.launch).toEqual([{ command: "/opt/py/bin/pylsp", args: [] }]);
  });
});

describe("settings validation", () => {
  it("keeps valid fields and drops everything else", () => {
    const result = validateLanguageServerSettings({
      overrides: { "rust-analyzer": { enabled: false, command: " ra ", args: ["--x"], extra: 1 }, unknown: { enabled: true }, gopls: "bad" },
      custom: [
        { id: "nim", name: "Nim", extensions: [".NIM", "nims", "bad ext"], command: "nimlangserver", args: [] },
        { id: "rust-analyzer", name: "Clash", extensions: ["rs"], command: "x", args: [] },
        { id: "Bad Id", name: "x", extensions: ["x"], command: "x", args: [] },
        { id: "empty", name: "Empty", extensions: [], command: "x", args: [] },
        { id: "nl", name: "Newline", extensions: ["x"], command: "x\ny", args: [] },
      ],
      idleMinutes: 9999,
    });
    expect(result.overrides).toEqual({ "rust-analyzer": { enabled: false, command: "ra", args: ["--x"] } });
    expect(result.custom).toEqual([{ id: "nim", name: "Nim", extensions: ["nim", "nims"], command: "nimlangserver", args: [] }]);
    expect(result.idleMinutes).toBe(240);
    expect(validateLanguageServerSettings("nonsense")).toEqual({ overrides: {}, custom: [], idleMinutes: 10 });
  });
});
