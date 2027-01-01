import { invoke } from "@tauri-apps/api/core";

export type DockerContainer = {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  ports: string;
  /** The Docker context it was listed from, where a caller keeps one. */
  context?: string;
  created?: string;
  command?: string;
  networks?: string;
  mounts?: string;
};

export type DockerContainerDetail = {
  id: string;
  name: string;
  image: string;
  imageId: string;
  state: string;
  status: string;
  created: string;
  started: string;
  finished: string;
  command: string;
  entrypoint: string;
  env: string[];
  labels: Record<string, string>;
  ports: string[];
  mounts: string[];
  networks: string[];
  ip: string;
  restartPolicy: string;
  health?: string;
  logs: string;
  inspect: string;
  stats?: DockerContainerStats;
};

export type DockerContainerStats = {
  cpuPercent: string;
  memUsage: string;
  memLimit: string;
  memPercent: string;
  netIo: string;
  blockIo: string;
  pids: string;
};

export type DockerImage = {
  id: string;
  repo: string;
  tag: string;
  size: string;
  created: string;
};

export type DockerImageDetail = {
  id: string;
  repo: string;
  tag: string;
  size: string;
  created: string;
  digest: string;
  architecture: string;
  os: string;
  command: string;
  entrypoint: string;
  env: string[];
  labels: Record<string, string>;
  layers: string[];
  history: { command: string; size: string; created: string }[];
  inspect: string;
};

type ShellOutput = {
  stdout: string;
  stderr: string;
  exit_code: number | null;
  timed_out: boolean;
  truncated: boolean;
};

async function shell(program: string, args: string[], timeoutSecs = 15): Promise<string> {
  const out = await invoke<ShellOutput>("shell_run_command", {
    program,
    args,
    cwd: null,
    timeoutSecs,
  });
  if (out.timed_out) throw new Error(`Docker did not answer within ${timeoutSecs} seconds.`);
  if (out.exit_code !== 0) throw new Error(out.stderr || `exit ${out.exit_code ?? "?"}`);
  return out.stdout;
}

/**
 * The daemon a Docker view reads: the context Docker resolved when the view
 * was read (after `DOCKER_HOST`, `DOCKER_CONTEXT` and the configured current
 * context), and the endpoint that context named then. Every later command
 * names the context, so `docker context use` elsewhere cannot move an
 * inspection or an action to another daemon, and an action checks the
 * endpoint again before it runs.
 */
export type DockerTarget = { context: string; host: string };

/** Docker's own rule for context names, which also keeps a name from reading
 *  as an option. */
const CONTEXT_NAME = /^[A-Za-z0-9][A-Za-z0-9_.+-]*$/;
const FULL_ID = /^[0-9a-f]{64}$/;

function parseContext(stdout: string): DockerTarget {
  let record: { Name?: unknown; Endpoints?: { docker?: { Host?: unknown } } } | null = null;
  try {
    record = JSON.parse(stdout.trim().split("\n")[0] ?? "");
  } catch {
    record = null;
  }
  const context = typeof record?.Name === "string" ? record.Name : "";
  const host = typeof record?.Endpoints?.docker?.Host === "string" ? record.Endpoints.docker.Host : "";
  if (!context || !host) throw new Error("Docker did not report which context and endpoint it uses.");
  if (!CONTEXT_NAME.test(context)) throw new Error(`Docker reported a context name Glyph cannot use safely: ${context}`);
  return { context, host };
}

/** The context and endpoint this computer's Docker CLI uses now. */
export async function resolveDockerTarget(): Promise<DockerTarget> {
  return parseContext(await shell("docker", ["context", "inspect", "--format", "{{json .}}"]));
}

/** Docker's built-in default context on this computer's own engine socket.
 *  Any other context, or the default one pointed elsewhere with `DOCKER_HOST`,
 *  may be another machine's daemon. */
export function isLocalEngine(target: DockerTarget): boolean {
  return target.context === "default" && /^(unix|npipe):\/\//i.test(target.host);
}

export function sameDockerTarget(a: DockerTarget | null | undefined, b: DockerTarget | null | undefined): boolean {
  return Boolean(a && b && a.context === b.context && a.host === b.host);
}

const inContext = (target: DockerTarget, args: string[]) => [`--context=${target.context}`, ...args];

/** A command for the person to run at a local prompt, naming the context its
 *  container was listed from. The default context needs no flag: it is
 *  whatever that shell's Docker uses, which the staging notice asks them to
 *  check. A name is already limited to characters the shell leaves alone. */
export function stagedDockerCommand(context: string, command: string): string {
  return context === "default" || !CONTEXT_NAME.test(context) ? `docker ${command}` : `docker --context ${context} ${command}`;
}

export async function checkDocker(): Promise<boolean> {
  try {
    await shell("docker", ["--version"]);
    return true;
  } catch {
    return false;
  }
}

export async function listContainers(target: DockerTarget): Promise<DockerContainer[]> {
  const stdout = await shell("docker", inContext(target, [
    "ps",
    "-a",
    "--no-trunc",
    "--format",
    "{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}\t{{.State}}\t{{.Ports}}",
  ]));
  return stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const p = line.split("\t");
      return {
        id: p[0] ?? "",
        name: p[1] ?? "",
        image: p[2] ?? "",
        status: p[3] ?? "",
        state: p[4] ?? "unknown",
        ports: p[5] ?? "",
      };
    });
}

export async function listImages(target: DockerTarget): Promise<DockerImage[]> {
  const stdout = await shell("docker", inContext(target, [
    "images",
    "--no-trunc",
    "--format",
    "{{.ID}}\t{{.Repository}}\t{{.Tag}}\t{{.Size}}\t{{.CreatedAt}}",
  ]));
  return stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const p = line.split("\t");
      return { id: p[0] ?? "", repo: p[1] ?? "", tag: p[2] ?? "", size: p[3] ?? "", created: p[4] ?? "" };
    });
}

export type ContainerAction = "start" | "stop" | "remove";

/** Why an action did not run: what it was confirmed for is no longer true. */
export class DockerActionRefused extends Error {}

/**
 * Start, stop or remove the container that was inspected, on the daemon it
 * was inspected on. Immediately before the command, the context must still
 * name the same endpoint, and the container with this full ID must still be
 * there in a state the action expects; otherwise nothing runs. Docker itself
 * still refuses to remove a running container.
 */
export async function runContainerAction(target: DockerTarget, id: string, action: ContainerAction): Promise<void> {
  if (!FULL_ID.test(id)) throw new DockerActionRefused("Glyph needs the container's full ID to act on it. Refresh and try again.");
  if (!CONTEXT_NAME.test(target.context)) throw new DockerActionRefused("This Docker context name cannot be used safely. Nothing ran.");
  const now = parseContext(await shell("docker", ["context", "inspect", "--format", "{{json .}}", target.context]));
  if (now.host !== target.host) {
    throw new DockerActionRefused(`Docker context ${target.context} now points at ${now.host}, not ${target.host}. Nothing ran.`);
  }
  const [currentId, state] = (await shell("docker", inContext(target, ["inspect", "--type=container", "--format", "{{.Id}}\t{{.State.Status}}", id])))
    .trim().split("\t");
  if (currentId !== id) throw new DockerActionRefused("This container is no longer the one that was inspected. Nothing ran.");
  if (action === "stop" && state !== "running") throw new DockerActionRefused(`It is ${state || "not running"} now, not running. Nothing ran.`);
  if (action === "start" && state === "running") throw new DockerActionRefused("It is already running. Nothing ran.");
  await shell("docker", inContext(target, [action === "remove" ? "rm" : action, id]), 30);
}

export async function describeContainer(target: DockerTarget, id: string): Promise<DockerContainerDetail> {
  const [json, logs] = await Promise.all([
    shell("docker", inContext(target, ["inspect", "--type=container", "--format", "{{json .}}", id])),
    shell("docker", inContext(target, ["logs", "--tail", "200", id])).catch(() => ""),
  ]);
  const c = JSON.parse(json);
  const config = c.Config || {};
  const state = c.State || {};
  const hostConfig = c.HostConfig || {};
  const networkSettings = c.NetworkSettings || {};
  const networks = networkSettings.Networks || {};

  const ports: string[] = [];
  const exposed = config.ExposedPorts || {};
  const bindings = hostConfig.PortBindings || {};
  for (const port of Object.keys(exposed)) {
    const bound = bindings[port] || [];
    if (bound.length) {
      ports.push(`${bound.map((b: any) => `${b.HostIp}:${b.HostPort}`).join(", ")} → ${port}`);
    } else {
      ports.push(port);
    }
  }

  const mounts: string[] = (c.Mounts || []).map((m: any) => {
    const source = m.Source || m.Name || "-";
    return `${source} → ${m.Destination}${m.Type ? ` (${m.Type})` : ""}`;
  });

  return {
    id: c.Id || id,
    name: (c.Name || "").replace(/^\//, ""),
    image: config.Image || "-",
    imageId: c.Image || "-",
    state: state.Status || "unknown",
    status: state.Status || "unknown",
    created: c.Created || "",
    started: state.StartedAt || "",
    finished: state.FinishedAt || "",
    command: (config.Cmd || []).join(" ") || "-",
    entrypoint: (config.Entrypoint || []).join(" ") || "-",
    env: config.Env || [],
    labels: config.Labels || {},
    ports,
    mounts,
    networks: Object.keys(networks),
    ip: networkSettings.IPAddress || "-",
    restartPolicy: hostConfig.RestartPolicy?.Name || "-",
    health: state.Health?.Status,
    logs,
    inspect: JSON.stringify(c, null, 2),
  };
}

export async function getContainerStats(target: DockerTarget, id: string): Promise<DockerContainerStats | null> {
  const out = await shell("docker", inContext(target, [
    "stats",
    "--no-stream",
    "--format",
    "{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.NetIO}}\t{{.BlockIO}}\t{{.PIDs}}",
    id,
  ])).catch(() => "");
  if (!out.trim()) return null;
  const p = out.trim().split("\t");
  return {
    cpuPercent: p[0] || "-",
    memUsage: p[1] || "-",
    memLimit: p[1] ? p[1].split(" / ")[1] || "-" : "-",
    memPercent: p[2] || "-",
    netIo: p[3] || "-",
    blockIo: p[4] || "-",
    pids: p[5] || "-",
  };
}

export async function describeImage(target: DockerTarget, id: string): Promise<DockerImageDetail> {
  const [json, history] = await Promise.all([
    shell("docker", inContext(target, ["inspect", "--type=image", "--format", "{{json .}}", id])),
    shell("docker", inContext(target, ["history", "--format", "{{.CreatedBy}}\t{{.Size}}\t{{.CreatedAt}}", "--no-trunc", id])).catch(() => ""),
  ]);
  const im = JSON.parse(json);
  const config = im.Config || {};
  const rootfs = im.RootFS || {};

  return {
    id: im.Id || id,
    repo: (im.RepoTags?.[0] || "").split(":")[0] || "<none>",
    tag: (im.RepoTags?.[0] || "").split(":")[1] || "<none>",
    size: im.Size ? `${Math.round(im.Size / 1024 / 1024)}MB` : "-",
    created: im.Created || "",
    digest: im.RepoDigests?.[0] || "-",
    architecture: im.Architecture || "-",
    os: im.Os || "-",
    command: (config.Cmd || []).join(" ") || "-",
    entrypoint: (config.Entrypoint || []).join(" ") || "-",
    env: config.Env || [],
    labels: config.Labels || {},
    layers: rootfs.Layers || [],
    history: history
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const p = line.split("\t");
        return { command: p[0] || "-", size: p[1] || "-", created: p[2] || "-" };
      }),
    inspect: JSON.stringify(im, null, 2),
  };
}
