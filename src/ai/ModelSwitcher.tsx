import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { HugeiconsIcon } from "@hugeicons/react";
import { AiChipIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { CLI_SUBSCRIPTION_MODE, PROVIDERS, getProvider, type Provider } from "./providers";
import { MODELS } from "./models";
import { updateConfig, useConfig, getKey, subscribeKeys } from "./store";
import { codexCliModels, type CodexCliModel } from "./codexCli";
import { codexModelOptions } from "./codexModels";
import {
  CLI_PROVIDER_IDS,
  EMPTY_CLI_AVAILABILITY,
  cliAvailable,
  cliDisplayName,
  cliLoginHelp as cliLoginHelpText,
  type CliAvailability,
} from "./cliProvider";

/**
 * Switch provider and model from the chat itself.
 *
 * Attached to the footer's existing provider and model line rather
 * than added as new chrome: that line already says what you are talking to, so
 * making it the control puts the switch exactly where you look to check. The
 * composer is dense enough that another button would cost more than it gives.
 *
 * Only providers you can actually use are listed — a configured key, or keyless
 * (local endpoints, and installed subscription CLIs). Offering a
 * provider that cannot answer is the mistake the MCP marketplace made.
 */
function cliReady(provider: Provider, availability: CliAvailability): boolean {
  return provider.cli ? availability[provider.cli] : false;
}

function cliLabel(provider: Provider): string {
  return provider.cli ? cliDisplayName(provider.cli) : "CLI";
}

function cliLoginHelp(provider: Provider): string {
  return provider.cli ? cliLoginHelpText(provider.cli) : "This CLI provider is unavailable.";
}

export function ModelSwitcher({ busy }: { busy?: boolean }) {
  const cfg = useConfig();
  const [, refreshKeys] = useState(0);
  useEffect(() => subscribeKeys(() => refreshKeys((version) => version + 1)), []);
  const [open, setOpen] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [cliAvailability, setCliAvailability] = useState<CliAvailability>(EMPTY_CLI_AVAILABILITY);
  const [cliAvailabilityChecked, setCliAvailabilityChecked] = useState(false);
  const [codexModels, setCodexModels] = useState<CodexCliModel[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLButtonElement>(null);
  const planRef = useRef<HTMLButtonElement>(null);
  /* Room above the button, so the menu cannot be taller than the panel.
     .composer-dock-side sets overflow:hidden, and this menu opens upward from a
     footer inside it — so on a short dock the top would be silently clipped and
     providers would vanish off the top edge rather than scroll. */
  const [maxHeight, setMaxHeight] = useState(320);

  useEffect(() => {
    let active = true;
    let revision = 0;
    const refreshCliAvailability = (refresh = false) => {
      const current = ++revision;
      void Promise.all(CLI_PROVIDER_IDS.map((cli) => cliAvailable(cli, refresh))).then((results) => {
        if (!active || current !== revision) return;
        setCliAvailability(Object.fromEntries(CLI_PROVIDER_IDS.map((cli, index) => [cli, results[index]])) as CliAvailability);
        setCliAvailabilityChecked(true);
      });
    };
    refreshCliAvailability();
    void codexCliModels().then(setCodexModels);
    const onAvailabilityChanged = () => refreshCliAvailability();
    const onWindowFocus = () => refreshCliAvailability(true);
    window.addEventListener("husk-cli-availability-changed", onAvailabilityChanged);
    window.addEventListener("focus", onWindowFocus);
    return () => {
      active = false;
      window.removeEventListener("husk-cli-availability-changed", onAvailabilityChanged);
      window.removeEventListener("focus", onWindowFocus);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open && !limitsOpen) return;
    const root = rootRef.current;
    if (!root) return;
    const panel = root.closest<HTMLElement>(".composer-panel");
    const resize = () => {
      // Full chats and docks can start well below the window's top edge.
      // A minimum height would push a short pane's first options into its
      // overflow clipping, so allow the menu to shrink and scroll instead.
      const top = Math.max(window.visualViewport?.offsetTop ?? 0, panel?.getBoundingClientRect().top ?? 0);
      setMaxHeight(Math.max(0, Math.min(320, Math.floor(root.getBoundingClientRect().top - top - 16))));
    };
    resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(root);
    if (panel) observer?.observe(panel);
    window.addEventListener("resize", resize);
    window.visualViewport?.addEventListener("resize", resize);
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setLimitsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      // Stops here: Escape would otherwise close the whole composer behind it.
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setLimitsOpen(false);
        (limitsOpen ? planRef : selectRef).current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      window.visualViewport?.removeEventListener("resize", resize);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, limitsOpen]);

  const provider = getProvider(cfg.providerId);
  // A saved key or an installed CLI is not proof of a working connection.
  // Keep this local-only: authentication and endpoint access are verified by
  // the actual request, never by sending a probe from the footer.
  const status = busy
    ? { label: "streaming", detail: "A response is in progress." }
    : provider.kind === "cli"
      ? !cliAvailabilityChecked
        ? { label: "selected", detail: "Checking CLI installation; sign-in is not verified." }
        : cliReady(provider, cliAvailability)
          ? { label: "available", detail: "CLI installed; sign-in and model access are not verified." }
          : { label: "needs setup", detail: cliLoginHelp(provider) }
      : provider.keyless
        ? { label: "selected", detail: "Endpoint availability is not verified." }
        : getKey(provider.id)
          ? { label: "selected", detail: "API key configured; connection and model access are not verified." }
          : { label: "needs setup", detail: "Add an API key in Settings → AI." };
  const selectionLabel = `${provider.label} · ${cfg.model || provider.defaultModel} · ${status.label} — ${status.detail} Change provider or model.`;
  const usable = PROVIDERS.filter((p) => {
    if (p.kind === "cli") return cliReady(p, cliAvailability);
    return p.keyless || !!getKey(p.id);
  });

  const pick = (providerId: string, model: string) => {
    updateConfig({ providerId, model });
    setOpen(false);
    selectRef.current?.focus();
  };

  return (
    <div ref={rootRef} className="model-switcher relative inline-flex min-w-0 items-center gap-0.5">
      <button
        ref={selectRef}
        type="button"
        onClick={() => {
          if (!open) void codexCliModels(true).then(setCodexModels);
          setOpen((v) => !v);
          setLimitsOpen(false);
        }}
        title={selectionLabel}
        aria-label={selectionLabel}
        aria-expanded={open}
        data-provider-status={status.label}
        className="model-switcher-select inline-flex min-w-0 items-center gap-1 rounded px-1 -mx-1 transition-colors hover:text-foreground"
      >
        <span className="wb-status-dot shrink-0" aria-hidden="true">●</span>
        <span className="model-switcher-full-label truncate">
          {provider.kind === "cli" ? cliLabel(provider).toLowerCase() : provider.label.toLowerCase()}
          {" · "}
          {(cfg.model || provider.defaultModel).toLowerCase()}
          {" · "}
          {status.label}
        </span>
        <span className="model-switcher-compact-label" aria-hidden="true">
          {provider.kind === "cli" ? cliLabel(provider).toLowerCase() : provider.label.toLowerCase()}
        </span>
      </button>

      {/* A distinct button avoids nesting an interactive control inside the
          provider picker. It keeps the reminder compact but makes the actual
          trade-off available where people notice it: while composing. */}
      {provider.kind === "cli" && (
        <button
          ref={planRef}
          type="button"
          onClick={() => {
            setLimitsOpen((v) => !v);
            setOpen(false);
          }}
          aria-expanded={limitsOpen}
          aria-label={`How ${cliLabel(provider)} subscription access works in Glyph`}
          title={`See how ${cliLabel(provider)} subscription access works in Glyph`}
          className="model-switcher-plan-info"
        >
          <HugeiconsIcon icon={AiChipIcon} size={16} strokeWidth={1.7} aria-hidden="true" />
        </button>
      )}

      {open && (
        /* Upward: the footer sits at the bottom of the panel, so a downward menu
           would open off-screen. */
        <div
          className="model-switcher-menu absolute bottom-full left-0 z-50 mb-1.5 min-w-[240px] overflow-y-auto rounded-lg border border-border/60 bg-background/95 py-1 shadow-lg backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ maxHeight }}
        >
          {usable.length === 0 ? (
            <p className="px-2.5 py-2 text-[10.5px] text-muted-foreground">
              No provider configured — add a key in Settings → Models.
            </p>
          ) : (
            usable.map((p) => {
              const models = p.cli === "codex"
                ? codexModelOptions(codexModels, cfg.providerId === p.id ? cfg.model : undefined)
                : MODELS.filter((model) => model.provider.id === p.id);
              return (
                <div key={p.id} className="py-0.5">
                  <div className="px-2.5 py-1 text-[9px] font-semibold tracking-[0.12em] text-muted-foreground/50 uppercase">
                    {p.kind === "cli" ? `${cliLabel(p)} · your subscription` : p.label}
                  </div>
                  {p.kind === "cli" && (
                    <p className="px-2.5 pb-1 text-[9.5px] leading-snug text-amber-500/80">
                      Same Glyph action policy — the signed-in CLI proposes,
                      then Glyph validates and runs enabled actions.
                    </p>
                  )}
                  {/* A provider with no registered models still needs to be
                      selectable — custom gateways carry user-typed model ids. */}
                  {(models.length > 0 ? models : [{ id: p.defaultModel, label: p.defaultModel }]).map((m) => {
                    const active = cfg.providerId === p.id && (cfg.model || p.defaultModel) === m.id;
                    return (
                      <button
                        key={`${p.id}:${m.id}`}
                        type="button"
                        onClick={() => pick(p.id, m.id)}
                        className={cn(
                          "model-switcher-option",
                          active && "is-active",
                        )}
                        aria-current={active ? "true" : undefined}
                      >
                        <span className="min-w-0 flex-1 truncate">{m.label}</span>
                        {active ? <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={1.9} className="shrink-0" aria-hidden="true" /> : null}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
          {PROVIDERS.filter((p) => p.kind === "cli" && !cliReady(p, cliAvailability)).map((p) => (
            /* Said plainly rather than showing a disabled row: the reason it is
               missing is actionable, and a greyed entry does not explain itself. */
            <p key={p.id} className="border-t border-border/40 px-2.5 py-1.5 text-[9.5px] leading-snug text-muted-foreground/70">
              {cliLoginHelp(p)}
            </p>
          ))}
        </div>
      )}

      {limitsOpen && provider.kind === "cli" && (
        <div
          role="status"
          className="model-switcher-limits absolute bottom-full left-0 z-50 mb-1.5 w-72 overflow-y-auto rounded-lg border border-border/60 bg-background/95 p-3 shadow-lg backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ maxHeight }}
        >
          <p className="m-0 text-[11px] font-semibold text-foreground">{CLI_SUBSCRIPTION_MODE.title}</p>
          <p className="mt-1 text-[10px] leading-snug text-muted-foreground">{CLI_SUBSCRIPTION_MODE.summary}</p>
          <p className="mt-2 text-[10px] leading-snug text-muted-foreground"><span className="text-foreground">You can: </span>{CLI_SUBSCRIPTION_MODE.works}</p>
          <p className="mt-1 text-[10px] leading-snug text-muted-foreground"><span className="text-foreground">Kept safe: </span>{CLI_SUBSCRIPTION_MODE.safety}</p>
          <p className="mt-2 text-[10px] leading-snug text-amber-500/90">{CLI_SUBSCRIPTION_MODE.apiNote}</p>
        </div>
      )}
    </div>
  );
}
