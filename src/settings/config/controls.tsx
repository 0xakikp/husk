import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import * as preferences from "../preferences";

/* ── Settings primitives (Phase 08A) ─────────────────────────────────────────
   These keep the long-standing component names and props so every settings
   page keeps working, but render the CORE settings language: sentence-case
   labels on the left, one native control on the right, quiet help text and a
   per-row saved tick that only appears after a preference actually changed.
   The old config-file fiction (quotes, brackets, true/false text, ASCII
   banners, "#" comments) is gone. */

type FieldContext = { label: string; labelId: string; descriptionId?: string; errorId?: string; willChange?: () => void };
export const SettingsFieldContext = createContext<FieldContext | null>(null);
function useField() {
  const field = useContext(SettingsFieldContext);
  return {
    props: {
      "aria-labelledby": field?.labelId,
      "aria-describedby": [field?.descriptionId, field?.errorId].filter(Boolean).join(" ") || undefined,
      "aria-invalid": field?.errorId ? true as const : undefined,
    },
    willChange: () => field?.willChange?.(),
    label: field?.label,
  };
}

export function ConfigEditor({ children }: { children: ReactNode }) {
  return <div className="cfg-file">{children}</div>;
}

/** Former ASCII banners. Page headings now carry the section name. */
export function CfgArt(_: { lines: string[] }) {
  return null;
}

/** Explanatory text that belongs to a group rather than one setting. */
export function CfgComment({ children }: { children: ReactNode }) {
  return <p className="cfg-note">{children}</p>;
}

/** Former blank file lines; group spacing is handled by headings. */
export function CfgBlank() {
  return null;
}

export function CfgSection({ name, array = false }: { name: string; array?: boolean }) {
  return (
    <section className="cfg-section" aria-label={settingLabel(name)} data-array={array || undefined}>
      <h2 className="cfg-sec">{settingLabel(name)}</h2>
    </section>
  );
}

const ACRONYMS = new Map(["ai", "api", "ansi", "cli", "css", "html", "http", "https", "id", "json", "mcp", "pty", "ssh", "tls", "ui", "url", "vim"]
  .map((word) => [word, word === "vim" ? "Vim" : word.toUpperCase()]));

/** camelCase or dotted keys to sentence case, keeping acronyms and Vim. */
export function settingLabel(name: string): string {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[._-]+/g, " · ");
  const words = spaced.split(" ").map((word, index) => {
    const acronym = ACRONYMS.get(word.toLowerCase());
    if (acronym) return acronym;
    if (/^[A-Z0-9]{2,}$/.test(word)) return word;
    const lower = word.toLowerCase();
    return index === 0 ? lower.replace(/^./, (letter) => letter.toUpperCase()) : lower;
  });
  return words.join(" ");
}

function subscribeToPreferences(listener: () => void): () => void {
  // Some page tests mock preferences without the subscription API.
  try { return preferences.subscribePrefs(listener); } catch { return () => {}; }
}

/** Help text clamped to two lines with an explicit More/Less toggle. */
function HelpText({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => { if (!expanded) setOverflowing(node.scrollHeight > node.clientHeight + 1); };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [expanded, children]);
  return (
    <>
      <p ref={ref} id={id} className="cfg-comment cfg-help" data-expanded={expanded || undefined}>{children}</p>
      {(overflowing || expanded) && (
        <button type="button" className="cfg-help-more" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Less" : "More"}
        </button>
      )}
    </>
  );
}

export function CfgRow({
  name,
  comment,
  children,
  searchId,
  error,
}: {
  name?: string;
  comment?: string;
  children: ReactNode;
  searchId?: string;
  error?: string;
}) {
  const id = useId();
  const label = name ? settingLabel(name) : comment ?? "Setting";
  const changeStarted = useRef(0);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeToPreferences(() => {
      // Only a preference write that follows this row's own control counts.
      if (Date.now() - changeStarted.current > 400) return;
      setSaved(true);
      clearTimeout(timer);
      timer = setTimeout(() => setSaved(false), 1600);
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, []);
  const field: FieldContext | null = name || comment
    ? { label, labelId: `${id}-label`, descriptionId: name && comment ? `${id}-hint` : undefined, errorId: error ? `${id}-error` : undefined, willChange: () => { changeStarted.current = Date.now(); } }
    : null;
  return (
    <SettingsFieldContext.Provider value={field}>
      <div className="cfg-setting" data-setting-key={searchId ?? name} data-invalid={error ? true : undefined} tabIndex={-1}>
        {name || comment ? (
          <div className="cfg-setting-copy">
            {name ? (
              <span className="cfg-key-line">
                <span id={`${id}-label`} className="cfg-key">{label}</span>
                <span className="cfg-saved" data-visible={saved || undefined} aria-hidden="true">
                  <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={2} />Saved
                </span>
              </span>
            ) : null}
            {comment ? (name ? <HelpText id={`${id}-hint`}>{comment}</HelpText> : <span id={`${id}-label`} className="cfg-comment cfg-key">{comment}</span>) : null}
            {error && <span id={`${id}-error`} className="settings-field-error" role="alert">{error}</span>}
          </div>
        ) : null}
        <div className="cfg-line cfg-kv">
          <span className="cfg-val">{children}</span>
        </div>
      </div>
    </SettingsFieldContext.Provider>
  );
}

/* ── Value controls ─────────────────────────────────────────────────────── */

export function CfgBool({ value, onChange, disabled = false }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const field = useField();
  return (
    <button
      type="button"
      {...field.props} role="switch" aria-checked={value} disabled={disabled}
      className={cn("cfg-bool", value && "cfg-bool-on")}
      onClick={() => { field.willChange(); onChange(!value); }}
    >
      <span className="cfg-bool-thumb" aria-hidden="true" />
    </button>
  );
}

const SEGMENT_MAX_OPTIONS = 4;
const SEGMENT_MAX_LABEL = 13;

/** Short choices become a segmented radio group; longer lists stay a select.
 *  Arrow keys move and choose inside the group, like a native radio set. */
export function CfgEnum<T extends string | number>({
  value,
  options,
  onChange,
  variant = "auto",
}: {
  value: T;
  /** `preview` is decoration for the cards variant; it must carry no text. */
  options: { value: T; label: string; preview?: ReactNode }[];
  onChange: (v: T) => void;
  /** Cards: the same radio group, drawn as a row of visual choices. */
  variant?: "auto" | "select" | "segmented" | "cards";
}) {
  const field = useField();
  const cards = variant === "cards";
  const segmented = cards || variant === "segmented" || (variant === "auto" && options.length > 1 && options.length <= SEGMENT_MAX_OPTIONS && options.every((option) => option.label.length <= SEGMENT_MAX_LABEL));
  const group = useRef<HTMLDivElement>(null);
  const choose = (next: T) => { if (next === value) return; field.willChange(); onChange(next); };

  if (segmented) {
    const selectedIndex = options.findIndex((option) => option.value === value);
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
      const edge = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : -1;
      if (!step && edge < 0) return;
      event.preventDefault();
      const index = edge >= 0 ? edge : ((Math.max(selectedIndex, 0) + step) % options.length + options.length) % options.length;
      choose(options[index].value);
      group.current?.querySelectorAll<HTMLButtonElement>("[role=radio]")[index]?.focus();
    };
    return (
      <div ref={group} role="radiogroup" {...field.props} className={cards ? "cfg-cards" : "cfg-segmented"} onKeyDown={onKeyDown}>
        {options.map((option, index) => {
          const checked = option.value === value;
          return (
            <button
              key={String(option.value)}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked || (selectedIndex < 0 && index === 0) ? 0 : -1}
              className={cards ? "cfg-card" : "cfg-segment"}
              onClick={() => choose(option.value)}
            >
              {cards ? <>{option.preview}<span className="cfg-card-label">{option.label}</span></> : option.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <span className="cfg-select">
      <select
        {...field.props}
        className="cfg-enum"
        value={String(value)}
        onChange={(e) => {
          const o = options.find((x) => String(x.value) === e.target.value);
          if (o) { field.willChange(); onChange(o.value); }
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}

export function CfgSlider({
  value,
  min,
  max,
  step,
  unit = "",
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  const field = useField();
  const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <span className="cfg-slider">
      <input
        type="range"
        {...field.props} aria-valuetext={`${value}${unit}`}
        className="cfg-range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--cfg-range-fill": `${percent}%` } as React.CSSProperties}
        onChange={(e) => { field.willChange(); onChange(Number(e.target.value)); }}
      />
      <output className="cfg-num" aria-hidden="true">{value}{unit}</output>
    </span>
  );
}

export function CfgColor({
  value,
  onChange,
  presets,
}: {
  value: string;
  onChange: (v: string) => void;
  presets?: string[];
}) {
  const field = useField();
  const label = field.label ?? "Color";
  return (
    <span className="cfg-color">
      {presets ? (
        <span className="cfg-presets">
          {presets.map((c) => (
            <button
              key={c}
              type="button"
              className="cfg-preset"
              style={{ background: c }}
              title={c}
              aria-label={`${label}: ${c}`} aria-pressed={value.toLowerCase() === c.toLowerCase()}
              onClick={() => { field.willChange(); onChange(c); }}
            />
          ))}
        </span>
      ) : null}
      <label className="cfg-swatch" style={{ background: value }}>
        <input {...field.props} type="color" value={value} onChange={(e) => { field.willChange(); onChange(e.target.value); }} />
      </label>
      <span className="cfg-str cfg-literal">{value}</span>
    </span>
  );
}

export function CfgText({
  value,
  onChange,
  placeholder,
  secret = false,
  widthCh,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  secret?: boolean;
  widthCh?: number;
}) {
  const field = useField();
  return (
    <input
      {...field.props}
      type={secret ? "password" : "text"}
      className="cfg-text"
      value={value}
      placeholder={placeholder}
      size={Math.min(36, widthCh ?? Math.max(value.length, placeholder?.length ?? 8, 8))}
      autoComplete={secret ? "off" : undefined}
      spellCheck={secret ? false : undefined}
      onChange={(e) => { field.willChange(); onChange(e.target.value); }}
    />
  );
}

/** Read-only literal value such as a path, version or command. */
export function CfgStr({ children }: { children: ReactNode }) {
  return <span className="cfg-str cfg-literal">{children}</span>;
}

export function CfgAct({
  onClick,
  danger = false,
  children,
  disabled = false,
}: {
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button type="button" disabled={disabled} className={cn("cfg-act", danger && "cfg-act-danger")} onClick={onClick}>
      {children}
    </button>
  );
}

export function CfgBlock({
  value,
  onChange,
  placeholder,
  rows = 5,
  readOnly = false,
  onClick,
}: {
  value: string;
  onChange?: (v: string) => void;
  placeholder?: string;
  rows?: number;
  readOnly?: boolean;
  onClick?: () => void;
}) {
  const field = useField();
  return (
    <textarea
      {...field.props}
      className="cfg-block"
      value={value}
      rows={rows}
      readOnly={readOnly}
      placeholder={placeholder}
      onClick={onClick}
      onChange={onChange ? (e) => { field.willChange(); onChange(e.target.value); } : undefined}
    />
  );
}
