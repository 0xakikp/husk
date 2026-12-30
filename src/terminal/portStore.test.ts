import { afterEach, expect, it } from "vitest";
import { allPortRecords, clearPorts, recordPorts, serverForAddress, serverName } from "./portStore";

afterEach(() => { clearPorts(1); clearPorts(2); });

it("names the development server a command started", () => {
  expect(serverName("pnpm exec vite --port 5173")).toBe("Vite");
  expect(serverName("next dev")).toBe("Next.js");
  expect(serverName("python3 -m http.server 8000")).toBe("Python http.server");
  expect(serverName("npm run dev")).toBe("dev script");
  expect(serverName("curl localhost:3000")).toBeNull();
});

it("finds the terminal that printed an address's port, newest first", () => {
  recordPorts(1, { command: "vite", urls: ["http://localhost:5173/"], at: 1 });
  recordPorts(2, { command: "next dev", urls: ["http://localhost:3000/"], at: 2 });
  expect(allPortRecords().map((record) => record.leafId)).toEqual([2, 1]);
  expect(serverForAddress("http://127.0.0.1:5173/docs")?.command).toBe("vite");
  expect(serverForAddress("http://localhost:4000/")).toBeNull();
  expect(serverForAddress("not a url")).toBeNull();
});
