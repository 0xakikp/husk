import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
import { invoke } from "@tauri-apps/api/core";
import {
  describeContainer,
  describeImage,
  getContainerStats,
  isLocalEngine,
  listContainers,
  listImages,
  resolveDockerTarget,
  runContainerAction,
  stagedDockerCommand,
  type DockerTarget,
} from "./client";

type Call = { program: string; args: string[]; timeoutSecs: number };
const ID = "a".repeat(64);
const prod: DockerTarget = { context: "prod", host: "ssh://deploy@prod.example.test" };
const context = (name: string, host: string) => JSON.stringify({ Name: name, Endpoints: { docker: { Host: host } } });
type Output = { stdout: string; stderr: string; exit_code: number | null; timed_out: boolean; truncated: boolean };
const ok = (stdout: string): Output => ({ stdout, stderr: "", exit_code: 0, timed_out: false, truncated: false });
let calls: Call[];
let answer: (args: string[]) => Output;

beforeEach(() => {
  calls = [];
  answer = () => ok("");
  vi.mocked(invoke).mockReset().mockImplementation(async (_command, payload) => {
    const call = payload as Call;
    calls.push(call);
    return answer(call.args);
  });
});

it("reads the context and endpoint Docker resolves now, after DOCKER_HOST and DOCKER_CONTEXT", async () => {
  answer = () => ok(`${context("prod", prod.host)}\n`);
  await expect(resolveDockerTarget()).resolves.toEqual(prod);
  expect(calls).toEqual([expect.objectContaining({ program: "docker", args: ["context", "inspect", "--format", "{{json .}}"] })]);
});

it("refuses a context it cannot name safely or one without an endpoint", async () => {
  answer = () => ok(context("-H=tcp://elsewhere", "tcp://elsewhere:2375"));
  await expect(resolveDockerTarget()).rejects.toThrow("cannot use safely");
  answer = () => ok(JSON.stringify({ Name: "prod", Endpoints: {} }));
  await expect(resolveDockerTarget()).rejects.toThrow("did not report");
});

it("names the listed context in every read, so a context switched elsewhere cannot move it", async () => {
  answer = (args) => ok(args.includes("inspect") ? JSON.stringify({ Id: ID, Name: "/api", Config: {}, State: { Status: "running" } }) : "");
  await listContainers(prod);
  await listImages(prod);
  await describeContainer(prod, ID);
  await getContainerStats(prod, ID);
  await describeImage(prod, `sha256:${"b".repeat(64)}`);
  expect(calls.length).toBeGreaterThan(5);
  for (const call of calls) expect(call.args[0]).toBe("--context=prod");
  expect(calls.find((call) => call.args.includes("ps"))?.args).toContain("--no-trunc");
  expect(calls.find((call) => call.args.includes("images"))?.args).toContain("--no-trunc");
  expect(calls.filter((call) => call.args.includes("inspect")).map((call) => call.args.find((arg) => arg.startsWith("--type=")))).toEqual(["--type=container", "--type=image"]);
});

it("checks the endpoint and the container again immediately before acting on its full ID", async () => {
  answer = (args) => {
    if (args[0] === "context") return ok(context("prod", prod.host));
    if (args.includes("inspect")) return ok(`${ID}\trunning\n`);
    return ok("");
  };
  await runContainerAction(prod, ID, "stop");
  expect(calls.map((call) => call.args)).toEqual([
    ["context", "inspect", "--format", "{{json .}}", "prod"],
    ["--context=prod", "inspect", "--type=container", "--format", "{{.Id}}\t{{.State.Status}}", ID],
    ["--context=prod", "stop", ID],
  ]);
  expect(calls[2].timeoutSecs).toBe(30);
});

it("runs nothing when the context now names another endpoint", async () => {
  answer = () => ok(context("prod", "ssh://deploy@other.example.test"));
  await expect(runContainerAction(prod, ID, "remove")).rejects.toThrow("now points at ssh://deploy@other.example.test");
  expect(calls).toHaveLength(1);
});

it("runs nothing when the container or its state is no longer what was confirmed", async () => {
  let inspected = `${"c".repeat(64)}\trunning`;
  answer = (args) => ok(args[0] === "context" ? context("prod", prod.host) : inspected);
  await expect(runContainerAction(prod, ID, "stop")).rejects.toThrow("no longer the one that was inspected");
  inspected = `${ID}\texited`;
  await expect(runContainerAction(prod, ID, "stop")).rejects.toThrow("exited now, not running");
  inspected = `${ID}\trunning`;
  await expect(runContainerAction(prod, ID, "start")).rejects.toThrow("already running");
  expect(calls.some((call) => call.args.includes("stop") || call.args.includes("start"))).toBe(false);
});

it("refuses a short or listed-name identifier without asking Docker", async () => {
  await expect(runContainerAction(prod, "a1b2c3d4e5f6", "remove")).rejects.toThrow("full ID");
  await expect(runContainerAction(prod, "api", "stop")).rejects.toThrow("full ID");
  expect(calls).toHaveLength(0);
});

it("says when Docker did not answer instead of a bare exit status", async () => {
  answer = () => ({ stdout: "", stderr: "", exit_code: null, timed_out: true, truncated: false });
  await expect(listContainers(prod)).rejects.toThrow("did not answer within 15 seconds");
});

it("calls only the default context on a local socket this computer's engine", () => {
  expect(isLocalEngine({ context: "default", host: "unix:///var/run/docker.sock" })).toBe(true);
  expect(isLocalEngine({ context: "default", host: "npipe:////./pipe/docker_engine" })).toBe(true);
  expect(isLocalEngine({ context: "default", host: "tcp://build.example.test:2376" })).toBe(false);
  expect(isLocalEngine({ context: "desktop-linux", host: "unix:///fixture/docker.sock" })).toBe(false);
});

it("stages commands that name a listed context other than the default", () => {
  expect(stagedDockerCommand("prod", "logs -f 'api'")).toBe("docker --context prod logs -f 'api'");
  expect(stagedDockerCommand("default", "logs -f 'api'")).toBe("docker logs -f 'api'");
});
