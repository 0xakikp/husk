import { describe, expect, it } from "vitest";
import { createShellKey, readLeadingKey, readTrailingKey } from "./shellKey";

const KEY = "0123456789abcdef0123456789abcdef";
const OTHER = "fedcba9876543210fedcba9876543210";

describe("a terminal's shell key", () => {
  it("is 128 random bits as 32 lowercase hexadecimal characters", () => {
    const keys = new Set(Array.from({ length: 64 }, createShellKey));
    expect(keys.size).toBe(64);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{32}$/);
  });

  it("opens the bridge, command and cluster reports only with this terminal's key", () => {
    expect(readLeadingKey(`husk@${KEY};cmd;git push`, KEY)).toEqual({ origin: "shell", data: "husk;cmd;git push" });
    expect(readLeadingKey(`husk@${KEY}`, KEY)).toEqual({ origin: "shell", data: "husk" });
    expect(readLeadingKey("husk;cmd;git push", KEY)).toEqual({ origin: "unkeyed", data: "husk;cmd;git push" });
    expect(readLeadingKey(`husk@${OTHER};remote;0`, KEY).origin).toBe("forged");
    expect(readLeadingKey(`husk@${KEY.toUpperCase()};remote;0`, KEY).origin).toBe("forged");
    expect(readLeadingKey(`husk@${KEY.slice(1)};remote;0`, KEY).origin).toBe("forged");
    expect(readLeadingKey("husk@;remote;0", KEY).origin).toBe("forged");
  });

  it("closes the folder and command-boundary reports only with this terminal's key", () => {
    expect(readTrailingKey(`D;0;husk@${KEY}`, KEY)).toEqual({ origin: "shell", data: "D;0" });
    expect(readTrailingKey(`C;husk@${KEY}`, KEY)).toEqual({ origin: "shell", data: "C" });
    expect(readTrailingKey(`file://host/a%3Bb;husk@${KEY}`, KEY)).toEqual({ origin: "shell", data: "file://host/a%3Bb" });
    expect(readTrailingKey("D;0", KEY)).toEqual({ origin: "unkeyed", data: "D;0" });
    expect(readTrailingKey("B", KEY)).toEqual({ origin: "unkeyed", data: "B" });
    expect(readTrailingKey(`D;0;husk@${OTHER}`, KEY).origin).toBe("forged");
    expect(readTrailingKey(`D;0;husk@${KEY};husk@${OTHER}`, KEY).origin).toBe("forged");
    expect(readTrailingKey(`D;0;husk@${KEY}x`, KEY).origin).toBe("forged");
  });

  it("believes no keyed report before its shell has a key", () => {
    expect(readLeadingKey("husk@;cmd;x", "").origin).toBe("forged");
    expect(readTrailingKey("D;0;husk@", "").origin).toBe("forged");
  });
});
