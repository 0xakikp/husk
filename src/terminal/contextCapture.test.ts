import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { CONTEXT_OSC, MAX_TERMINAL_CONTEXT_BYTES, parseContextOsc, TerminalContextCapture, type ContextCaptureScope } from "./contextCapture";
import { KubeconfigOutputFilter } from "./kubeconfigCapture";

const prefix = "husk;context;2;";
const noSelectors = {
  awsProfile: null, awsDefaultProfile: null, awsConfigFile: null, awsRegion: null, awsEnvironmentCredentials: false,
  gcloudConfig: null, gcloudConfiguration: null, gcloudProject: null, terraformWorkspace: null, terraformDataDir: null,
  condaEnvironment: null, virtualEnvironment: null, azureConfigDir: null, ociProfile: null, ociConfigFile: null,
};
const defaults = { kubeconfig: null, defaultKubeconfigPath: "/fixture/home/.kube/config", dockerConfig: "/fixture/home/.docker", dockerContext: null, dockerHost: false, home: "/fixture/home", ...noSelectors };
const scope: ContextCaptureScope = { leafId: 2, ptyId: 44, cwd: "/fixture/workspace", generation: 7, remoteHost: null, active: true, ready: { ready: true } };
/* Wire order of version 2's fields after the first five (index 5 onwards). */
const V2 = ["home", "awsProfile", "awsConfigFile", "awsRegion", "awsEnvironmentCredentials", "gcloudConfig", "gcloudConfiguration", "gcloudProject",
  "terraformWorkspace", "terraformDataDir", "condaEnvironment", "virtualEnvironment", "azureConfigDir", "ociProfile", "ociConfigFile"] as const;
const NAME_FIELDS = [3, 6, 8, 11, 12, 13, 15, 18];
const blank = (first = ["", "", "", "", "0"], home = "") => [...first, home, "", "", "", "0", "", "", "", "", "", "", "", "", "", ""];
const record = (values = blank(["", defaults.defaultKubeconfigPath, defaults.dockerConfig, "", "0"], "/fixture/home")) => prefix + values.map(encodeURIComponent).join(";");
function readyCapture() {
  const capture = new TerminalContextCapture();
  capture.observe(record(), scope.generation, scope.cwd, 123);
  capture.completePrompt();
  return capture;
}

describe("bounded terminal context metadata", () => {
  it("uses a distinct private OSC and captures only selected metadata", () => {
    expect(CONTEXT_OSC).toBe(781);
    expect(parseContextOsc(record())).toEqual(defaults);
    expect(parseContextOsc(record(blank(["./日本.yaml:/tmp/kube;2", "", "./docker cfg", "staging", "1"])))).toEqual({ kubeconfig: "./日本.yaml:/tmp/kube;2", defaultKubeconfigPath: null, dockerConfig: "./docker cfg", dockerContext: "staging", dockerHost: true, home: null, ...noSelectors });
  });
  it("captures version 2's cloud, Terraform and Python selectors as names and paths", () => {
    const values = ["", "", "", "", "0", "/fixture/home", "fixture-dev", "./aws config", "eu-west-1", "1", "/fixture/gcloud", "fixture-config", "fixture-project",
      "staging", "./.tf-data", "fixture-env", "/fixture/app/.venv", "/fixture/azure", "FIXTURE", "/fixture/oci/config"];
    const parsed = parseContextOsc(record(values))!;
    expect(Object.fromEntries(V2.map((key) => [key, parsed[key]]))).toEqual({
      home: "/fixture/home", awsProfile: "fixture-dev", awsConfigFile: "./aws config", awsRegion: "eu-west-1", awsEnvironmentCredentials: true,
      gcloudConfig: "/fixture/gcloud", gcloudConfiguration: "fixture-config", gcloudProject: "fixture-project", terraformWorkspace: "staging",
      terraformDataDir: "./.tf-data", condaEnvironment: "fixture-env", virtualEnvironment: "/fixture/app/.venv", azureConfigDir: "/fixture/azure",
      ociProfile: "FIXTURE", ociConfigFile: "/fixture/oci/config",
    });
  });
  it("still reads a version 1 shell, which reports none of version 2's selectors", () => {
    const v1 = "husk;context;1;" + ["", "/fixture/home/.kube/config", "/fixture/home/.docker", "staging", "1"].map(encodeURIComponent).join(";");
    expect(parseContextOsc(v1)).toEqual({ kubeconfig: null, defaultKubeconfigPath: "/fixture/home/.kube/config", dockerConfig: "/fixture/home/.docker", dockerContext: "staging", dockerHost: true, home: null, ...noSelectors });
  });
  it("does not infer missing exported home, defaults or context names", () => {
    expect(parseContextOsc(record(blank()))).toEqual({ kubeconfig: null, defaultKubeconfigPath: null, dockerConfig: null, dockerContext: null, dockerHost: false, home: null, ...noSelectors });
  });
  it.each(["/fixture/home/.kube/config", "C:\\fixture\\.kube\\config", "\\\\server\\share\\config"])("accepts absolute exported default %s", (path) => {
    expect(parseContextOsc(record(blank(["", path, "", "", "0"])))?.defaultKubeconfigPath).toBe(path);
    expect(parseContextOsc(record(blank(undefined, path)))?.home).toBe(path);
  });
  it("rejects unsupported versions, malformed encoding, wrong field counts and contradictory paths", () => {
    const v1 = (values: string[]) => "husk;context;1;" + values.map(encodeURIComponent).join(";");
    for (const value of ["", prefix + "unavailable", record().replace(";2;", ";3;"), record().replace(";2;", ";1;"), v1(blank()), prefix + "%ZZ" + ";".repeat(19), prefix + "%FF;;;;0" + ";".repeat(15),
      record() + ";extra", record(blank(["file", "/default", "", "", "0"])), record(blank(["", "relative", "", "", "0"])), record(blank(["", "C:relative", "", "", "0"])),
      record(blank(["", "", "", "", "yes"])), record(blank(undefined, "relative/home")), record(blank(undefined, "C:relative"))]) expect(parseContextOsc(value)).toBeNull();
    const flag = blank(); flag[9] = "true";
    expect(parseContextOsc(record(flag))).toBeNull();
  });
  it("rejects controls in every field and overlong UTF-8 metadata", () => {
    for (let index = 0; index < 20; index++) {
      if (index === 4 || index === 9) continue;
      for (const control of ["\0", "\n", "\r", "\x1b", "\x7f", "\x85"]) {
        const values = blank();
        values[index] = "/path" + control;
        expect(parseContextOsc(record(values))).toBeNull();
      }
    }
    expect(parseContextOsc(record(blank(["é".repeat(4097), "", "", "", "0"])))).toBeNull();
    for (const index of NAME_FIELDS) {
      const values = blank();
      values[index] = "x".repeat(1025);
      expect(parseContextOsc(record(values))).toBeNull();
      values[index] = "x".repeat(1024);
      expect(parseContextOsc(record(values))).not.toBeNull();
    }
    for (const index of [5, 7, 10, 14, 16, 17, 19]) {
      const values = blank();
      values[index] = "/" + "x".repeat(8192);
      expect(parseContextOsc(record(values))).toBeNull();
    }
    // Every field within its own limit, but together over the total.
    const crowded = blank();
    for (const index of [5, 7, 10, 14]) crowded[index] = "/" + "x".repeat(6_500);
    expect(parseContextOsc(record(crowded))).toBeNull();
    expect(parseContextOsc(prefix + "x".repeat(MAX_TERMINAL_CONTEXT_BYTES * 3 + 6))).toBeNull();
  });
  it("reads AWS_DEFAULT_PROFILE after a bare comma in the AWS profile field, within the same limits", () => {
    const withProfile = (field: string) => {
      const values = blank().map(encodeURIComponent);
      values[6] = field;
      return parseContextOsc(prefix + values.join(";"));
    };
    expect(withProfile("current,legacy")).toMatchObject({ awsProfile: "current", awsDefaultProfile: "legacy" });
    expect(withProfile(",legacy")).toMatchObject({ awsProfile: null, awsDefaultProfile: "legacy" });
    expect(withProfile("a%2Cb,c%3Bd")).toMatchObject({ awsProfile: "a,b", awsDefaultProfile: "c;d" });
    expect(withProfile("current")).toMatchObject({ awsProfile: "current", awsDefaultProfile: null });
    expect(withProfile("a,b,c")).toBeNull();
    expect(withProfile("current,bad%07")).toBeNull();
    expect(withProfile("current," + "x".repeat(1025))).toBeNull();
    expect(withProfile("x".repeat(1024) + "," + "y".repeat(1024))).toMatchObject({ awsDefaultProfile: "y".repeat(1024) });
    // A bare comma anywhere else is only ever part of a value.
    const values = blank().map(encodeURIComponent);
    values[8] = "eu,west";
    expect(parseContextOsc(prefix + values.join(";"))).toMatchObject({ awsRegion: "eu,west", awsDefaultProfile: null });
  });
  it("requires complete prompt and pins terminal, cwd, generation and capture time", () => {
    const capture = new TerminalContextCapture();
    capture.observe(record(), scope.generation, scope.cwd, 123);
    expect(capture.snapshot(scope).available).toBe(false);
    capture.completePrompt();
    expect(capture.snapshot(scope)).toEqual({ available: true, leafId: 2, ptyId: 44, cwd: scope.cwd, capturedAt: 123, ...defaults });
  });
  it.each([{ active: false }, { ptyId: null }, { remoteHost: "ssh.example" }, { remoteHost: undefined }, { generation: 8 }, { cwd: "/different" }, { cwd: "" }, { ready: { ready: false as const, reason: "Busy" } }])("rejects unavailable/remote/busy/changed scope %j", (change) => {
    expect(readyCapture().snapshot({ ...scope, ...change }).available).toBe(false);
  });
  it("never reuses stale metadata after command execution or malformed replacement", () => {
    const capture = readyCapture();
    capture.invalidate(); capture.completePrompt();
    expect(capture.snapshot(scope).available).toBe(false);
    capture.observe(record(), scope.generation, scope.cwd); capture.completePrompt();
    capture.observe(prefix + "unavailable", scope.generation, scope.cwd); capture.completePrompt();
    expect(capture.snapshot(scope).available).toBe(false);
  });
  it.each(["\x1b]781;", "\x9d781;"])("strips private context metadata at every chunk boundary for %j", (osc) => {
    for (const end of ["\x1b\\", "\x07", "\x9c"]) {
      const value = "before" + osc + record() + end + "after\x1b]133;B\x1b\\";
      for (let split = 0; split <= value.length; split++) {
        const filter = new KubeconfigOutputFilter();
        expect(filter.consume(value.slice(0, split)) + filter.consume(value.slice(split))).toBe("beforeafter\x1b]133;B\x1b\\");
      }
    }
  });
  it("discards overlong and malformed payloads without leaking content", () => {
    const filter = new KubeconfigOutputFilter();
    expect(filter.consume("a\x1b]781;broken;")).toBe("a");
    expect(filter.consume("private".repeat(50_000))).toBe("");
    expect(filter.consume("\x1b\\ok")).toBe("ok");
  });
});

describe.each([{ shell: "/bin/zsh", file: "zshrc.zsh", args: ["-f"] }, { shell: "/bin/bash", file: "bashrc.bash", args: ["--noprofile", "--norc"] }])("$shell isolated context emission", ({ shell, file, args }) => {
  const source = readFileSync(new URL(`../../src-tauri/src/scripts/${file}`, import.meta.url), "utf8");
  // Extract pure helpers only. Never source user rc, inherit secrets or read config.
  const helpers = ["_husk_urlencode", "__husk_report_context"].map((name) => {
    const match = source.match(new RegExp(`^  ${name}\\(\\) \\{[\\s\\S]*?^  \\}`, "m"));
    if (!match) throw new Error(`Missing helper ${name}`);
    return match[0];
  }).join("\n");
  // OSC 7 includes the working directory. Keep checkout names such as
  // /private/tmp out of the credential-leak assertions below.
  const run = (setup: string) => execFileSync(shell, [...args, "-c", source.match(/^_husk_key=[\s\S]*?^unset _husk_key$/m)![0] + "\n" + helpers + "\n" + setup], { cwd: "/bin", env: { PATH: "/usr/bin:/bin", LC_ALL: "C", HOME: "/fixture/home" }, encoding: "utf8", timeout: 4_000 });
  const output = (setup: string) => run(setup + "\n__husk_report_context");
  const metadata = (text: string) => parseContextOsc(text.match(/\x1b\]781;([^\x1b]*)\x1b\\/)?.[1] ?? "");
  const report = (setup: string) => metadata(output(setup));
  it.skipIf(!existsSync(shell))("uses defaults for unset, unexported and explicitly empty values", () => {
    expect(report("unset KUBECONFIG DOCKER_CONFIG DOCKER_CONTEXT DOCKER_HOST")).toEqual(defaults);
    expect(report("KUBECONFIG=/not/exported; DOCKER_CONFIG=/not/exported; DOCKER_CONTEXT=private; DOCKER_HOST=secret")).toEqual(defaults);
    expect(report("export KUBECONFIG='' DOCKER_CONFIG='' DOCKER_CONTEXT='' DOCKER_HOST='' ")).toEqual(defaults);
  });
  it.skipIf(!existsSync(shell))("captures exported selectors literally without executing strings", () => {
    expect(report("export KUBECONFIG='./日本.yaml:/config;2'; export DOCKER_CONFIG='./docker config'; export DOCKER_CONTEXT='$(not-a-command)'")).toEqual({ kubeconfig: "./日本.yaml:/config;2", defaultKubeconfigPath: null, dockerConfig: "./docker config", dockerContext: "$(not-a-command)", dockerHost: false, home: "/fixture/home", ...noSelectors });
  });
  it.skipIf(!existsSync(shell))("reports exported cloud, Terraform and Python selectors in wire order", () => {
    expect(report([
      "export AWS_PROFILE=fixture-dev AWS_CONFIG_FILE='./aws config' AWS_REGION=eu-west-1",
      "export CLOUDSDK_CONFIG=/fixture/gcloud CLOUDSDK_ACTIVE_CONFIG_NAME=fixture-config CLOUDSDK_CORE_PROJECT=fixture-project",
      "export TF_WORKSPACE='stag ing' TF_DATA_DIR=./.tf-data CONDA_DEFAULT_ENV=fixture-env VIRTUAL_ENV=/fixture/app/.venv",
      "export AZURE_CONFIG_DIR=/fixture/azure OCI_CLI_PROFILE=FIXTURE OCI_CLI_CONFIG_FILE='/fixture/oci/日本'",
    ].join("\n"))).toEqual({ ...defaults, awsProfile: "fixture-dev", awsConfigFile: "./aws config", awsRegion: "eu-west-1",
      gcloudConfig: "/fixture/gcloud", gcloudConfiguration: "fixture-config", gcloudProject: "fixture-project", terraformWorkspace: "stag ing",
      terraformDataDir: "./.tf-data", condaEnvironment: "fixture-env", virtualEnvironment: "/fixture/app/.venv", azureConfigDir: "/fixture/azure",
      ociProfile: "FIXTURE", ociConfigFile: "/fixture/oci/日本" });
  });
  it.skipIf(!existsSync(shell))("reports AWS_PROFILE and AWS_DEFAULT_PROFILE apart, and falls back to AWS_DEFAULT_REGION only when AWS_REGION is unset or empty", () => {
    expect(report("export AWS_DEFAULT_PROFILE=legacy AWS_DEFAULT_REGION=us-east-2")).toMatchObject({ awsProfile: null, awsDefaultProfile: "legacy", awsRegion: "us-east-2" });
    expect(report("export AWS_PROFILE='' AWS_DEFAULT_PROFILE=legacy")).toMatchObject({ awsProfile: null, awsDefaultProfile: "legacy" });
    expect(report("export AWS_PROFILE=current AWS_DEFAULT_PROFILE=legacy AWS_REGION=eu-north-1 AWS_DEFAULT_REGION=us-east-2")).toMatchObject({ awsProfile: "current", awsDefaultProfile: "legacy", awsRegion: "eu-north-1" });
    // A comma in a value is encoded, so only the separator is a bare comma.
    expect(report("export AWS_PROFILE='a,b;c' AWS_DEFAULT_PROFILE='d,e'")).toMatchObject({ awsProfile: "a,b;c", awsDefaultProfile: "d,e" });
    expect(report("AWS_DEFAULT_PROFILE=local-only; export AWS_PROFILE=current")).toMatchObject({ awsProfile: "current", awsDefaultProfile: null });
    expect(report("export AWS_DEFAULT_PROFILE=" + "x".repeat(1025))).toBeNull();
  });
  it.skipIf(!existsSync(shell))("ignores cloud selectors that are set but not exported", () => {
    expect(report("AWS_PROFILE=local-only; TF_WORKSPACE=local-only; VIRTUAL_ENV=/local/only; AWS_ACCESS_KEY_ID=local-only")).toEqual(defaults);
  });
  it.skipIf(!existsSync(shell))("reports only that AWS keys are exported, never a key or any other cloud credential", () => {
    const text = output([
      "export AWS_ACCESS_KEY_ID=AKIAFIXTUREPRIVATE AWS_SECRET_ACCESS_KEY=private-secret AWS_SESSION_TOKEN=private-session",
      "export GOOGLE_APPLICATION_CREDENTIALS=/private/key.json AZURE_CLIENT_SECRET=private-azure OCI_CLI_KEY_FILE=/private/oci.pem ARM_CLIENT_SECRET=private-arm",
    ].join("\n"));
    expect(text).not.toMatch(/AKIA|private|session|AZURE|ARM_|key\.json|oci\.pem/i);
    expect(metadata(text)).toEqual({ ...defaults, awsEnvironmentCredentials: true });
    expect(report("export AWS_ACCESS_KEY_ID=''")).toEqual(defaults);
  });
  it.skipIf(!existsSync(shell))("rejects version 2 selectors that are oversized or hold controls", () => {
    expect(report("export TF_WORKSPACE='" + "x".repeat(1025) + "'")).toBeNull();
    expect(report("export TF_WORKSPACE='" + "x".repeat(1024) + "'")?.terraformWorkspace).toHaveLength(1024);
    expect(report("export VIRTUAL_ENV='/" + "x".repeat(8192) + "'")).toBeNull();
    expect(report("export AWS_PROFILE=$'fixture\\n'")).toBeNull();
    expect(report("export CONDA_DEFAULT_ENV=$'env\\x1b'")).toBeNull();
  });
  it.skipIf(!existsSync(shell))("agrees with the parser at the total size limit", () => {
    const fill = (byte: string, size: number) => "/" + byte.repeat(size - 1);
    // HOME (13 bytes), three paths, two flags and one per field: 24,576 at most.
    const setup = (aws: number) => `export KUBECONFIG='${fill("k", 8192)}' DOCKER_CONFIG='${fill("d", 8192)}' AWS_CONFIG_FILE='${fill("a", aws)}'`;
    expect(report(setup(8157))?.awsConfigFile).toHaveLength(8157);
    expect(output(setup(8158))).toContain("\x1b]781;husk;context;2;unavailable\x1b\\");
  });
  it.skipIf(!existsSync(shell))("never emits Docker host URLs or unrelated credentials", () => {
    const text = output("export DOCKER_HOST='tcp://user:private-password@private-host:2376'; export AWS_SECRET_ACCESS_KEY=private-token");
    expect(text).not.toMatch(/private|tcp|2376|AWS/);
    expect(metadata(text)).toEqual({ ...defaults, dockerHost: true });
  });
  it.skipIf(!existsSync(shell))("never falls back to app HOME or unexported HOME", () => {
    const absent = { ...defaults, defaultKubeconfigPath: null, dockerConfig: null, home: null };
    expect(report("unset HOME; set -u")).toEqual(absent);
    expect(report("HOME=/unexported; typeset +x HOME")).toEqual(absent);
    expect(report("export HOME=relative")).toEqual(absent);
    expect(report("export HOME=/")).toEqual({ ...defaults, defaultKubeconfigPath: "/.kube/config", dockerConfig: "/.docker", home: "/" });
  });
  it.skipIf(!existsSync(shell))("rejects SSH contexts, controls and oversized values", () => {
    expect(report("export SSH_CONNECTION=fixture; export DOCKER_CONTEXT=remote")).toBeNull();
    expect(report("export DOCKER_CONTEXT=$'context\\n'")).toBeNull();
    expect(report("export DOCKER_CONTEXT='" + "x".repeat(1025) + "'")).toBeNull();
  });
  it.skipIf(!existsSync(shell))("preserves previous status for prompt consumers", () => {
    expect(run("false; __husk_report_context; printf '\\nstatus=%s' \"$?\"")).toContain("\nstatus=1");
    expect(report("set -eu")).toEqual(defaults);
  });
  it.skipIf(!existsSync(shell))("binds relative paths to the final user-hook cwd and retains host provenance", () => {
    const text = output("export KUBECONFIG=./config; cd /tmp");
    expect(text).toMatch(/^\x1b\]7;file:\/\/[^\x1b]*\/tmp\x1b\\\x1b\]781;/);
    expect(metadata(text)?.kubeconfig).toBe("./config");
  });
  it.skipIf(!existsSync(shell) || file !== "zshrc.zsh")("captures after registered user precmd hooks without changing their order", () => {
    const registration = source.match(/    add-zsh-hook precmd _husk_precmd[\s\S]*?    add-zsh-hook preexec _husk_preexec/)?.[0];
    expect(registration).toBeTruthy();
    const text = run(`autoload -Uz add-zsh-hook\nuser_hook() { export DOCKER_CONTEXT=late-context; cd /tmp; }\n_husk_precmd() { :; }\n_husk_preexec() { :; }\nprecmd_functions=(user_hook)\n${registration}\nfor hook in $precmd_functions; do $hook; done`);
    expect(metadata(text)?.dockerContext).toBe("late-context");
    expect(text).toMatch(/\x1b\]7;file:\/\/[^\x1b]*\/tmp\x1b\\\x1b\]781;/);
  });
});

it("captures fish and PowerShell exports after user prompts and before prompt-ready", () => {
  const fish = readFileSync(new URL("../../src-tauri/src/scripts/init.fish", import.meta.url), "utf8");
  const fishPrompt = fish.match(/function fish_prompt\r?\n([\s\S]+?)\r?\nend/)?.[1] ?? "";
  expect(fishPrompt.indexOf("__husk_report_context")).toBeGreaterThan(fishPrompt.indexOf("        __husk_user_prompt\n"));
  expect(fishPrompt.indexOf("__husk_report_context")).toBeLessThan(fishPrompt.indexOf("printf '\\e]133;B"));
  const powershell = readFileSync(new URL("../../src-tauri/src/scripts/profile.ps1", import.meta.url), "utf8");
  const prompt = powershell.slice(powershell.indexOf("function global:prompt"));
  expect(prompt.indexOf("$contextMetadata = __husk_report_context")).toBeGreaterThan(prompt.indexOf("& __husk_user_prompt"));
  expect(prompt).toContain("${original}${contextMetadata}${oscB}");
});

it("emits version 2 from fish and PowerShell with every selector, and no credential variable", () => {
  const selectors = ["AWS_PROFILE", "AWS_DEFAULT_PROFILE", "AWS_CONFIG_FILE", "AWS_REGION", "AWS_DEFAULT_REGION", "AWS_ACCESS_KEY_ID",
    "CLOUDSDK_CONFIG", "CLOUDSDK_ACTIVE_CONFIG_NAME", "CLOUDSDK_CORE_PROJECT", "TF_WORKSPACE", "TF_DATA_DIR", "CONDA_DEFAULT_ENV",
    "VIRTUAL_ENV", "AZURE_CONFIG_DIR", "OCI_CLI_PROFILE", "OCI_CLI_CONFIG_FILE"];
  for (const file of ["init.fish", "profile.ps1", "zshrc.zsh", "bashrc.bash"]) {
    const script = readFileSync(new URL(`../../src-tauri/src/scripts/${file}`, import.meta.url), "utf8");
    const report = file === "profile.ps1"
      ? script.slice(script.indexOf("function global:__husk_report_context"), script.indexOf("\n}\n", script.indexOf("function global:__husk_report_context")))
      : script.slice(script.indexOf("__husk_report_context"), script.indexOf(file === "init.fish" ? "\nend\n" : "\n  }\n", script.indexOf("__husk_report_context")));
    expect(report, file).not.toContain(";context;1;");
    // Version 2, led by the terminal's key (shellKey.ts).
    expect(report, file).toMatch(/\]781;(?:%s|\$\(\$global:__HUSK_TAG\));context;2;/);
    for (const name of selectors) expect(report, `${file} ${name}`).toContain(name);
    expect(report, file).not.toMatch(/SECRET|SESSION_TOKEN|GOOGLE_APPLICATION_CREDENTIALS|KEY_FILE|PASSWORD/);
  }
  // PowerShell's two flags sit at their wire positions among the 18 encoded values.
  const powershell = readFileSync(new URL("../../src-tauri/src/scripts/profile.ps1", import.meta.url), "utf8");
  expect(powershell).toContain("@($encoded[0..3]) + @($dockerHostSet) + @($encoded[4..7]) + @($awsKeys) + @($encoded[8..17])");
});
