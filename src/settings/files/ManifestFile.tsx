import { BRAND } from "../../brand/brand";
import { GlyphLockup } from "../../brand/GlyphLogo";
import { useEffect, useState } from "react";
import { getTauriVersion, getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { checkForUpdates } from "../../updater";
import { ConfigEditor } from "../config/controls";
import { useNativeConfigStatus } from "../nativeConfig";
import { DiagnosticsButton } from "../DiagnosticsButton";
import { openSettingsArea } from "../settingsNavigation";
import { SettingsFacts } from "../config/layout";
import { isGlyphDevProfile } from "../../devProfile";

/* The repository is renamed from husk before 1.0 is published
   (GLYPH_REPOSITORY_MIGRATION.md); GitHub redirects the old links. */
const REPO_URL = "https://github.com/0xakikp/glyph";
const GUIDE_URL = `${REPO_URL}#readme`;
const RELEASES_URL = `${REPO_URL}/releases`;
const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;
const FEEDBACK_URL = `${REPO_URL}/issues/new`;
const BUY_ME_A_COFFEE_URL = "https://buymeacoffee.com/akikp";

function platformLabel(): string {
  const ua = navigator.userAgent;
  if (ua.includes("Mac")) return "macOS";
  if (ua.includes("Win")) return "Windows";
  if (ua.includes("Linux")) return "Linux";
  return "desktop";
}

/** What the current build ships; nothing here is a roadmap item. */
const PRINCIPLES: { title: string; body: string }[] = [
  { title: "The terminal comes first", body: "Real shells, panes, scrollback and a block cursor, with commands you can find, replay and save as workflows." },
  { title: "AI that shows its work", body: "Ask Glyph reviews what it sends, asks before changing files or running commands, and keeps each conversation's model." },
  { title: "Connected tools", body: "Git, SSH and SFTP, Kubernetes, Docker, Tailscale and logs sit beside the terminal that uses them." },
  { title: "Local first", body: "Settings, notes and conversations stay on this device. Secrets live in the system keychain." },
  { title: "No account", body: `${BRAND.name} has no sign-up, no cloud login and no service it depends on.` },
  { title: "Your providers, your agents", body: "Use API keys, local models or the coding agents you already signed in to. Nothing is chosen for you." },
];

export function ManifestFile() {
  const [version, setVersion] = useState("");
  const [runtime, setRuntime] = useState("");
  const config = useNativeConfigStatus();
  const mac = typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");
  const mod = mac ? "⌘" : "Ctrl";
  const shift = mac ? "⇧" : "Shift+";

  useEffect(() => {
    void getVersion()
      .then(setVersion)
      .catch(() => setVersion(__APP_VERSION__));
    // The desktop runtime this build ships with; left out if it cannot be read.
    void Promise.resolve().then(() => getTauriVersion()).then(setRuntime).catch(() => {});
  }, []);

  const configPath = config.path ?? "~/.husk/config.toml";
  const configState = config.error
    ? "Local settings need attention"
    : config.ready
      ? "Local settings ready"
      : "Preparing local settings";

  const shortcuts: [string, string][] = [
    [`${mod}K`, "Command palette — every command shows its shortcut there"],
    [`${mod}${shift}L`, `Open or hide ${BRAND.ask}`],
    [`${mod}${shift}V`, "Clipboard history"],
    [`${mod}T`, "New terminal tab"],
  ];

  return (
    <ConfigEditor>
      <article className="about-page" aria-label={`About ${BRAND.name}`}>
        <header className="about-hero">
          <div className="about-hero-copy">
            <GlyphLockup height={44} className="about-lockup" />
            <h2 className="about-headline">Your terminal. Reimagined.</h2>
            <p className="about-lede">A terminal-native workspace for building software, understanding systems and working with intelligence.</p>
            <div className="about-actions">
              <button type="button" className="about-primary-action" onClick={() => void checkForUpdates(true)}>Check for updates</button>
              <button type="button" className="about-text-action" onClick={() => void openUrl(RELEASES_URL)}>What's new ↗</button>
            </div>
          </div>
          {/* What this build is and how it updates: read from the app, never assumed. */}
          <div className="about-facts">
            <SettingsFacts
              label="Build information"
              facts={[
                { label: "Version", value: version || "…" },
                { label: "Platform", value: platformLabel() },
                ...(runtime ? [{ label: "Runtime", value: `Tauri ${runtime}` }] : []),
                { label: "License", value: "MIT" },
                {
                  label: "Updates",
                  value: isGlyphDevProfile() ? "Off in the development profile" : "Checked when Glyph starts",
                  detail: isGlyphDevProfile() ? "This profile never replaces itself with a release." : "Each download is signature-checked, and installs only after you confirm.",
                },
                { label: "Settings", value: configState, tone: config.error ? "attention" : config.ready ? "ok" : undefined },
              ]}
            />
          </div>
        </header>

        <section className="about-section" aria-labelledby="about-principles">
          <h3 id="about-principles">What {BRAND.name} is built on</h3>
          <ul className="about-principles">
            {PRINCIPLES.map((principle) => (
              <li key={principle.title}>
                <strong>{principle.title}</strong>
                <span>{principle.body}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="about-section" aria-labelledby="about-shortcuts">
          <h3 id="about-shortcuts">Keyboard</h3>
          <dl className="about-shortcuts">
            {shortcuts.map(([keys, what]) => (
              <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{what}</dd></div>
            ))}
          </dl>
        </section>

        <details className="about-trust-disclosure">
          <summary>
            <span>
              <b>Privacy and security</b>
              <small>Where your settings, secrets and requests go.</small>
            </span>
          </summary>
          <div className="about-trust-details">
            <dl className="about-trust-map">
              <div className={`about-trust-row${config.error ? " is-attention" : ""}`}>
                <dt>Configuration</dt>
                <dd><code>{configPath}</code><small><i className="about-status-dot" />{configState}. Non-secret preferences and presets live here.</small>{config.error ? <em>{config.error}</em> : null}</dd>
              </div>
              <div className="about-trust-row">
                <dt>Credentials</dt>
                <dd><b>Operating system keychain</b><small>API and integration secrets stay out of the config file. Saved clipboard history is encrypted with a key kept there.</small></dd>
              </div>
              <div className="about-trust-row">
                <dt>AI requests</dt>
                <dd><b>The provider you choose, when you send</b><small>Only the output, files, attachments or memory you include are sent, and you can review them first.</small></dd>
              </div>
              <div className="about-trust-row">
                <dt>Your files</dt>
                <dd><code>~/.husk/agents/ · ~/.husk/notes/</code><small>Custom agents and notes stay editable local Markdown.</small></dd>
              </div>
            </dl>
            <button type="button" className="about-text-action" onClick={() => openSettingsArea("crash")}>Privacy settings</button>
          </div>
        </details>

        <details className="about-guide-disclosure">
          <summary>
            <span>
              <b>Learn {BRAND.name}</b>
              <small>Terminals, AI, workspace safety and connected tools.</small>
            </span>
          </summary>
          <div className="about-guide-details">
            <ol className="about-guide-list">
              <li>
                <b>Start with a workspace</b>
                <span>Open a folder, then work from its terminal. A chat opened from that terminal starts with the same folder; a general chat lets you choose one from its header.</span>
              </li>
              <li>
                <b>Use AI with a clear boundary</b>
                <span>API models and signed-in subscriptions use the same {BRAND.name} workspace rules, review flow and visible actions. The difference is only how the provider connects.</span>
              </li>
              <li>
                <b>Run supervised terminal steps</b>
                <span>Start a local Task, then let {BRAND.name} investigate through narrow terminal commands. On SSH, use Diagnose instead. Each command runs visibly, {BRAND.name} waits for the result, and anything that could change your system requires approval.</span>
              </li>
              <li>
                <b>Connect tools deliberately</b>
                <span>Manage agents, providers and services in Connections, use the built-in operational views, and keep non-read-only remote actions behind an approval step.</span>
              </li>
            </ol>
            <button type="button" className="about-text-action" onClick={() => void openUrl(GUIDE_URL)}>Read the full guide ↗</button>
          </div>
        </details>

        <section className="about-section" aria-labelledby="about-troubleshooting">
          <h3 id="about-troubleshooting">Troubleshooting</h3>
          <DiagnosticsButton />
        </section>

        <footer className="about-footer">
          <p>{BRAND.name} is open source under the MIT License. Made by Aki Kp.</p>
          <nav aria-label={`${BRAND.name} links`}>
            <button type="button" onClick={() => void openUrl(GUIDE_URL)}>Documentation ↗</button>
            <button type="button" onClick={() => void openUrl(LICENSE_URL)}>License ↗</button>
            <button type="button" onClick={() => void openUrl(REPO_URL)}>Source ↗</button>
            <button type="button" onClick={() => void openUrl(FEEDBACK_URL)}>Report an issue ↗</button>
            <button type="button" onClick={() => void openUrl(BUY_ME_A_COFFEE_URL)}>Support {BRAND.name} ↗</button>
          </nav>
        </footer>
      </article>
    </ConfigEditor>
  );
}
