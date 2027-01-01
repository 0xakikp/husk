import { describe, expect, it } from "vitest";

import {
  fitWithinBudget,
  itemToRequestBlock,
  scanForSecrets,
  type AiContextItem,
} from "./contextItems";

function contextItem(id: string, bytes: number): AiContextItem {
  return {
    id,
    kind: "terminal",
    icon: "›_",
    label: id,
    source: "terminal",
    preview: id,
    bytes,
    sensitive: false,
    sensitiveReasons: [],
    removable: true,
  };
}

describe("AI context safety", () => {
  it("keeps only complete items within the selected budget and reports every omission", () => {
    const first = contextItem("first", 7 * 1024);
    const tooLarge = contextItem("too-large", 3 * 1024);
    const final = contextItem("final", 1 * 1024);

    const result = fitWithinBudget([first, tooLarge, final], 8);

    expect(result.kept).toEqual([first, final]);
    expect(result.dropped).toEqual([tooLarge]);
  });

  it("warns about sensitive filenames and token-shaped values before they are attached", () => {
    expect(scanForSecrets(".env.production", "PORT=3000")).toContain("sensitive filename");
    expect(scanForSecrets("terminal output", "token=super-secret-value")).toContain("assigned secret");
    expect(scanForSecrets("terminal output", "AWS_SECRET_ACCESS_KEY=example-secret-value")).toContain("assigned secret");
    expect(scanForSecrets("terminal output", "tool --password example-password")).toContain("credential argument");
    expect(scanForSecrets("terminal output", "ghp_abcdefghijklmnopqrstuvwxyz")).toContain("GitHub token");
  });

  it.each(["token", "password", "api_key", "DATABASE_PASSWORD", "AWS_SECRET_ACCESS_KEY", "SERVICE_AUTH_TOKEN"])(
    "recognizes quoted JSON credential key %s without relying on a token-shaped value", (key) => {
      for (const text of [JSON.stringify({ [key]: "example-sensitive-value" }), JSON.stringify({ [key]: "example-sensitive-value" }, null, 2)]) {
        expect(scanForSecrets("tool output", text)).toContain("assigned secret");
      }
    },
  );

  it("recognizes single-quoted credential keys while retaining unquoted assignment detection", () => {
    for (const text of ["{'token': 'example-sensitive-value'}", "DATABASE_PASSWORD=example-sensitive-value", "password: example-sensitive-value"]) {
      expect(scanForSecrets("tool output", text)).toContain("assigned secret");
    }
  });

  it.each([
    '{"name":"example-project","region":"us-east-1","port":3000}',
    '{"description":"Documentation about token and password fields"}',
    '{"token":"","password":null,"api_key":false}',
    '{"tokenCount":42,"passwordRequired":true}',
  ])("does not flag ordinary JSON without a recognized credential assignment: %s", (text) => {
    expect(scanForSecrets("tool output", text)).toEqual([]);
  });

  it("builds the inspected terminal block exactly as it is sent to the model", () => {
    const item = { ...contextItem("output", 12), preview: "pnpm test\npassed" };

    expect(itemToRequestBlock(item)).toBe("\n\nActive terminal output:\n```\npnpm test\npassed\n```");
  });
});

describe("credential files with no telling key name (Phase 12 audit)", () => {
  it.each([
    ["Kubernetes client key", "users:\n- name: admin\n  user:\n    client-key-data: LS0tLS1CRUdJTiBSU0EgUFJJVkFURSBLRVk=\n"],
    ["registry credential", '{\n  "auths": {\n    "registry.example.invalid": {\n      "auth": "dXNlcjpwYXNzd29yZDEyMw=="\n    }\n  }\n}'],
    ["npm token", "//registry.npmjs.org/:_authToken=npm_abcdefghijklmnopqrstuvwxyz0123456789\n"],
    ["npm token", "_auth=dXNlcjpwYXNzd29yZA==\n"],
    ["npm token", "Created npm_abcdefghijklmnopqrstuvwxyz0123456789\n"],
    ["netrc password", "machine api.example.invalid login me password s3cretvalue\n"],
    ["netrc password", "machine api.example.invalid\n  login me\n  password s3cretvalue\n"],
    ["pgpass password", "db.example.invalid:5432:app:appuser:hunter2hunter2\n"],
    ["address with a password", "DATABASE_URL is postgres://app:p4ssw0rd@db.example.invalid:5432/app"],
    ["address with a password", "redis://:sekrit@cache.example.invalid:6379"],
    // Assembled here so the fixture is not a webhook URL in the source, which push protection blocks.
    ["Slack webhook", ["https://hooks.slack.com", "services", "T00000000", "B00000000", "X".repeat(24)].join("/")],
    // A container's environment as docker inspect prints it (infrastructure review).
    ["assigned secret", '"Env": [\n  "GITLAB_TOKEN=fixture-not-a-real-value",\n  "DB_PASS=fixture-not-real"\n]'],
    ["assigned secret", "MYSQL_PWD=fixture-not-real\n"],
    ["assigned secret", "ENCRYPTION_KEY: fixture-not-a-real-value\n"],
    ["API key", ["sk", "live", "0123456789abcdefABCDEF"].join("_")],
    ["GitLab token", `glpat-${"x".repeat(20)}`],
    ["Vault token", `hvs.${"x".repeat(24)}`],
    ["Kubernetes Secret", "apiVersion: v1\nkind: Secret\nmetadata:\n  name: app\ndata:\n  DB_URL: cG9zdGdyZXM6Ly9maXh0dXJl\n"],
    ["Kubernetes Secret", '{"apiVersion":"v1","kind":"Secret","data":{"tls.key":"Zml4dHVyZQ=="}}'],
  ])("finds a %s", (reason, text) => {
    expect(scanForSecrets("output", text)).toContain(reason);
  });

  it.each([
    ["a commit", "commit 3f2a1b\nAuthor: Fixture <fixture@example.invalid>\n\n    Fix login form password field label\n"],
    ["addresses without a password", "See https://github.com/org/repo and postgres://localhost:5432/db and ssh://git@host:22/repo.git"],
    ["a compiler error", "src/app.ts:12:5 - error TS2304: Cannot find name 'x'."],
    ["a grep match", "src/a.ts:12:const x = 1;"],
    ["kubectl output", "NAME   READY   STATUS\napi-1  1/1     Running"],
    ["advice", "Set a password with --password-file, never on the command line."],
    ["variable references", "variables:\n  GITLAB_TOKEN: $CI_JOB_TOKEN\n  DB_PASS: ${DB_PASS}\n"],
    ["code", "const csrf_token = request.cookies.get(name);\nconst MAX_KEY = 1024;\n"],
    ["secret-related kinds", "kind: SealedSecret\n---\nkind: ExternalSecret\n---\nkind: SecretStore\n"],
    ["a file-name variable", "GITLAB_TOKEN_FILE=/run/secrets/gitlab\n"],
  ])("leaves %s alone", (_name, text) => {
    expect(scanForSecrets("output", text)).toEqual([]);
  });

  it("knows credential files by name", () => {
    for (const path of ["/home/me/.kube/config", "/home/me/.docker/config.json", "/home/me/.npmrc", ".netrc", "/home/me/.pgpass", "/home/me/.git-credentials", "deploy/kubeconfig.yaml", "/home/me/.ssh/id_ecdsa"]) {
      expect(scanForSecrets(path, ""), path).toEqual(["sensitive filename"]);
    }
    for (const path of ["src/config.ts", "/home/me/.kube/cache/discovery", "README.md", "docker-compose.yml"]) {
      expect(scanForSecrets(path, ""), path).toEqual([]);
    }
  });
});
