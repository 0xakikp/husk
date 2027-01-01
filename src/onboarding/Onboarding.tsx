import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { BRAND } from "../brand/brand";
import { GLYPH_SYMBOL_PATHS, GlyphLockup } from "../brand/GlyphLogo";
import { IS_MAC, USE_CUSTOM_WINDOW_CONTROLS } from "../lib/platform";
import { WindowControls } from "../shell/AppHeader";
import {
  getPrefs, setPrefs, usePrefs,
  type AiResponseStyle, type DarkTheme, type InterfaceFont, type Prefs, type StartupView,
  type TerminalCursorStyle, type TerminalSuggestions, type TerminalWelcomeScope,
} from "../settings/preferences";
import type { SettingsAreaId } from "../settings/settingsSearch";
import { ACCENT_PRESETS } from "../settings/studio/AppearanceStudio";
import { StudioTerminal } from "../settings/studio/StudioTerminal";
import { FONT_FAMILIES, isFamilyInstalled, type FontFamilyId } from "../styles/fonts";
import { motionEnabled } from "../styles/motion";
import { getKey } from "../ai/store";
import { cliInfo, type CliInfo } from "../connections/connectionModel";
import { TERMINAL_DEMOS, TerminalDemo, type TerminalDemoId } from "./OnboardingDemos";
import {
  CHECKED_AGENTS, LAST_STAGE, WALKTHROUGH_STAGES, providerRows, stageIndex,
  type CheckedAgent, type WalkthroughDestination,
} from "./walkthrough";
import "./Onboarding.css";

export type OnboardingProps = {
  workspacePath?: string;
  /** The native folder picker; resolves true when a folder was chosen. */
  onOpenFolder: () => Promise<boolean>;
  /** Finished: the walkthrough counts as completed. */
  onFinish: (destination: WalkthroughDestination) => void;
  /** Skipped (Skip or Escape): also completed, so it never returns by itself. */
  onSkip: () => void;
  /** Leave for Settings without finishing; it resumes at this stage next launch. */
  onOpenSettings: (area: SettingsAreaId) => void;
};

type Option<T> = { value: T; label: string };

function Choice<T extends string | number>({ label, value, options, onChange, hint }: {
  label: string; value: T; options: readonly Option<T>[]; onChange: (value: T) => void; hint?: string;
}) {
  const name = useId();
  return (
    <fieldset className="ob-choice">
      <legend>{label}</legend>
      <div className="ob-choice__options">
        {options.map((option) => (
          <label key={String(option.value)} className="ob-choice__option" data-checked={option.value === value || undefined}>
            <input type="radio" name={name} checked={option.value === value} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      {hint ? <p className="ob-note">{hint}</p> : null}
    </fieldset>
  );
}

function Select<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly Option<T>[]; onChange: (value: T) => void;
}) {
  return (
    <label className="ob-field">
      <span>{label}</span>
      <select value={String(value)} onChange={(event) => {
        const picked = options.find((option) => String(option.value) === event.target.value);
        if (picked) onChange(picked.value);
      }}>
        {options.map((option) => <option key={String(option.value)} value={String(option.value)}>{option.label}</option>)}
      </select>
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section className="ob-group"><h3>{title}</h3>{children}</section>;
}

function Feature({ title, text, tag }: { title: string; text: string; tag?: string }) {
  return (
    <li className="ob-feature">
      <h3>{title}{tag ? <span className="ob-tag">{tag}</span> : null}</h3>
      <p>{text}</p>
    </li>
  );
}

const THEMES: Option<DarkTheme | "light">[] = [
  { value: "carbon", label: "Carbon" }, { value: "graphite", label: "Graphite" },
  { value: "pitch-black", label: "Pitch Black" }, { value: "light", label: "Light" },
];
const INTERFACE_FONTS: Option<InterfaceFont>[] = [
  { value: "theme", label: "Theme" }, { value: "geist", label: "Geist" }, { value: "inter", label: "Inter" }, { value: "system", label: "System" },
];
const SIZES: Option<number>[] = [11, 12, 13, 14, 16, 18].map((value) => ({ value, label: `${value} px` }));
const LINE_HEIGHTS: Option<number>[] = [
  { value: 1, label: "Compact · 1.0" }, { value: 1.25, label: "Comfortable · 1.25" }, { value: 1.5, label: "Relaxed · 1.5" },
  { value: 1.6, label: "Precision · 1.6" }, { value: 2, label: "Double · 2.0" },
];
const CURSORS: Option<TerminalCursorStyle>[] = [{ value: "block", label: "Block" }, { value: "bar", label: "Bar" }, { value: "underline", label: "Underline" }];
const PADDINGS: Option<string>[] = [{ value: "auto", label: "Auto" }, { value: "8", label: "8 px" }, { value: "16", label: "16 px" }, { value: "24", label: "24 px" }];
const WELCOME: Option<TerminalWelcomeScope>[] = [{ value: "first", label: "First pane" }, { value: "every", label: "Every pane" }, { value: "off", label: "Off" }];
const SUGGESTIONS: Option<TerminalSuggestions>[] = [{ value: "glyph", label: "Glyph" }, { value: "off", label: "Off" }];
const REPLIES: Option<AiResponseStyle>[] = [{ value: "concise", label: "Concise" }, { value: "balanced", label: "Balanced" }, { value: "detailed", label: "Detailed" }];
const STARTUP: Option<StartupView>[] = [{ value: "home", label: "Home" }, { value: "workspace", label: "Previous workspace" }, { value: "terminal", label: "Fresh terminal" }];
const DESTINATIONS: Option<WalkthroughDestination>[] = [{ value: "home", label: "Home" }, { value: "workspace", label: "A folder…" }, { value: "terminal", label: "The terminal" }];

/** The Studio stage's inset: a single pane's automatic inset or the custom value. */
const stagePadding = (p: Prefs) => (p.terminalPaddingMode === "custom" ? `14px ${p.terminalPadding}px 10px` : "14px 24px 10px");

function MakeItYours({ prefs }: { prefs: Prefs }) {
  const name = typeof prefs.userName === "string" ? prefs.userName : "";
  const fonts = (Object.keys(FONT_FAMILIES) as FontFamilyId[]).map((id) => ({
    value: id, label: isFamilyInstalled(id) ? FONT_FAMILIES[id].name : `${FONT_FAMILIES[id].name} (not installed)`,
  }));
  return (
    <div className="ob-columns ob-columns--yours">
      <div className="ob-controls">
        <Group title="You">
          <label className="ob-field ob-field--wide">
            <span>What should {BRAND.name} call you? <small>Optional</small></span>
            <input value={name} onChange={(event) => setPrefs({ userName: event.target.value })} placeholder="Your display name" maxLength={48} autoComplete="given-name" />
          </label>
          <p className="ob-note">Saved on this Mac for greetings. When you use Ask Glyph, it goes with your requests to the model you chose, to personalize replies.</p>
        </Group>
        <Group title="Appearance">
          <Choice label="Theme" value={prefs.theme === "light" ? "light" : prefs.darkTheme} options={THEMES}
            onChange={(theme) => setPrefs(theme === "light" ? { theme } : { theme: "dark", darkTheme: theme })} />
          <fieldset className="ob-choice">
            <legend>Accent</legend>
            <div className="ob-swatches">
              {ACCENT_PRESETS.map((color, index) => (
                <label key={color} className="ob-swatch" style={{ color }} title={color} data-checked={prefs.accentColor.toLowerCase() === color || undefined}>
                  <input type="radio" name="ob-accent" aria-label={`Accent ${index + 1} of ${ACCENT_PRESETS.length}`}
                    checked={prefs.accentColor.toLowerCase() === color} onChange={() => setPrefs({ accentColor: color })} />
                </label>
              ))}
            </div>
          </fieldset>
          <Choice label="Interface font" value={prefs.interfaceFont} options={INTERFACE_FONTS} onChange={(interfaceFont) => setPrefs({ interfaceFont })} />
        </Group>
        <Group title="Terminal">
          <div className="ob-fields">
            <Select label="Font" value={prefs.fontFamily} options={fonts} onChange={(fontFamily) => setPrefs({ fontFamily })} />
            <Select label="Size" value={prefs.terminalFontSize} options={SIZES.some((size) => size.value === prefs.terminalFontSize) ? SIZES : [...SIZES, { value: prefs.terminalFontSize, label: `${prefs.terminalFontSize} px` }]}
              onChange={(terminalFontSize) => setPrefs({ terminalFontSize })} />
            <Select label="Line spacing" value={prefs.terminalLineHeight} options={LINE_HEIGHTS.some((line) => line.value === prefs.terminalLineHeight) ? LINE_HEIGHTS : [...LINE_HEIGHTS, { value: prefs.terminalLineHeight, label: String(prefs.terminalLineHeight) }]}
              onChange={(terminalLineHeight) => setPrefs({ terminalLineHeight })} />
            <Select label="Padding" value={prefs.terminalPaddingMode === "auto" ? "auto" : String(prefs.terminalPadding)}
              options={prefs.terminalPaddingMode === "auto" || PADDINGS.some((pad) => pad.value === String(prefs.terminalPadding)) ? PADDINGS : [...PADDINGS, { value: String(prefs.terminalPadding), label: `${prefs.terminalPadding} px` }]}
              onChange={(pad) => setPrefs(pad === "auto" ? { terminalPaddingMode: "auto" } : { terminalPaddingMode: "custom", terminalPadding: Number(pad) })} />
          </div>
          <Choice label="Cursor" value={prefs.terminalCursorStyle} options={CURSORS} onChange={(terminalCursorStyle) => setPrefs({ terminalCursorStyle })} />
          <label className="ob-check">
            <input type="checkbox" checked={prefs.cursorBlink} onChange={(event) => setPrefs({ cursorBlink: event.target.checked })} />
            <span>Blink the cursor</span>
          </label>
        </Group>
        <Group title="Shell">
          <Choice label="Welcome greeting" value={prefs.terminalWelcomeScope} options={WELCOME} onChange={(terminalWelcomeScope) => setPrefs({ terminalWelcomeScope })} />
          <Choice label="Command suggestions" value={prefs.terminalSuggestions} options={SUGGESTIONS} onChange={(terminalSuggestions) => setPrefs({ terminalSuggestions })} />
          <p className="ob-note">Your shell, prompt and dotfiles stay as they are. Oh My Zsh, Powerlevel10k and Starship keep working: {BRAND.name} loads your own configuration first and adds its integration only inside its sessions, without editing your files.</p>
        </Group>
        {prefs.aiEnabled ? (
          <Group title="Ask Glyph">
            <Choice label="Reply style" value={prefs.aiResponseStyle} options={REPLIES} onChange={(aiResponseStyle) => setPrefs({ aiResponseStyle })}
              hint="The default level of detail; a direct request from you always wins. Nothing reaches a model until you send a message." />
          </Group>
        ) : null}
      </div>
      <figure className="ob-preview">
        <StudioTerminal prefs={prefs} padding={stagePadding(prefs)} />
        <figcaption>A preview with sample text. Changes apply as you choose them; Settings → Appearance has the rest.</figcaption>
      </figure>
    </div>
  );
}

function TerminalStage({ still }: { still: boolean }) {
  const [demo, setDemo] = useState<TerminalDemoId>("suggest");
  const current = TERMINAL_DEMOS.find((entry) => entry.id === demo)!;
  return (
    <div className="ob-columns">
      <ul className="ob-demos" aria-label="Terminal features">
        {TERMINAL_DEMOS.map((entry) => (
          <li key={entry.id}>
            <button type="button" className="ob-demos__item" aria-pressed={entry.id === demo} onClick={() => setDemo(entry.id)}>
              <span>{entry.title}</span><kbd>{entry.keys}</kbd>
            </button>
          </li>
        ))}
      </ul>
      <div className="ob-demo-stage">
        <TerminalDemo key={demo} id={demo} still={still} />
        <p className="ob-demo-caption"><strong>{current.title}.</strong> {current.text}</p>
        <p className="ob-note">A demonstration with sample text. Nothing runs.</p>
      </div>
    </div>
  );
}

function AskStage({ prefs, checked, checking, onCheck, onOpenSettings }: {
  prefs: Prefs; checked: Partial<Record<CheckedAgent, CliInfo>>; checking: boolean; onCheck: () => void; onOpenSettings: (area: SettingsAreaId) => void;
}) {
  const rows = providerRows(checked, (id) => !!getKey(id));
  return (
    <div className="ob-columns ob-columns--ask">
      <ul className="ob-features">
        <Feature title="Conversation" text="Ask about your work in the full Ask Glyph view or beside a terminal." />
        <Feature title="Code analysis" text="Explain, review and change code in the open folder; edits arrive as changes you apply or discard." />
        <Feature title="Task Mode" text="Longer supervised work in steps you can pause. A running task comes back paused after a restart." />
        <Feature title="Contextual intelligence" text="A failed command, its output or the current file can come along, listed in the composer before you send." />
        <Feature title="Approvals" text="Commands and changes wait for you. Production stays protected; see Operations." />
      </ul>
      <div className="ob-providers">
        <div className="ob-providers__head">
          <h3>Works with</h3>
          <label className="ob-check">
            <input type="checkbox" checked={prefs.aiEnabled} onChange={(event) => setPrefs({ aiEnabled: event.target.checked })} />
            <span>Use Ask Glyph</span>
          </label>
        </div>
        <table className="ob-table">
          <thead><tr><th scope="col">Provider</th><th scope="col">Sign-in</th><th scope="col">Cost</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row"><strong>{row.name}</strong><span>{row.capability}</span></th>
                <td data-provider-auth={row.id}>{row.auth}</td>
                <td>{row.cost}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ob-actions">
          <button type="button" className="ob-button" disabled={checking} onClick={onCheck}>{checking ? "Checking…" : "Check this Mac"}</button>
          <button type="button" className="ob-button" onClick={() => onOpenSettings("connections")}>Open Connections</button>
          <button type="button" className="ob-link" onClick={() => onOpenSettings("models")}>Local runtimes and keys</button>
        </div>
        <p className="ob-note">Optional. {BRAND.name} works fully without AI. Check this Mac only looks for Claude Code and Codex and whether a sign-in file exists; nothing signs in, installs or connects, and no model is asked anything.</p>
      </div>
    </div>
  );
}

function DeveloperStage() {
  return (
    <ul className="ob-features ob-features--grid">
      <Feature title="Git" text="Stage, commit, branch and read history in Source control, with the author Git will use shown before you commit." />
      <Feature title="GitHub accounts" tag="Optional · GitHub CLI" text="Assign an account per repository. The account that acts is shown before anything is published, and it never switches silently." />
      <Feature title="Repository awareness" text="The branch and changes of the folder you are in, in the status bar and on Home." />
      <Feature title="Pull requests" tag="Optional · GitHub account" text="Browse, check out and read pull requests. Nothing is approved, commented on or merged without you." />
      <Feature title="Code review" tag="Optional · Ask Glyph" text="Ask for a review of a diff or pull request. Its comments stay drafts until you send them yourself." />
      <Feature title="Reviewed changes" text="AI edits arrive as a changeset you read file by file, then apply or discard." />
    </ul>
  );
}

function OperationsStage() {
  return (
    <div className="ob-ops">
      <ul className="ob-features ob-features--grid">
        <Feature title="SSH connections" text="Saved hosts in Remotes, with SFTP and port forwarding. Connecting is always your step." />
        <Feature title="Saved workflows" text="Repeatable command sequences you review before each run. Glyph can offer one when you repeat yourself." />
        <Feature title="Beautiful Logs" text="Open long output as readable logs, with levels you can filter." />
        <Feature title="Context Bar" text="Under each terminal: the branch, Kubernetes context, cloud project and other environments it works with, so production is never a surprise." />
        <Feature title="Kubernetes" tag="Optional · kubectl" text="Browse contexts, resources and logs with your own kubeconfig." />
        <Feature title="Cloud" tag="Optional" text="Cloud profiles and Terraform workspaces you use can be given a protection level." />
      </ul>
      <aside className="ob-guard" aria-label="Production Guard">
        <h3>Production Guard</h3>
        <p><strong>Ask Glyph has no unrestricted permission to act on production infrastructure.</strong> Where you mark an environment as protected, and wherever {BRAND.name} cannot tell, it analyses and suggests: each command it would run waits for your review, and it never applies a change to a protected target by itself. It recognises commands from their text, a safeguard rather than a guarantee, and AI command-line tools keep their own permission settings.</p>
        <p className="ob-note">Commands you type yourself are never blocked. Protection levels live in Settings → Permissions.</p>
      </aside>
    </div>
  );
}

function ReadyStage({ prefs, destination, onDestination, folderError }: {
  prefs: Prefs; destination: WalkthroughDestination; onDestination: (value: WalkthroughDestination) => void; folderError: boolean;
}) {
  return (
    <div className="ob-ready">
      <Choice label="Then open" value={destination} options={DESTINATIONS} onChange={onDestination}
        hint={destination === "workspace" ? "Finish opens the folder picker. Nothing else changes until you choose a folder." : undefined} />
      <Choice label={`Each time ${BRAND.name} opens`} value={prefs.startupView} options={STARTUP} onChange={(startupView) => setPrefs({ startupView })}
        hint="Fresh terminal starts one new shell instead of your saved layout. Commands are never replayed." />
      {folderError ? <p className="ob-error" role="alert">Could not open the folder picker. Please try again.</p> : null}
      <p className="ob-note">This walkthrough stays in Settings → General and the Command Center.</p>
    </div>
  );
}

const STAGE_COPY: Record<typeof WALKTHROUGH_STAGES[number]["id"], { title: string; lead: string }> = {
  meet: { title: `Meet ${BRAND.name}.`, lead: "A terminal-first workspace: your shells, your projects and the work around them, in one calm window." },
  yours: { title: "Make it yours.", lead: "A few choices now; everything is in Settings later." },
  terminal: { title: "A terminal that keeps up.", lead: "Choose a feature to see it." },
  ask: { title: "Ask Glyph, when you want it.", lead: "An assistant that reads what you share and acts only with your approval." },
  developer: { title: "Developer workflows.", lead: "Git and GitHub, where you work." },
  operations: { title: "Operational workflows.", lead: "Remote hosts, automation and infrastructure, with guard rails." },
  ready: { title: "You're ready.", lead: "Choose where to go next, and what greets you at launch." },
};

/**
 * The first-run walkthrough (Phase 12): a full-window sequence over the
 * existing preferences, Studio preview and Connections facts. It signs in,
 * installs, connects and asks nothing by itself; every effect follows a click.
 */
export function Onboarding({ workspacePath, onOpenFolder, onFinish, onSkip, onOpenSettings }: OnboardingProps) {
  const prefs = usePrefs();
  const [stage, setStage] = useState(() => {
    const saved = getPrefs();
    return saved.onboardingCompleted ? 0 : stageIndex(saved.onboardingStep);
  });
  const [still] = useState(() => !motionEnabled());
  const [checked, setChecked] = useState<Partial<Record<CheckedAgent, CliInfo>>>({});
  const [checking, setChecking] = useState(false);
  const [destination, setDestination] = useState<WalkthroughDestination>("home");
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderError, setFolderError] = useState(false);
  const mounted = useRef(true);
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const arrived = useRef(false);
  const info = WALKTHROUGH_STAGES[stage];
  const copy = STAGE_COPY[info.id];

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // The heading takes focus on each new stage, so it is announced.
  useEffect(() => {
    if (!arrived.current) { arrived.current = true; return; }
    heading.current?.focus({ preventScroll: true });
  }, [stage]);

  const go = (next: number) => {
    const index = stageIndex(next);
    setStage(index);
    if (!getPrefs().onboardingCompleted) setPrefs({ onboardingStep: index });
  };

  async function checkMac() {
    if (checking) return;
    setChecking(true);
    const results = await Promise.all(CHECKED_AGENTS.map((cli) => cliInfo(cli).then(
      (result) => [cli, result] as const,
      () => [cli, { tool: cli, installed: false, path: null, version: null, signIn: "unknown" } satisfies CliInfo] as const,
    )));
    if (!mounted.current) return;
    setChecked(Object.fromEntries(results));
    setChecking(false);
  }

  async function finish() {
    if (destination !== "workspace") { onFinish(destination); return; }
    if (busy.current) return;
    busy.current = true;
    setFolderBusy(true);
    setFolderError(false);
    try {
      // Cancelling the picker keeps the walkthrough open on Ready.
      if (await onOpenFolder()) onFinish("workspace");
    } catch {
      if (mounted.current) setFolderError(true);
    } finally {
      busy.current = false;
      if (mounted.current) setFolderBusy(false);
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    // Fields, radio groups and selects keep their own arrow keys.
    if (event.target instanceof Element && event.target.closest("input, select, textarea, [contenteditable='true']")) return;
    event.preventDefault();
    if (event.key === "ArrowRight" && stage < LAST_STAGE) go(stage + 1);
    if (event.key === "ArrowLeft" && stage > 0) go(stage - 1);
  };

  const last = stage === LAST_STAGE;
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onSkip(); }}>
      <Dialog.Portal>
        <Dialog.Content
          ref={content}
          className="ob"
          data-stage={info.id}
          data-motion={still ? "off" : "on"}
          aria-modal="true"
          onKeyDown={onKeyDown}
          onPointerDownOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            primary.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Never take focus back from Settings or a view an action opened.
            if (previousFocus.current?.isConnected && (document.activeElement === document.body || content.current?.contains(document.activeElement))) previousFocus.current.focus();
          }}
        >
          <header className={IS_MAC ? "ob-bar ob-bar--mac" : "ob-bar"} data-tauri-drag-region>
            <GlyphLockup height={18} className="ob-bar__brand" />
            <ol className="ob-progress" aria-label="Walkthrough progress">
              {WALKTHROUGH_STAGES.map((entry, index) => (
                <li key={entry.id}>
                  <button type="button" aria-current={index === stage ? "step" : undefined} data-done={index < stage || undefined}
                    onClick={() => go(index)} aria-label={`${entry.label}, step ${index + 1} of ${WALKTHROUGH_STAGES.length}`}>
                    <span aria-hidden="true">{entry.label}</span>
                  </button>
                </li>
              ))}
            </ol>
            <Dialog.Close className="ob-skip" title="Skip the walkthrough (Esc)">Skip</Dialog.Close>
            {USE_CUSTOM_WINDOW_CONTROLS ? <WindowControls /> : null}
          </header>

          <Dialog.Title className="ob-sr">{BRAND.name} walkthrough</Dialog.Title>
          <Dialog.Description className="ob-sr">
            Step {stage + 1} of {WALKTHROUGH_STAGES.length}: {info.label}. Skip at any time; it stays in Settings → General.
          </Dialog.Description>

          <main className="ob-stage" key={info.id}>
            <div className="ob-intro">
              {info.id === "meet" ? (
                <svg className="ob-mark" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
                  {GLYPH_SYMBOL_PATHS.map((d, index) => <path key={d} d={d} pathLength={1} style={{ animationDelay: `${index * 140}ms` }} />)}
                </svg>
              ) : null}
              <p className="ob-eyebrow">{info.id === "meet" ? "Welcome" : `${stage + 1} of ${WALKTHROUGH_STAGES.length} · ${info.label}`}</p>
              <h1 ref={heading} tabIndex={-1} className="ob-title">{copy.title}</h1>
              <p className="ob-lead">{copy.lead}</p>
              {info.id === "meet" ? (
                <p className="ob-note">About two minutes. Nothing here signs you in, installs anything or sends anything anywhere{workspacePath ? "; your workspace stays as it is" : ""}.</p>
              ) : null}
            </div>
            {info.id === "yours" ? <MakeItYours prefs={prefs} /> : null}
            {info.id === "terminal" ? <TerminalStage still={still} /> : null}
            {info.id === "ask" ? <AskStage prefs={prefs} checked={checked} checking={checking} onCheck={() => { void checkMac(); }} onOpenSettings={onOpenSettings} /> : null}
            {info.id === "developer" ? <DeveloperStage /> : null}
            {info.id === "operations" ? <OperationsStage /> : null}
            {info.id === "ready" ? <ReadyStage prefs={prefs} destination={destination} onDestination={setDestination} folderError={folderError} /> : null}
          </main>

          <footer className="ob-footer">
            {stage > 0 ? <button type="button" className="ob-button" onClick={() => go(stage - 1)}>Back</button> : <span />}
            <span className="ob-count" aria-hidden="true">{stage + 1} / {WALKTHROUGH_STAGES.length}</span>
            {last ? (
              <button ref={primary} type="button" className="ob-button ob-button--primary" disabled={folderBusy} onClick={() => { void finish(); }}>
                {folderBusy ? "Opening picker…" : "Finish"}
              </button>
            ) : (
              <button ref={primary} type="button" className="ob-button ob-button--primary" onClick={() => go(stage + 1)}>
                {stage === 0 ? "Begin" : "Next"}
              </button>
            )}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
