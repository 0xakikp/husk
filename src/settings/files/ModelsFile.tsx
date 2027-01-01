import { useEffect, useState } from "react";
import { MODELS } from "../../ai/models";
import { CLI_SUBSCRIPTION_MODE, PROVIDERS, type Provider } from "../../ai/providers";
import { engineCapabilities } from "../../ai/engineCapabilities";
import { loadConfig, updateConfig, useConfig, useKey, useKeyError, setKey, providerBaseURL } from "../../ai/store";
import { codexCliModels, type CodexCliModel } from "../../ai/codexCli";
import { codexModelOptions } from "../../ai/codexModels";
import { cliAvailable, cliCommand, cliDisplayName, cliLoginHelp } from "../../ai/cliProvider";
import {
  ConfigEditor,
  CfgArt,
  CfgAct,
  CfgBlank,
  CfgBool,
  CfgComment,
  CfgEnum,
  CfgRow,
  CfgSection,
  CfgStr,
  CfgText,
} from "../config/controls";
import { BANNERS } from "../config/banners";
import { LocalModelsBlock } from "./LocalModelsBlock";
import { lastLocalCheck, useLocalCatalog } from "../../ai/localRuntime";
import { setPrefs, usePrefs } from "../preferences";

type ModelsView = { kind: "overview" } | { kind: "provider"; id: string };

function maskKey(k: string): string {
  if (!k) return "";
  if (k.length <= 10) return "••••••••";
  return `${k.slice(0, 7)}…${k.slice(-4)}`;
}

/** Describe the selected access method without claiming the CLI is connected. */
function SubscriptionModeNotice({ provider, onManage }: { provider: Provider; onManage: () => void }) {
  const providerName = provider.label.replace(/\s*\(my subscription\)\s*$/i, "");
  const showApiProviders = () => {
    const section = document.getElementById("api-provider-access");
    section?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
    section?.focus({ preventScroll: true });
  };
  return (
    <aside className="settings-subscription-notice" role="note" aria-label={`${providerName} subscription`}>
      <div className="settings-subscription-heading">
        <div>
          <strong>{providerName} subscription</strong>
          <p>Uses your signed-in CLI account. No API key required.</p>
        </div>
        <button type="button" className="settings-subscription-action" onClick={onManage}>Manage connection</button>
      </div>
      <details className="settings-advanced-group settings-subscription-details">
        <summary><span>Access and approvals</span></summary>
        <div className="settings-subscription-copy">
          <p>{CLI_SUBSCRIPTION_MODE.works}</p>
          <p>{CLI_SUBSCRIPTION_MODE.safety}</p>
          <p>API providers are optional. <button type="button" className="settings-subscription-action" onClick={showApiProviders}>View API providers</button></p>
        </div>
      </details>
    </aside>
  );
}

/** One provider's inspector content with keychain-backed API key editing. */
function ProviderBlock({ provider }: { provider: Provider }) {
  const apiKey = useKey(provider.id);
  const keyError = useKeyError(provider.id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  /* The CLI provider needs no key but is not therefore usable — it needs the
     binary. Reporting `configured = true` because it is keyless would promise a
     provider that cannot answer, which is what made the MCP marketplace worth
     deleting. */
  const isCli = provider.kind === "cli";
  const cli = provider.cli;
  const cliName = cli ? cliDisplayName(cli) : "CLI";
  const command = cli ? cliCommand(cli) : "cli";
  const [cliReady, setCliReady] = useState(false);
  const [checkingCli, setCheckingCli] = useState(false);
  useEffect(() => {
    if (!isCli || !cli) return;
    void cliAvailable(cli).then(setCliReady);
  }, [isCli, cli]);

  const refreshCli = () => {
    if (!isCli || !cli) return;
    setCheckingCli(true);
    void cliAvailable(cli, true)
      .then((ready) => {
        setCliReady(ready);
        window.dispatchEvent(new Event("husk-cli-availability-changed"));
      })
      .finally(() => setCheckingCli(false));
  };

  const startEdit = () => {
    setDraft(apiKey || "");
    setEditing(true);
  };
  const save = () => {
    const v = draft.trim();
    if (v) setKey(provider.id, v);
    setEditing(false);
    setDraft("");
  };
  const clear = () => {
    setKey(provider.id, "");
    setEditing(false);
    setDraft("");
  };

  return (
    <>
      <CfgRow name="label" comment="Display name for this provider in the model picker.">
        <CfgStr>{provider.label}</CfgStr>
      </CfgRow>
      {provider.baseURL ? (
        <CfgRow name="baseURL" comment="Override the API endpoint. Leave empty unless using a proxy or self-hosted gateway.">
          <CfgStr>{provider.baseURL}</CfgStr>
        </CfgRow>
      ) : null}
      {isCli ? (
        <CfgRow
          name="login"
          comment={
            cliReady
              ? `Uses the ${cliName} CLI you are already signed into. No API key; usage draws on that account instead of per-token billing.`
              : cli ? `Not found. ${cliLoginHelp(cli)} Then press refresh.` : "This CLI provider is not configured correctly."
          }
        >
          <CfgStr>{cliReady ? `${command} CLI detected` : `${command} CLI not on PATH`}</CfgStr>
          <CfgAct onClick={refreshCli}>{checkingCli ? "Checking…" : "Refresh"}</CfgAct>
        </CfgRow>
      ) : provider.keyless ? (
        <CfgRow name="keyless" comment="This provider needs no API key.">
          <CfgBool value={true} disabled onChange={() => {}} />
        </CfgRow>
      ) : editing ? (
        <>
          <CfgRow name="apiKey" comment="Stored in your OS keychain.">
            <CfgText secret value={draft} onChange={setDraft} placeholder={`${provider.label} API key`} widthCh={34} />
          </CfgRow>
          <CfgRow>
            <CfgAct onClick={save}>Save</CfgAct>
            <CfgAct onClick={() => { setEditing(false); setDraft(""); }}>Cancel</CfgAct>
            {apiKey ? <CfgAct onClick={clear} danger>Clear</CfgAct> : null}
          </CfgRow>
        </>
      ) : (
        <CfgRow name="apiKey" comment={apiKey ? "Stored in your OS keychain." : "No key set."}>
          <CfgStr>{apiKey ? maskKey(apiKey) : ""}</CfgStr>
          <CfgAct onClick={startEdit}>{apiKey ? "Edit" : "Add key"}</CfgAct>
        </CfgRow>
      )}
      {keyError ? <p role="alert" className="px-3 text-xs text-destructive">{keyError}</p> : null}
      <CfgRow
        name="configured"
        comment={
          isCli
            ? `Whether the ${command} CLI was found on PATH.`
            : "Whether a key is stored for this provider in your OS keychain."
        }
      >
        <CfgBool value={isCli ? cliReady : provider.keyless || !!apiKey} disabled onChange={() => {}} />
      </CfgRow>
      {isCli ? (
        <CfgComment>Signed-in CLI models propose actions; Glyph validates and runs enabled workspace and integration actions under the same review rules as API models.</CfgComment>
      ) : null}
    </>
  );
}

/** Whether a provider can answer, from local facts only (shared with the AI summary). */
export function useProviderAvailability(provider: Provider) {
  const apiKey = useKey(provider.id);
  const config = useConfig();
  useLocalCatalog();
  const isCli = provider.kind === "cli";
  const cli = provider.cli;
  const command = cli ? cliCommand(cli) : "cli";
  const [cliReady, setCliReady] = useState(false);

  useEffect(() => {
    if (!isCli || !cli) return;
    void cliAvailable(cli).then(setCliReady);
  }, [isCli, cli]);

  if (isCli) {
    return {
      ready: cliReady,
      state: cliReady ? `${command} CLI detected` : `${command} CLI not found`,
    };
  }
  if (provider.id === "local") {
    // Readiness is what the server said when last checked, never assumed.
    const check = lastLocalCheck(providerBaseURL(config, "local"))?.check;
    if (!check) return { ready: false, state: "not checked" };
    if (check.state !== "ready") return { ready: false, state: check.state === "absent" ? "not running" : "not usable" };
    return { ready: check.models.length > 0, state: check.models.length ? `${check.runtime} · ${check.models.length} model${check.models.length === 1 ? "" : "s"}` : "serves no models" };
  }
  if (provider.keyless) return { ready: true, state: "ready" };
  return { ready: !!apiKey, state: apiKey ? "API key configured" : "API key needed" };
}

function ModelProviderCard({
  provider,
  active,
  onOpen,
}: {
  provider: Provider;
  active: boolean;
  onOpen: () => void;
}) {
  const availability = useProviderAvailability(provider);
  const detail = provider.kind === "cli"
    ? "Uses your signed-in subscription"
    : provider.id === "local"
      ? "LM Studio, Ollama, or compatible server"
      : provider.baseURL ?? "API-key model access";

  return (
    <button
      type="button"
      className={`model-provider-card ${active ? "is-active" : ""}`}
      onClick={onOpen}
    >
      <span className={`model-provider-dot ${availability.ready ? "is-ready" : ""}`} aria-hidden="true" />
      <span className="model-provider-copy">
        <strong>{provider.label}</strong>
        <small>{detail}</small>
        <em className={availability.ready ? "is-ready" : ""}>{availability.state}</em>
      </span>
      {active ? <span className="model-provider-active">default</span> : null}
      <span className="model-provider-chevron" aria-hidden="true">›</span>
    </button>
  );
}

function ProviderDirectory({
  config,
  onOpen,
}: {
  config: ReturnType<typeof loadConfig>;
  onOpen: (id: string) => void;
}) {
  const cliProviders = PROVIDERS.filter((provider) => provider.kind === "cli");
  const apiProviders = PROVIDERS.filter((provider) => provider.kind !== "cli");

  return (
    <>
      <section className="model-provider-directory" aria-label="AI providers">
        <div className="model-provider-directory-head">
          <div>
            <h2>Providers <span>{PROVIDERS.length}</span></h2>
            <small>Manage accounts, API keys, and local connections.</small>
          </div>
        </div>

        <div className="model-provider-group">
          <p className="model-provider-group-label">Subscription / CLI</p>
          <div className="model-provider-grid">
            {cliProviders.map((provider) => (
              <ModelProviderCard
                key={provider.id}
                provider={provider}
                active={config.providerId === provider.id}
                onOpen={() => onOpen(provider.id)}
              />
            ))}
          </div>
        </div>

        <div id="api-provider-access" className="model-provider-group" role="group" tabIndex={-1} aria-label="API and local providers">
          <p className="model-provider-group-label">API and local</p>
          <div className="model-provider-grid">
            {apiProviders.map((provider) => (
              <ModelProviderCard
                key={provider.id}
                provider={provider}
                active={config.providerId === provider.id}
                onOpen={() => onOpen(provider.id)}
              />
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

function ModelProviderInspector({
  provider,
  config,
  onUpdate,
  onBack,
}: {
  provider: Provider;
  config: ReturnType<typeof loadConfig>;
  onUpdate: (patch: Partial<ReturnType<typeof loadConfig>>) => void;
  onBack: () => void;
}) {
  return (
    <section className="model-provider-inspector" aria-label={`${provider.label} provider settings`}>
      <header className="model-provider-inspector-head">
        <button type="button" onClick={onBack}>← all providers</button>
        <div>
          <h2>{provider.label}</h2>
          <p>{provider.kind === "cli" ? "Subscription CLI connection" : provider.id === "local" ? "Local model connection" : "API provider connection"}</p>
        </div>
      </header>
      <CfgSection name="connection" />
      {provider.id === "local" ? (
        <LocalModelsBlock config={config} onUpdate={onUpdate} />
      ) : (
        <ProviderBlock provider={provider} />
      )}
      <CfgBlank />
      {/* What it can do here (10C, roadmap §6): how Glyph runs it. */}
      <CfgSection name="in_glyph" />
      <CfgComment>What this engine can do in Glyph, from how Glyph runs it.</CfgComment>
      {engineCapabilities(provider).map((row) => <CfgRow key={row.name} name={row.name}><CfgStr>{row.value}</CfgStr></CfgRow>)}
    </section>
  );
}

export function ModelsFile() {
  const prefs = usePrefs();
  const config = useConfig();
  const [codexModels, setCodexModels] = useState<CodexCliModel[]>([]);
  const [view, setView] = useState<ModelsView>({ kind: "overview" });
  const subscriptionProvider = PROVIDERS.find((provider) => provider.id === config.providerId && provider.kind === "cli");
  const selectedProvider = view.kind === "provider"
    ? PROVIDERS.find((provider) => provider.id === view.id) ?? null
    : null;

  useEffect(() => {
    const refresh = () => { void codexCliModels(true).then(setCodexModels); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  const listed = [
    ...MODELS.map((model) => ({
      value: model.id,
      label: `${model.label} · ${model.provider.label}`,
      providerId: model.provider.id,
    })),
    ...codexModelOptions(codexModels, config.providerId === "codex" ? config.model : undefined).map((model) => ({
      value: model.id,
      label: `${model.label} · Codex (my subscription)`,
      providerId: "codex",
    })),
  ];
  /* A model chosen elsewhere, such as a local server's, is shown as it is,
     not as the list's first entry. */
  const currentProvider = PROVIDERS.find((provider) => provider.id === config.providerId);
  const modelOptions = config.model && !listed.some((option) => option.value === config.model)
    ? [{ value: config.model, label: `${config.model} · ${currentProvider?.label ?? config.providerId}`, providerId: config.providerId }, ...listed]
    : listed;

  return (
    <ConfigEditor>
      <CfgArt lines={BANNERS.models} />
      <CfgBlank />

      {view.kind === "overview" ? (
        <>
          <CfgSection name="ai" />
          <CfgRow name="defaultModel" comment="Used by the composer, suggestions, and quick actions.">
            <CfgEnum
              value={config.model}
              options={modelOptions}
              onChange={(model) => {
                const option = modelOptions.find((item) => item.value === model);
                if (option) updateConfig({ model, providerId: option.providerId });
              }}
            />
          </CfgRow>
          <CfgComment>Agents use this model unless an override is set in AI → Agents.</CfgComment>
          <CfgRow name="replyLength" comment="Adaptive gives each reply room for what was asked: more for reviews, detailed technical questions and edits. Concise keeps answers short (edits keep full room). Extended allows up to 16K tokens on any API reply. API providers bill the tokens actually generated; a model's own limit always applies, and signed-in CLIs keep their own limits.">
            <CfgEnum
              value={prefs.aiReplyLength}
              options={[{ value: "concise", label: "Concise" }, { value: "adaptive", label: "Adaptive" }, { value: "extended", label: "Extended" }]}
              onChange={(aiReplyLength) => setPrefs({ aiReplyLength })}
            />
          </CfgRow>
          {subscriptionProvider ? <SubscriptionModeNotice provider={subscriptionProvider} onManage={() => setView({ kind: "provider", id: subscriptionProvider.id })} /> : null}
          <CfgBlank />
          <ProviderDirectory config={config} onOpen={(id) => setView({ kind: "provider", id })} />
          <CfgComment>Keys never leave the OS keychain; nothing is synced.</CfgComment>
        </>
      ) : selectedProvider ? (
        <ModelProviderInspector
          provider={selectedProvider}
          config={config}
          onUpdate={updateConfig}
          onBack={() => setView({ kind: "overview" })}
        />
      ) : (
        <CfgRow><CfgAct onClick={() => setView({ kind: "overview" })}>Back to providers</CfgAct></CfgRow>
      )}
    </ConfigEditor>
  );
}
