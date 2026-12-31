import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import { GlyphJsonSchemaValidator } from "./jsonSchemaValidator";

// Glyph's own connection (client.ts) gets the in-memory fixture in place of
// its Tauri process transport.
const linked = vi.hoisted(() => ({ next: null as unknown }));
vi.mock("./transport", () => ({
  TauriMcpTransport: class {
    constructor() {
      return linked.next as object;
    }
  },
}));

const validate = (schema: unknown, value: unknown) => new GlyphJsonSchemaValidator().getValidator(schema)(value);
const describeValue = (value: unknown) => JSON.stringify(value).slice(0, 120);
const ok = (schema: unknown, value: unknown) => expect(validate(schema, value), describeValue(value)).toMatchObject({ valid: true, data: value });
const bad = (schema: unknown, value: unknown, message?: string) => {
  const result = validate(schema, value);
  expect(result.valid, describeValue(value)).toBe(false);
  if (message) expect(result.errorMessage).toContain(message);
};

afterEach(() => { vi.restoreAllMocks(); });

describe("GlyphJsonSchemaValidator", () => {
  it("checks types, enums, constants and bounds", () => {
    const schema = { type: "object", required: ["count", "state"], properties: {
      count: { type: "integer", minimum: 0, maximum: 10 }, ratio: { type: "number", exclusiveMaximum: 1, multipleOf: 0.25 },
      state: { enum: ["ready", "busy"] }, kind: { const: "fixture" }, name: { type: "string", minLength: 1, maxLength: 3 },
      tags: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 2, uniqueItems: true }, note: { type: ["string", "null"] },
    } };
    ok(schema, { count: 3, state: "ready" });
    ok(schema, { count: 0, ratio: 0.75, state: "busy", kind: "fixture", name: "日本語", tags: ["a", "b"], note: null });
    bad(schema, { state: "ready" }, "missing count");
    bad(schema, { count: 1.5, state: "ready" }, "count must be integer");
    bad(schema, { count: 11, state: "ready" }, "at most 10");
    bad(schema, { count: 1, state: "gone" }, "allowed values");
    bad(schema, { count: 1, state: "ready", kind: "other" }, "required value");
    bad(schema, { count: 1, state: "ready", ratio: 1 }, "less than 1");
    bad(schema, { count: 1, state: "ready", ratio: 0.3 }, "multiple of 0.25");
    bad(schema, { count: 1, state: "ready", name: "four" }, "at most 3 characters");
    bad(schema, { count: 1, state: "ready", tags: [] }, "at least 1 items");
    bad(schema, { count: 1, state: "ready", tags: ["a", "a"] }, "repeat");
    bad(schema, { count: 1, state: "ready", tags: [1] }, "tags[0] must be string");
    bad(schema, { count: 1, state: "ready", note: 3 }, "string or null");
    bad(schema, [], "must be object");
  });

  it("checks additional properties, tuples, combinators and conditions", () => {
    const closed = { type: "object", properties: { a: { type: "string" } }, additionalProperties: false };
    ok(closed, { a: "x" });
    bad(closed, { a: "x", b: 1 }, "b is not allowed");
    ok({ type: "object", additionalProperties: { type: "number" } }, { x: 1, y: 2 });
    bad({ type: "object", additionalProperties: { type: "number" } }, { x: "1" }, "x must be number");
    ok({ prefixItems: [{ type: "string" }, { type: "number" }], items: false }, ["a", 1]);
    bad({ prefixItems: [{ type: "string" }, { type: "number" }], items: false }, ["a", 1, 2], "[2] is not allowed");
    ok({ items: [{ type: "string" }], additionalItems: { type: "number" } }, ["a", 2, 3]);
    ok({ anyOf: [{ type: "string" }, { type: "number" }] }, 3);
    bad({ anyOf: [{ type: "string" }, { type: "number" }] }, true, "none of the allowed forms");
    bad({ oneOf: [{ type: "number" }, { type: "integer" }] }, 3, "more than one form");
    ok({ oneOf: [{ type: "number" }, { type: "integer" }] }, 3.5);
    bad({ allOf: [{ minimum: 1 }, { maximum: 2 }] }, 3, "at most 2");
    bad({ not: { type: "null" } }, null, "not allowed");
    const conditional = { if: { properties: { kind: { const: "file" } } }, then: { required: ["path"] }, else: { required: ["url"] } };
    ok(conditional, { kind: "file", path: "/fixture" });
    bad(conditional, { kind: "file" }, "missing path");
    bad(conditional, { kind: "link" }, "missing url");
    bad(false, 1, "not allowed");
    ok(true, { anything: [1, 2] });
  });

  it("follows local references, including recursive ones", () => {
    const tree = { $ref: "#/$defs/node", $defs: { node: { type: "object", required: ["name"], properties: {
      name: { type: "string" }, "a/b~c": { type: "boolean" }, children: { type: "array", items: { $ref: "#/$defs/node" } },
    } } } };
    ok(tree, { name: "root", children: [{ name: "leaf", children: [] }] });
    bad(tree, { name: "root", children: [{ children: [] }] }, "children[0] is missing name");
    ok({ properties: { v: { $ref: "#/properties/w" }, w: { type: "string" } } }, { v: "x" });
    bad({ $ref: "#/$defs/a~1b~0c", $defs: { "a/b~c": { type: "string" } } }, 1, "must be string");
    ok({ $ref: "https://example.invalid/schema.json" }, 1); // Remote references are never fetched.
    ok({ $ref: "#/missing" }, 1);
  });

  it("does not run patterns or formats chosen by the server", () => {
    ok({ type: "string", pattern: "^(a+)+$", format: "email" }, "a".repeat(5_000) + "!");
    ok({ type: "object", patternProperties: { "^x": { type: "number" } }, additionalProperties: false }, { x: "not checked", y: 1 });
  });

  it("stops quickly on schemas built to branch without end and on very deep values, passing them unchecked", () => {
    const branching = { $defs: { x: { anyOf: [{ $ref: "#/$defs/x" }, { $ref: "#/$defs/x" }] } }, $ref: "#/$defs/x" };
    const started = Date.now();
    ok(branching, 1);
    expect(Date.now() - started).toBeLessThan(2_000);
    let deep: unknown = 0;
    for (let i = 0; i < 100; i++) deep = [deep];
    ok({ $defs: { n: { anyOf: [{ type: "string" }, { type: "array", items: { $ref: "#/$defs/n" } }] } }, $ref: "#/$defs/n" }, deep);
    // Two thousand distinct items need about two million comparisons: over
    // budget, so even a repeat at the very end goes unchecked.
    ok({ type: "array", uniqueItems: true }, Array.from({ length: 2_000 }, (_, index) => ({ index })));
    ok({ type: "array", uniqueItems: true }, [...Array.from({ length: 2_000 }, (_, index) => ({ index })), { index: 1_999 }]);
    // Shallow but wide: forty levels of two alternatives that all fail at the
    // bottom would take 2^40 checks without the step budget.
    const wide: Record<string, unknown> = { l40: { type: "string" } };
    for (let level = 0; level < 40; level++) wide[`l${level}`] = { anyOf: [{ $ref: `#/$defs/l${level + 1}` }, { $ref: `#/$defs/l${level + 1}` }] };
    const wideStarted = Date.now();
    ok({ $defs: wide, $ref: "#/$defs/l0" }, 1);
    expect(Date.now() - wideStarted).toBeLessThan(2_000);
    // A repeat found early is still reported.
    bad({ type: "array", uniqueItems: true }, Array.from({ length: 2_000 }, () => ({ same: true })), "repeat");
    // Within the budget, the same checks still apply.
    bad({ type: "array", uniqueItems: true }, Array.from({ length: 20 }, () => ({ same: true })), "repeat");
    bad({ $defs: { n: { anyOf: [{ type: "string" }, { type: "array", items: { $ref: "#/$defs/n" } }] } }, $ref: "#/$defs/n" }, [[0]], "none of the allowed forms");
    expect(validate({ type: "string", minLength: 1_000_000 }, "short").errorMessage!.length).toBeLessThanOrEqual(300);
  });

  it("never generates code", () => {
    const source = readFileSync(new URL("./jsonSchemaValidator.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(source).not.toMatch(/new Function|\beval\s*\(|Function\s*\(|setTimeout\s*\(\s*["'`]|new RegExp/);
  });
});

describe("the MCP client uses it", () => {
  async function fixtureServer(structuredContent: unknown) {
    const server = new Server({ name: "fixture-server", version: "1.0.0" }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{
      name: "count", inputSchema: { type: "object" },
      outputSchema: { type: "object", properties: { count: { type: "integer", minimum: 0 } }, required: ["count"] },
    }] }));
    server.setRequestHandler(CallToolRequestSchema, async () => ({ content: [{ type: "text", text: "counted" }], structuredContent }));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    return clientSide;
  }

  async function connect(structuredContent: unknown, validator?: GlyphJsonSchemaValidator) {
    const transport = await fixtureServer(structuredContent);
    const client = new Client({ name: "fixture-client", version: "1.0.0" }, validator ? { jsonSchemaValidator: validator } : undefined);
    await client.connect(transport);
    return client;
  }

  it("lists and calls tools with output schemas without the SDK's code-generating validator", async () => {
    const ajv = vi.spyOn(AjvJsonSchemaValidator.prototype, "getValidator");
    const client = await connect({ count: 2 }, new GlyphJsonSchemaValidator());
    await client.listTools();
    expect((await client.callTool({ name: "count", arguments: {} })).structuredContent).toEqual({ count: 2 });
    expect(ajv).not.toHaveBeenCalled();
    await client.close();

    const invalid = await connect({ count: -1 }, new GlyphJsonSchemaValidator());
    await invalid.listTools();
    await expect(invalid.callTool({ name: "count", arguments: {} })).rejects.toThrow(/count must be at least 0/);
    await invalid.close();

    // Control: without it, the SDK compiles the schema with Ajv.
    const defaults = await connect({ count: 2 });
    await defaults.listTools();
    expect(ajv).toHaveBeenCalled();
    await defaults.close();
  });

  it("is the validator Glyph's own MCP connection uses", async () => {
    const ajv = vi.spyOn(AjvJsonSchemaValidator.prototype, "getValidator");
    const { connectMcpServer, callMcpTool, disconnectMcpServer } = await import("./client");
    linked.next = await fixtureServer({ count: -1 });
    const tools = await connectMcpServer("fixture", "Fixture", {} as never, "fixture-config");
    expect(tools.map((tool) => [tool.name, tool.serverId])).toEqual([["count", "fixture"]]);
    await expect(callMcpTool("fixture", "count", {})).rejects.toThrow(/count must be at least 0/);
    expect(ajv).not.toHaveBeenCalled();
    await disconnectMcpServer("fixture");
  });
});
