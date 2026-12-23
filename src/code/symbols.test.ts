import { describe, expect, it } from "vitest";
import { extractSymbols, projectOutline, scoreSymbol, searchSymbols, workspaceSymbols, type CodeSymbol } from "./symbols";

const file = (path: string, text: string) => ({ path, lines: text.split("\n") });
const brief = (symbols: CodeSymbol[]) => symbols.map((s) => `${s.kind}:${s.container ? `${s.container}.` : ""}${s.name}@${s.line}${s.exported ? "+" : ""}`);

describe("extractSymbols", () => {
  it("reads TypeScript declarations, components and class members", () => {
    const ts = file("src/relay/router.ts", [
      "import { x } from './x';",
      "export interface Route { path: string }",
      "export type Handler<T> = (req: T) => void;",
      "export enum Method { Get, Post }",
      "const LIMIT = 10;",
      "export const useRouter = () => {",
      "  if (ready) {",
      "    call(thing) {",
      "  }",
      "};",
      "export const RouteList = memo(() => null);",
      "export default class Router {",
      "  private cache = new Map();",
      "  async resolve(path: string): Promise<Route> {",
      "    for (const r of routes) {",
      "    }",
      "  }",
      "  #evict() {",
      "  }",
      "}",
      "/* function commented() {} */",
      "// function alsoCommented() {}",
      "export async function* stream() {}",
    ].join("\n"));
    expect(brief(extractSymbols(ts))).toEqual([
      "interface:Route@2+",
      "type:Handler@3+",
      "enum:Method@4+",
      "const:LIMIT@5",
      "function:useRouter@6+",
      "component:RouteList@11+",
      "class:Router@12+",
      "method:Router.resolve@14",
      "method:Router.#evict@18",
      "function:stream@23+",
    ]);
  });

  it("reads Python, Rust and Go with their own export rules", () => {
    expect(brief(extractSymbols(file("relay/cache.py", "# def nope():\nclass Cache:\n    def get(self, key):\n        pass\n    def _evict(self):\n        pass\n\ndef _helper():\n    pass\nasync def warm():\n    pass")))).toEqual([
      "class:Cache@2+", "method:Cache.get@3+", "method:Cache._evict@5", "function:_helper@8", "function:warm@10+",
    ]);
    expect(brief(extractSymbols(file("src/cache.rs", "pub struct Cache {\n    map: Map,\n}\nimpl Cache {\n    pub fn get(&self) {}\n    fn evict(&mut self) {}\n}\npub(crate) trait Store {}\nconst MAX_SIZE: usize = 4;\nfn main() {}")))).toEqual([
      "struct:Cache@1+", "method:Cache.get@5+", "method:Cache.evict@6", "trait:Store@8+", "const:MAX_SIZE@9", "function:main@10",
    ]);
    expect(brief(extractSymbols(file("cache.go", "type Cache struct {\n}\ntype store interface {}\nfunc (c *Cache) Get() {}\nfunc helper() {}")))).toEqual([
      "struct:Cache@1+", "interface:store@3", "method:Get@4+", "function:helper@5",
    ]);
  });

  it("ignores unknown languages and overlong lines", () => {
    expect(extractSymbols(file("README.md", "function x() {}"))).toEqual([]);
    expect(extractSymbols(file("a.ts", `export function ${"x".repeat(500)}() {}`))).toEqual([]);
  });
});

describe("searchSymbols", () => {
  const index = new Map([
    ["a", { path: "src/terminal/useTerminalTabs.ts", lines: ["export function useTerminalTabs() {}", "function useTabsInternal() {}"] }],
    ["b", { path: "src/terminal/useTerminalTabs.test.ts", lines: ["export function useTerminalTabsFixture() {}"] }],
    ["c", { path: "src/terminal/tabs.ts", lines: ["export const TAB_LIMIT = 4;", "export class TabStore {}"] }],
  ]);
  const symbols = workspaceSymbols(index);

  it("ranks exact, prefix, initials, substring and subsequence matches", () => {
    expect(searchSymbols("useTerminalTabs", symbols).map((s) => s.name)[0]).toBe("useTerminalTabs");
    expect(searchSymbols("utt", symbols).map((s) => s.name)[0]).toBe("useTerminalTabs");
    expect(searchSymbols("store", symbols).map((s) => s.name)).toEqual(["TabStore"]);
    expect(searchSymbols("zzz", symbols)).toEqual([]);
  });

  it("prefers source over tests and exported over internal", () => {
    const names = searchSymbols("useTerminal", symbols).map((s) => s.name);
    expect(names.indexOf("useTerminalTabs")).toBeLessThan(names.indexOf("useTerminalTabsFixture"));
    expect(scoreSymbol("", symbols[0])).toBe(0);
  });

  it("caches symbols per indexed entry", () => {
    expect(workspaceSymbols(index)).toEqual(symbols);
    expect(workspaceSymbols(null)).toEqual([]);
  });

  it("summarises exported top-level declarations within a budget, without tests", () => {
    const outline = projectOutline(symbols);
    expect(outline).toContain("src/terminal/tabs.ts: TAB_LIMIT (constant), TabStore (class)");
    expect(outline).toContain("src/terminal/useTerminalTabs.ts: useTerminalTabs (function)");
    expect(outline).not.toContain("Fixture");
    expect(projectOutline(symbols, 10)).toMatch(/^… 2 more files$/);
  });
});
