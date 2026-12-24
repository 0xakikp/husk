import { useCallback, useEffect, useState } from "react";
import { ConfigEditor, CfgComment, CfgSection } from "../config/controls";
import { usePrefs } from "../preferences";
import { openSettingsArea } from "../settingsNavigation";
import { PROVIDERS, type Provider } from "../../ai/providers";
import { getKey, subscribeKeys, useConfig } from "../../ai/store";
import { CLI_PROVIDER_IDS, cliDisplayName, cliLoginHelp } from "../../ai/cliProvider";
import { connectionEnabled, setConnectionEnabled } from "../../ai/connections";
import { loadMcpServers } from "../../mcp/store";
import { useWorkspaceRoot } from "../../workspace/store";
import {
  cliInfo, cliState, githubAccounts, readGitHubAccounts, stateLabel,
  type CliInfo, type CliTool, type ConnectionAccount, type ConnectionState,
} from "../../connections/connectionModel";
import { readCommitIdentity, type CommitIdentity } from "../../git/commitIdentity";
import { addressText, sourceText } from "../../git/CommitIdentityLine";
import { displayEntryName } from "../../explorer/entryNames";
import "./ConnectionsFile.css";

/**
 * Settings → Connections. A local management surface over what Glyph already
 * uses; no Glyph account, no cloud sign-in. Discovery reads local facts only:
 * no AI request is sent, no CLI is installed or signed in, and credentials
 * are never read. Turning a connection off hides it from pickers without
 * signing out of it.
 */

function StateMark({ state, label }: { state: ConnectionState; label: string }) {
  return <span className="conn-state" data-state={state}><span className="conn-dot" aria-hidden="true" />{label}</span>;
}

function EnableSwitch({ id, name }: { id: string; name: string }) {
  usePrefs();
  const enabled = connectionEnabled(id);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={`Offer ${name} in model pickers`}
      title={enabled ? "Shown in model pickers. Turning this off does not sign you out." : "Hidden from model pickers. Still signed in; nothing was changed in the tool."}
      className="conn-switch"
      onClick={() => setConnectionEnabled(id, !enabled)}
    >
      <span aria-hidden="true" />
    </button>
  );
}

function useCliInfo(tools: readonly CliTool[]) {
  const [infos, setInfos] = useState<Partial<Record<CliTool, CliInfo>>>({});
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    setInfos({});
    for (const tool of tools) {
      void cliInfo(tool).then((info) => { if (live) setInfos((current) => ({ ...current, [tool]: info })); })
        .catch(() => { if (live) setInfos((current) => ({ ...current, [tool]: { tool, installed: false, path: null, version: null, signIn: "unknown" } })); });
    }
    return () => { live = false; };
  }, [revision, tools]);
  return { infos, refresh: useCallback(() => setRevision((value) => value + 1), []) };
}

const AGENT_TOOLS = CLI_PROVIDER_IDS as readonly CliTool[];
const SERVICE_TOOLS: readonly CliTool[] = ["gh", "git"];

function agentProvider(cli: string): Provider | undefined {
  return PROVIDERS.find((provider) => provider.cli === cli);
}

function CodingAgents() {
  const { infos, refresh } = useCliInfo(AGENT_TOOLS);
  const config = useConfig();
  return <>
    <CfgSection name="codingAgents" />
    <CfgComment>Command-line agents you have installed and signed in to yourself. Glyph runs them with your subscription and never reads, copies or refreshes their sign-in.</CfgComment>
    <ul className="conn-list" aria-label="Coding agents">
      {CLI_PROVIDER_IDS.map((cli) => {
        const info = infos[cli] ?? null;
        const state = cliState(info);
        const { label, detail } = stateLabel(state, info);
        const provider = agentProvider(cli);
        const isDefault = provider && config.providerId === provider.id;
        return (
          <li key={cli} className="conn-row" data-setting-key={`connection.${cli}`}>
            <div className="conn-main">
              <div className="conn-title">
                <strong>{cliDisplayName(cli)}</strong>
                <StateMark state={state} label={label} />
                {isDefault ? <span className="conn-tag">Default</span> : null}
              </div>
              <p className="conn-detail">{detail}</p>
              {info?.installed ? (
                <p className="conn-meta">
                  {info.version ? <span>{info.version}</span> : <span>Version not reported</span>}
                  {info.path ? <span className="conn-path" title={info.path}>{info.path}</span> : null}
                </p>
              ) : state === "unavailable" ? (
                <p className="conn-meta">{cliLoginHelp(cli)}</p>
              ) : null}
              <p className="conn-meta">Uses your {cliDisplayName(cli)} subscription, not API billing.</p>
            </div>
            {provider ? <EnableSwitch id={provider.id} name={cliDisplayName(cli)} /> : null}
          </li>
        );
      })}
    </ul>
    <div className="conn-actions">
      <button type="button" onClick={refresh}>Check again</button>
      <button type="button" onClick={() => openSettingsArea("models")}>Models and defaults</button>
    </div>
  </>;
}

function AiProviders() {
  const config = useConfig();
  const [, setTick] = useState(0);
  useEffect(() => subscribeKeys(() => setTick((value) => value + 1)), []);
  const apiProviders = PROVIDERS.filter((provider) => provider.kind !== "cli");
  return <>
    <CfgSection name="aiProviders" />
    <CfgComment>API providers and local endpoints. Keys stay in your system keychain and are never shown here. API use is billed by the provider to your key.</CfgComment>
    <ul className="conn-list" aria-label="AI providers">
      {apiProviders.map((provider) => {
        const keyed = provider.keyless || !!getKey(provider.id);
        const state: ConnectionState = keyed ? "installed" : "unavailable";
        const label = provider.keyless ? "Endpoint" : keyed ? "Key saved" : "No key";
        const detail = provider.keyless
          ? "Local or self-hosted endpoint. Reachability is checked when you send."
          : keyed ? "Key saved in the keychain. It is checked when you send." : "Add a key to use this provider.";
        return (
          <li key={provider.id} className="conn-row" data-setting-key={`connection.${provider.id}`}>
            <div className="conn-main">
              <div className="conn-title">
                <strong>{provider.label}</strong>
                <StateMark state={state} label={label} />
                {config.providerId === provider.id ? <span className="conn-tag">Default</span> : null}
              </div>
              <p className="conn-detail">{detail}</p>
              <p className="conn-meta">{provider.keyless ? "No API billing through Glyph." : "Billed to your API key."}</p>
            </div>
            <EnableSwitch id={provider.id} name={provider.label} />
          </li>
        );
      })}
    </ul>
    <div className="conn-actions">
      <button type="button" onClick={() => openSettingsArea("models")}>Manage keys and endpoints</button>
    </div>
  </>;
}

type IdentityRead = { state: "idle" | "reading" | "failed" } | { state: "read"; identity: CommitIdentity };

/** The Git identity row's mark: whether Git has a commit author here, not
 *  only whether Git is installed. */
function gitAuthorMark(git: CliInfo | null, root: string, read: IdentityRead): { state: ConnectionState; label: string; detail: string } {
  if (!git?.installed) return { state: cliState(git), label: stateLabel(cliState(git), git).label, detail: "Open a workspace to see the commit author Git would use." };
  if (!root) return { state: "installed", label: "No workspace", detail: "Open a workspace to see the commit author Git would use." };
  if (read.state === "failed") return { state: "unavailable", label: "Could not read", detail: "Git could not report the commit author for this workspace." };
  if (read.state !== "read") return { state: "unknown", label: "Checking…", detail: "Reading the commit author Git would use." };
  const status = read.identity.author.status;
  if (status === "set") return { state: "ready", label: "Configured", detail: "" };
  if (status === "fallback") return { state: "installed", label: "Not set in Git", detail: "" };
  return { state: "unavailable", label: "Not set here", detail: "No commit author is set for this workspace. Git will refuse to commit until one is set." };
}

function DeveloperServices() {
  const { infos } = useCliInfo(SERVICE_TOOLS);
  const root = useWorkspaceRoot();
  const [accounts, setAccounts] = useState<ConnectionAccount[] | null>(null);
  const [accountError, setAccountError] = useState("");
  const [checking, setChecking] = useState(false);
  // The same read as Source Control's "Commits as …", so both say the same.
  const [identityRead, setIdentityRead] = useState<IdentityRead>({ state: "idle" });
  const mcpGitHub = loadMcpServers().some((server) => server.integration === "github" && server.enabled);
  const gh = infos.gh ?? null;
  const git = infos.git ?? null;

  useEffect(() => {
    let live = true;
    const read = Boolean(root && git?.installed);
    setIdentityRead({ state: read ? "reading" : "idle" });
    if (read) void readCommitIdentity(root).then(
      (identity) => { if (live) setIdentityRead({ state: "read", identity }); },
      () => { if (live) setIdentityRead({ state: "failed" }); });
    return () => { live = false; };
  }, [root, git?.installed]);

  const showAccounts = async () => {
    setChecking(true);
    setAccountError("");
    try {
      setAccounts(githubAccounts(await readGitHubAccounts(), mcpGitHub));
    } catch (error) {
      setAccountError(String(error));
    } finally {
      setChecking(false);
    }
  };

  const identity = identityRead.state === "read" ? identityRead.identity : null;
  const originRemote = identity?.remotes?.find((remote) => remote.name === "origin");
  const origin = originRemote ? (originRemote.pushConfigured ? originRemote.push[0] : originRemote.fetch[0]) ?? null : null;
  const author = gitAuthorMark(git, root, identityRead);
  const ghState = cliState(gh);
  const ghLabel = stateLabel(ghState, gh);
  return <>
    <CfgSection name="developerServices" />
    <CfgComment>GitHub and Git as your tools already have them. Glyph never changes accounts or SSH configuration, changes Git configuration and remotes only when you ask, and does not share these credentials with AI providers.</CfgComment>
    <ul className="conn-list" aria-label="Developer services">
      <li className="conn-row" data-setting-key="connection.github">
        <div className="conn-main">
          <div className="conn-title">
            <strong>GitHub</strong>
            <StateMark state={ghState} label={gh?.installed ? (gh.signIn === "found" ? "GitHub CLI signed in" : ghLabel.label) : ghLabel.label} />
          </div>
          <p className="conn-detail">
            {gh?.installed
              ? `GitHub CLI${gh.version ? ` · ${gh.version.replace(/^gh version /, "")}` : ""}. Several accounts can be signed in; the active one is chosen in gh, never switched by Glyph.`
              : "Install the GitHub CLI and run gh auth login to connect accounts."}
          </p>
          {mcpGitHub ? <p className="conn-meta">GitHub integration (MCP) is configured with its own token.</p> : null}
          {accounts ? (
            accounts.length ? (
              <ul className="conn-accounts" aria-label="GitHub accounts">
                {accounts.map((account) => (
                  <li key={account.id}>
                    <span className="conn-account-login">{account.login}</span>
                    <span className="conn-meta">{account.host} · {account.source === "gh-cli" ? `GitHub CLI${account.storage ? ` (${account.storage})` : ""}` : "Integration"}</span>
                    {account.active ? <span className="conn-tag">Active in gh</span> : null}
                    {account.state === "invalid" ? <StateMark state="unavailable" label="Sign-in failed" /> : null}
                  </li>
                ))}
              </ul>
            ) : <p className="conn-meta">No accounts are signed in to the GitHub CLI.</p>
          ) : null}
          {accountError ? <p className="conn-meta" role="alert">{accountError}</p> : null}
        </div>
        {gh?.installed ? (
          <button type="button" className="conn-inline-action" disabled={checking} onClick={() => void showAccounts()}
            title="Runs gh auth status, which checks your accounts with GitHub. Tokens are never shown or kept.">
            {checking ? "Checking…" : accounts ? "Check again" : "Show accounts"}
          </button>
        ) : null}
      </li>
      <li className="conn-row" data-setting-key="connection.git">
        <div className="conn-main">
          <div className="conn-title">
            <strong>Git identity</strong>
            <StateMark state={author.state} label={author.label} />
          </div>
          {identity && identity.author.status !== "missing" ? (
            <p className="conn-detail">
              Commits in this workspace are authored as <strong>{displayEntryName(identity.author.name)}</strong> &lt;{displayEntryName(identity.author.email)}&gt;
              <span className="conn-meta"> · email from {sourceText(identity.author.emailSource, "email")}</span>
            </p>
          ) : <p className="conn-detail">{author.detail}</p>}
          {origin ? <p className="conn-meta">Pushes to {addressText(origin)}. The commit author, a GitHub account and the way Git reaches a remote are separate. Glyph shows them and changes none without asking.</p> : null}
        </div>
      </li>
    </ul>
  </>;
}

function ToolConnections() {
  const servers = loadMcpServers();
  return <>
    <CfgSection name="toolConnections" />
    <CfgComment>MCP servers that give Ask Glyph extra tools. Actions that change something always ask first.</CfgComment>
    {servers.length ? (
      <ul className="conn-list" aria-label="Tool connections">
        {servers.map((server) => (
          <li key={server.id} className="conn-row" data-setting-key={`connection.mcp.${server.id}`}>
            <div className="conn-main">
              <div className="conn-title">
                <strong>{server.name}</strong>
                <StateMark state={server.enabled ? "installed" : "unavailable"} label={server.enabled ? "On" : "Off"} />
                {server.readOnly ? <span className="conn-tag">Read-only</span> : null}
              </div>
              <p className="conn-meta conn-path">{server.command}</p>
            </div>
          </li>
        ))}
      </ul>
    ) : <p className="conn-empty">No MCP servers yet.</p>}
    <div className="conn-actions">
      <button type="button" onClick={() => openSettingsArea("mcp")}>Manage integrations</button>
    </div>
  </>;
}

export function ConnectionsFile() {
  return <ConfigEditor>
    <CfgComment>Everything here stays on this device. There is no Glyph account: each tool keeps its own sign-in, and turning a connection off only hides it from Glyph’s pickers.</CfgComment>
    <CodingAgents />
    <AiProviders />
    <DeveloperServices />
    <ToolConnections />
  </ConfigEditor>;
}
