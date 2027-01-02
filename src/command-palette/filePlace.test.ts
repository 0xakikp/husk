import { describe, expect, it } from "vitest";
import { fileMatches, fileViews, type FileRef } from "./filePlace";

const RELAY = { root: "/Users/sam/code/relay", home: "/Users/sam" };
const places = (files: FileRef[], context = RELAY) => fileViews(files, context).map((view) => view && view.place.text);
const place = (path: string, context = RELAY, host?: string) => places([{ path, host }], context)[0];

describe("a file's place", () => {
  it("is its folder inside the workspace, or the workspace's name at its root", () => {
    expect(place("/Users/sam/code/relay/src/cache/index.ts")).toBe("src/cache");
    expect(place("/Users/sam/code/relay/README.md")).toBe("relay");
    // Workspace search reports paths that are already relative.
    expect(place("src/cache/index.ts")).toBe("src/cache");
    expect(place("README.md")).toBe("relay");
    expect(place("/Users/sam/code/relay/README.md", { ...RELAY, root: "/Users/sam/code/relay/" })).toBe("relay");
  });

  it("never takes a sibling folder with the same beginning for the workspace", () => {
    expect(place("/Users/sam/code/relay-web/src/index.ts")).toBe("~/code/relay-web/src");
  });

  it("outside the workspace starts at home, or at the root of the disk", () => {
    expect(place("/Users/sam/notes/todo.md")).toBe("~/notes");
    expect(place("/Users/sam/.zshrc")).toBe("~");
    expect(place("/etc/hosts")).toBe("/etc");
    expect(place("/hosts")).toBe("/");
    expect(place("/Users/samantha/x.md")).toBe("/Users/samantha");
    expect(place("/Users/sam/notes/todo.md", { root: "", home: "" })).toBe("/Users/sam/notes");
  });

  it("loses folders from its middle when it is long, never its start or its own folder", () => {
    expect(place("packages/workspace/src/components/navigation/deeply/nested/view.tsx")).toBe("packages/…/navigation/deeply/nested");
    expect(place("/Users/sam/.config/relay/environments/production/deploy.toml")).toBe("~/…/relay/environments/production");
    expect(place("/opt/vendor/some-long-product/releases/current/config/app.toml")).toBe("/opt/…/releases/current/config");
    expect(place("/srv/apps/some-long-product/releases/current/config/app.toml", RELAY, "deploy@production")).toBe("deploy@production:/srv/…/config");
  });

  it("keeps a remote file's host, and never reads its path as a local one", () => {
    expect(place("/srv/relay/app.conf", RELAY, "deploy@prod")).toBe("deploy@prod:/srv/relay");
    expect(place("/Users/sam/code/relay/index.ts", RELAY, "deploy@prod")).toBe("deploy@prod:/Users/sam/code/relay");
    expect(fileViews([{ path: "/srv/app.conf", host: "deploy@prod" }], RELAY)[0]).toMatchObject({ name: "app.conf", full: "deploy@prod:/srv/app.conf" });
  });

  it("reads Windows drives, shares and separators", () => {
    const windows = { root: "C:\\Users\\sam\\relay", home: "C:\\Users\\sam" };
    expect(place("C:\\Users\\sam\\relay\\src\\cache\\index.ts", windows)).toBe("src\\cache");
    expect(place("c:\\users\\sam\\relay\\README.md", windows)).toBe("relay");
    expect(place("src\\cache\\index.ts", windows)).toBe("src\\cache");
    expect(place("C:\\Users\\sam\\notes\\todo.md", windows)).toBe("~\\notes");
    expect(place("D:\\data\\todo.md", windows)).toBe("D:\\data");
    expect(place("\\\\server\\share\\docs\\README.md", windows)).toBe("\\\\server\\share\\docs");
    expect(place("C:/Users/sam/relay/src/index.ts", { root: "C:/Users/sam/relay", home: "C:/Users/sam" })).toBe("src");
    // On other systems a backslash is part of the name.
    expect(fileViews([{ path: "/Users/sam/code/relay/a\\b.ts" }], RELAY)[0]?.name).toBe("a\\b.ts");
  });

  it("names the whole path, absolute when the workspace is known", () => {
    expect(fileViews([{ path: "src/index.ts" }], RELAY)[0]).toMatchObject({ name: "index.ts", full: "/Users/sam/code/relay/src/index.ts" });
    expect(fileViews([{ path: "src/index.ts" }], { root: "", home: "" })[0]).toMatchObject({ full: "src/index.ts", place: { text: "src" } });
    expect(fileViews([{ path: "index.ts" }], { root: "", home: "" })[0]?.place.text).toBe("");
  });

  it("is nothing for what is not a file", () => {
    expect(fileViews([{ path: "" }, { path: "src/" }, { path: "/" }], RELAY)).toEqual([null, null, null]);
  });
});

describe("files that would look the same", () => {
  it("get longer places until they differ", () => {
    const deep = (middle: string) => `packages/${middle}/source/components/navigation/shared/index.ts`;
    const [first, second] = places([{ path: deep("client") }, { path: deep("server") }]);
    expect(first).not.toBe(second);
    expect(first).toContain("client");
    expect(second).toContain("server");
    // A file that was never in doubt keeps its short place.
    expect(places([{ path: deep("client") }, { path: deep("server") }, { path: deep("client").replace("index", "other") }])[2]).toBe("packages/…/navigation/shared");
  });

  it("tell the workspace's root from a folder of the same name", () => {
    expect(places([{ path: "README.md" }, { path: "relay/README.md" }])).toEqual(["~/code/relay", "relay/relay"]);
  });

  it("stop at the whole path, and leave one file listed twice alone", () => {
    expect(places([{ path: "src/index.ts" }, { path: "src/index.ts" }])).toEqual(["src", "src"]);
    const same = places([{ path: "/Users/sam/notes/a.md" }, { path: "/Users/sam/notes/a.md", host: "box" }]);
    expect(same).toEqual(["~/notes", "box:/Users/sam/notes"]);
  });
});

describe("a match in a file row", () => {
  const indices = (text: string, query: string) => {
    const at = text.toLowerCase().indexOf(query.toLowerCase());
    return at < 0 ? [] : Array.from({ length: query.length }, (_, index) => at + index);
  };
  const marked = (path: string, query: string, context = RELAY) => {
    const view = fileViews([{ path }], context)[0]!;
    const { name, place } = fileMatches(view, query, indices);
    return { name: name.map((index) => view.name[index]).join(""), place: place.map((index) => view.place.text[index]).join("") };
  };

  it("spans the folder and the name, and prefers the name", () => {
    expect(marked("src/components/Button.tsx", "components/bu")).toEqual({ place: "components", name: "Bu" });
    expect(marked("src/cache/cache.ts", "cache")).toEqual({ place: "", name: "cache" });
    expect(marked("src/cache/index.ts", "src/ca")).toEqual({ place: "src/ca", name: "" });
  });

  it("finds the workspace's own name, and marks nothing in a folder that is not shown", () => {
    expect(marked("README.md", "relay")).toEqual({ place: "relay", name: "" });
    expect(marked("README.md", "code")).toEqual({ place: "", name: "" });
    expect(marked("/Users/sam/.config/relay/environments/production/deploy.toml", "production")).toEqual({ place: "production", name: "" });
  });
});
