import { describe, expect, it } from "vitest";
import {
  addressForField,
  addressKind,
  addressTitle,
  externalTarget,
  isLoopbackHost,
  looksSecretSegment,
  persistableAddress,
  withoutCredentials,
} from "./address";

describe("externalTarget", () => {
  it("hands only http and https to the system browser, without credentials", () => {
    expect(externalTarget("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(externalTarget("http://localhost:5173/")).toBe("http://localhost:5173/");
    expect(externalTarget("https://user:secret@example.com/")).toBe("https://example.com/");
    for (const value of [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "data:text/html,hi",
      "mailto:someone@example.invalid",
      "tel:123",
      "x-apple.systempreferences:com.apple.preference.security",
      "vscode://file/x",
      "ftp://example.com/",
      "blob:https://example.com/1",
      "localhost:5173",
      "",
      null,
      undefined,
    ]) {
      expect(externalTarget(value), String(value)).toBeNull();
    }
  });
});

describe("persistableAddress", () => {
  it("keeps web addresses without credentials, query or anything that may be a token", () => {
    expect(persistableAddress("http://user:pw@localhost:3000/a")).toBe("http://localhost:3000/a");
    expect(persistableAddress("http://localhost:8888/lab?token=fixture-not-a-real-token&tab=2")).toBe("http://localhost:8888/lab");
    expect(persistableAddress("https://example.com/cb?code=abc&state=x")).toBe("https://example.com/cb");
    // Names a list of secret-looking keys would miss.
    expect(persistableAddress("https://example.com/?refreshToken=fixture&clientSecret=fixture&u=fixture")).toBe("https://example.com/");
    expect(persistableAddress("https://example.com/app#access_token=fixture&type=bearer")).toBe("https://example.com/app");
    expect(persistableAddress("https://example.com/app#eyJhbGciOiJIUzI1NiJ9.e30.fixture")).toBe("https://example.com/app");
    expect(persistableAddress("http://localhost:5173/#/settings/profile")).toBe("http://localhost:5173/#/settings/profile");
    expect(persistableAddress("http://localhost:5173/#/reset?token=fixture")).toBe("http://localhost:5173/");
    expect(persistableAddress("http://localhost:5173/#/reset/fixture0token0value0")).toBe("http://localhost:5173/");
    expect(persistableAddress("http://localhost:5173/docs/getting-started/install")).toBe("http://localhost:5173/docs/getting-started/install");
    // A token or identifier in the path keeps the origin only.
    expect(persistableAddress("https://example.com/reset/fixture0token0value0/confirm")).toBe("https://example.com/");
    expect(persistableAddress("https://example.com/items/3f2b1c9e-8d7a-4b6c-9e5f-1a2b3c4d5e6f")).toBe("https://example.com/");
    expect(persistableAddress("https://example.com/a/fixture%30token%30value%30x")).toBe("https://example.com/");
  });

  it("keeps local file paths without query or fragment, and nothing else", () => {
    expect(persistableAddress("file:///Users/fixture/site/index.html?x=1#top")).toBe("file:///Users/fixture/site/index.html");
    for (const value of ["javascript:alert(1)", "data:text/html,x", "about:blank", "nonsense", "", null]) {
      expect(persistableAddress(value), String(value)).toBeNull();
    }
  });

  it("treats long segments, and shorter ones mixing letters and digits, as possible tokens", () => {
    for (const segment of ["3f2b1c9e-8d7a-4b6c-9e5f-1a2b3c4d5e6f", "fixture0token0value0", "abcdefghijklmnopqrstuvwxyzabcdefgh", "eyJhbGciOiJIUzI1NiJ9"]) {
      expect(looksSecretSegment(segment), segment).toBe(true);
    }
    for (const segment of ["", "docs", "getting-started", "v2", "2024", "main.tsx", "chunk-abc123.js", "settings"]) {
      expect(looksSecretSegment(segment), segment).toBe(false);
    }
  });
});

describe("addresses as shown", () => {
  it("removes credentials from what is shown", () => {
    expect(withoutCredentials("https://u:p@example.com/x")).toBe("https://example.com/x");
    expect(withoutCredentials("not a url")).toBe("not a url");
  });

  it("recognises local development servers", () => {
    for (const host of ["localhost", "LOCALHOST", "app.localhost", "127.0.0.1", "127.8.9.10", "0.0.0.0", "[::1]", "::1", "localhost."]) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
    for (const host of ["example.com", "192.168.1.2", "10.0.0.1", "localhost.example.com", "128.0.0.1"]) {
      expect(isLoopbackHost(host), host).toBe(false);
    }
    expect(addressKind("http://localhost:5173/")).toEqual({ kind: "local-server", host: "localhost", port: "5173" });
    expect(addressKind("http://127.0.0.1/")).toEqual({ kind: "local-server", host: "127.0.0.1", port: "80" });
    expect(addressKind("https://example.com/")).toEqual({ kind: "web", host: "example.com", secure: true });
    expect(addressKind("file:///work/site/index%20page.html")).toEqual({ kind: "file", name: "index page.html" });
    expect(addressKind("javascript:1")).toEqual({ kind: "other" });
  });

  it("names tabs and fields compactly", () => {
    expect(addressTitle("http://127.0.0.1:3000/x")).toBe("localhost:3000");
    expect(addressTitle("https://www.example.com/docs")).toBe("example.com");
    expect(addressTitle("file:///work/site/index.html")).toBe("index.html");
    expect(addressTitle(null)).toBe("New preview");
    expect(addressForField("https://example.com/")).toBe("example.com");
    expect(addressForField("https://example.com/a?b=1")).toBe("example.com/a?b=1");
    expect(addressForField("http://localhost:5173/")).toBe("http://localhost:5173");
    expect(addressForField("file:///work/site/a%20b.html")).toBe("/work/site/a b.html");
    expect(addressForField("https://u:p@example.com/")).toBe("example.com");
  });
});

describe("typed addresses", () => {
  it("give local servers http and host names https, and leave the rest to the native side", async () => {
    const { typedAddress, looksLocalPath, fileUrlPath, localFileUrl } = await import("./address");
    expect(typedAddress("localhost:5173")).toBe("http://localhost:5173");
    expect(typedAddress("[::1]:3000/x")).toBe("http://[::1]:3000/x");
    expect(typedAddress("192.168.1.20:8080")).toBe("http://192.168.1.20:8080");
    expect(typedAddress("example.com/docs")).toBe("https://example.com/docs");
    expect(typedAddress("http://example.com")).toBe("http://example.com");
    for (const text of ["javascript:alert(1)", "word", "two words", "mailto:x@example.invalid"]) expect(typedAddress(text)).toBe(text);
    expect(looksLocalPath("~/site/index.html")).toBe(true);
    expect(looksLocalPath("file:///site/index.html")).toBe(true);
    expect(looksLocalPath("localhost:5173")).toBe(false);
    expect(fileUrlPath("file:///site/about%20us.html")).toBe("/site/about us.html");
    expect(fileUrlPath("file://server.example.invalid/share/x.html")).toBeNull();
    expect(fileUrlPath("https://example.com/")).toBeNull();
    expect(localFileUrl("/site/a b#1?.html")).toBe("file:///site/a%20b%231%3F.html");
  });
});
