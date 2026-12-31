import { useEffect, useState } from "react";
import { PROVIDERS, type Provider } from "./providers";
import { MODELS } from "./models";
import { getKey, loadConfig, providerBaseURL } from "./store";
import { codexCliModels, type CodexCliModel } from "./codexCli";
import { codexModelOptions } from "./codexModels";
import { CLI_PROVIDER_IDS, EMPTY_CLI_AVAILABILITY, cliAvailable, type CliAvailability } from "./cliProvider";
import { connectionEnabled } from "./connections";
import { localModelOptions, useLocalCatalog } from "./localRuntime";

/** The models a conversation can choose, shared by the footer picker and
 *  the detached window so both offer exactly the same list. */
export type ModelOption = {
  providerId: string;
  providerLabel: string;
  model: string;
  label: string;
  billing: "subscription" | "api" | "endpoint";
};

/** Usable now: enabled in Connections, and a key saved, a keyless endpoint,
 *  or an installed CLI. Nothing here proves a sign-in or endpoint works. */
export function providerUsable(provider: Provider, availability: CliAvailability): boolean {
  if (!connectionEnabled(provider.id)) return false;
  if (provider.kind === "cli") return provider.cli ? availability[provider.cli] : false;
  return !!provider.keyless || !!getKey(provider.id);
}

export function modelsFor(provider: Provider, codexModels: CodexCliModel[], currentModel?: string): { id: string; label: string }[] {
  // The local server's models are whatever it served when last checked
  // (Settings → Models → Local), with the default and current models kept.
  if (provider.id === "local") {
    const config = loadConfig();
    return localModelOptions(providerBaseURL(config, "local"), [config.providerId === "local" ? config.model : undefined, currentModel], provider.defaultModel);
  }
  const models = provider.cli === "codex"
    ? codexModelOptions(codexModels, currentModel)
    : MODELS.filter((model) => model.provider.id === provider.id);
  // Providers without registered models (custom endpoints) still offer their default.
  return models.length > 0 ? models : [{ id: provider.defaultModel, label: provider.defaultModel }];
}

export function modelOptionList(availability: CliAvailability, codexModels: CodexCliModel[], current?: { providerId: string; model: string }): ModelOption[] {
  return PROVIDERS.filter((provider) => providerUsable(provider, availability)).flatMap((provider) =>
    modelsFor(provider, codexModels, current?.providerId === provider.id ? current.model : undefined).map((model) => ({
      providerId: provider.id,
      providerLabel: provider.label,
      model: model.id,
      label: model.label,
      billing: provider.kind === "cli" ? "subscription" as const : provider.keyless ? "endpoint" as const : "api" as const,
    })));
}

/** CLI installation state, refreshed on focus and when Settings reports a
 *  change. Local checks only; nothing is sent to a provider. */
export function useCliAvailability(): { availability: CliAvailability; checked: boolean; codexModels: CodexCliModel[]; refreshCodex: () => void } {
  const [availability, setAvailability] = useState<CliAvailability>(EMPTY_CLI_AVAILABILITY);
  const [checked, setChecked] = useState(false);
  const [codexModels, setCodexModels] = useState<CodexCliModel[]>([]);
  // Re-render when a check of the local server changes the models on offer.
  useLocalCatalog();
  useEffect(() => {
    let active = true;
    let revision = 0;
    const refresh = (force = false) => {
      const current = ++revision;
      void Promise.all(CLI_PROVIDER_IDS.map((cli) => cliAvailable(cli, force))).then((results) => {
        if (!active || current !== revision) return;
        setAvailability(Object.fromEntries(CLI_PROVIDER_IDS.map((cli, index) => [cli, results[index]])) as CliAvailability);
        setChecked(true);
      });
    };
    refresh();
    void codexCliModels().then((models) => { if (active) setCodexModels(models); });
    const onChanged = () => refresh();
    const onFocus = () => refresh(true);
    window.addEventListener("husk-cli-availability-changed", onChanged);
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.removeEventListener("husk-cli-availability-changed", onChanged);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  return { availability, checked, codexModels, refreshCodex: () => { void codexCliModels(true).then(setCodexModels); } };
}
