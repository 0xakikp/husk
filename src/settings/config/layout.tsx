import { Component, type ReactNode } from "react";

/* ── Settings Studio layout ───────────────────────────────────────────────
   A settings page can place a contextual preview or an at-a-glance summary
   beside its controls. When the settings pane is wide the two sit side by
   side, the aside sticky under the page heading; when it is narrow they stack
   in document order, so a preview can lead and a summary can follow. Asides
   never carry data-setting-key: search always lands on the real control. */

export function SettingsSplit({
  aside,
  asideLabel,
  asideFirst = false,
  children,
}: {
  aside: ReactNode;
  asideLabel: string;
  /** Previews lead when stacked; summaries follow the controls they describe. */
  asideFirst?: boolean;
  children: ReactNode;
}) {
  const panel = <aside className="settings-split-aside" aria-label={asideLabel}>{aside}</aside>;
  return (
    <div className="settings-split" data-aside={asideFirst ? "first" : "last"}>
      {asideFirst ? panel : null}
      <div className="settings-split-main">{children}</div>
      {asideFirst ? null : panel}
    </div>
  );
}

/** One quiet, rounded panel inside an aside. */
export function SettingsPanel({
  title,
  detail,
  caption,
  children,
}: {
  title: string;
  detail?: ReactNode;
  caption?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="settings-panel">
      <header className="settings-panel-head">
        <h2 className="settings-panel-title">{title}</h2>
        {detail ? <p className="settings-panel-detail">{detail}</p> : null}
      </header>
      {children}
      {caption ? <div className="settings-panel-caption">{caption}</div> : null}
    </section>
  );
}

export type SettingsFactTone = "ok" | "attention" | "off" | "pending";
export type SettingsFact = { label: string; value: ReactNode; tone?: SettingsFactTone; detail?: ReactNode };

/** Label and value pairs read from real state. A tone adds a status dot. */
export function SettingsFacts({ facts, label }: { facts: SettingsFact[]; label?: string }) {
  return (
    <dl className="settings-facts" aria-label={label}>
      {facts.map((fact) => (
        <div key={fact.label} className="settings-fact" data-tone={fact.tone}>
          <dt>{fact.label}</dt>
          <dd>
            <span className="settings-fact-value">
              {fact.tone ? <span className="settings-fact-dot" aria-hidden="true" /> : null}
              <span>{fact.value}</span>
            </span>
            {fact.detail ? <small>{fact.detail}</small> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A quiet in-panel link to the setting that changes what the panel shows. */
export function SettingsPanelLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" className="settings-panel-link" onClick={onClick}>{children}</button>;
}

/** A preview that fails to render never takes its settings page down. */
export class SettingsPreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <p className="settings-panel-caption" role="status">This preview is not available. The settings beside it still apply.</p>
      : this.props.children;
  }
}

/** Holds the preview's place while its module loads, so nothing shifts. */
export function SettingsPanelPending() {
  return <div className="settings-panel settings-panel-pending" aria-hidden="true" />;
}
