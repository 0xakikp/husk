import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon } from "@hugeicons/core-free-icons";
import { clearMenuTypeahead, createMenuTypeahead, focusMenuItem, handleMenuKey, menuItems } from "../components/menuNavigation";
import { IS_MAC } from "../lib/platform";
import { hasWindowPreview } from "../settings/appearancePreview";
import { usePrefs } from "../settings/preferences";
import {
  ICON_CHOICES,
  STUDIO_PREVIEW_NOTICE,
  THEME_CHOICES,
  chooseWallpaperImage,
  cycleWallpaper,
  openAppearanceStudio,
  selectWallpaper,
  setIconChoice,
  setThemeChoice,
  setWallpaperShown,
  shuffleWallpaper,
  themeChoiceOf,
} from "../settings/quickAppearance";
import { peekWallpaperImage } from "../settings/wallpaperImage";
import { BUILT_IN_WALLPAPERS, builtInWallpaperPath, getBuiltInWallpaper, wallpaperName } from "../settings/wallpapers";

/** The parent menu item that opens the Appearance submenu. */
export function AppearanceMenuTrigger({ open, triggerRef, onOpen, onToggle }: {
  open: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  /** Open, moving focus into the submenu when the keyboard asked. */
  onOpen: (focusFirst: boolean) => void;
  onToggle: () => void;
}) {
  return (
    <button ref={triggerRef} type="button" role="menuitem" className="ectx-item ectx-submenu-trigger"
      aria-haspopup="menu" aria-expanded={open} data-submenu-trigger=""
      onPointerEnter={(event) => { if (event.pointerType !== "touch") onOpen(false); }}
      onClick={onToggle}
      onKeyDown={(event) => {
        if (event.key !== "ArrowRight" && event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        onOpen(true);
      }}>
      <span className="ectx-item-label">Appearance</span>
      <span className="ectx-chevron" aria-hidden="true">›</span>
    </button>
  );
}

function Check({ on }: { on: boolean }) {
  return <span className="ectx-check" aria-hidden="true">{on ? <HugeiconsIcon icon={Tick02Icon} size={13} strokeWidth={2} /> : null}</span>;
}

/**
 * Theme, wallpaper and a way into the Appearance Studio, from the terminal's
 * own menu. Every choice writes the same preferences the Studio applies and
 * takes effect at once; terminals keep running and only restyle.
 */
export function AppearanceSubmenu({ triggerRef, focusFirst, onBack, onDone }: {
  triggerRef: RefObject<HTMLButtonElement | null>;
  focusFirst: boolean;
  /** Close only the submenu and return to its parent item. */
  onBack: () => void;
  /** Close the whole menu. `keepFocus` leaves focus where the action put it. */
  onDone: (keepFocus?: boolean) => void;
}) {
  const prefs = usePrefs();
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const typeahead = useRef(createMenuTypeahead());
  const blocked = hasWindowPreview();
  const current = themeChoiceOf(prefs);
  const background = prefs.background;
  const builtIn = getBuiltInWallpaper(background.path);
  const custom = background.path && !builtIn ? background.path : "";

  // Beside the parent menu, on whichever side has room, level with its item.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const trigger = triggerRef.current;
    if (!panel || !trigger) return;
    const parent = trigger.closest<HTMLElement>(".ectx-menu");
    const place = () => {
      const item = trigger.getBoundingClientRect();
      const menu = parent?.getBoundingClientRect() ?? item;
      const margin = 8;
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      let left = menu.right - 2;
      if (left + width > window.innerWidth - margin) {
        const flipped = menu.left - width + 2;
        left = flipped >= margin ? flipped : Math.max(margin, window.innerWidth - width - margin);
      }
      const top = Math.max(margin, Math.min(item.top - 6, window.innerHeight - height - margin));
      panel.style.left = `${Math.round(left)}px`;
      panel.style.top = `${Math.round(top)}px`;
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(panel);
    window.addEventListener("resize", place);
    // A scrolling parent moves the item; the submenu follows it.
    parent?.addEventListener("scroll", place, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
      parent?.removeEventListener("scroll", place);
    };
  }, [triggerRef]);

  useEffect(() => {
    const panel = panelRef.current;
    if (focusFirst && panel) focusMenuItem(menuItems(panel)[0]);
    const typing = typeahead.current;
    return () => clearMenuTypeahead(typing);
  }, [focusFirst]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    handleMenuKey(event, typeahead.current, {
      onClose: (reason) => { if (reason === "escape") onBack(); else onDone(); },
      onBack,
      holdTab: true,
    });
    // Keys inside the submenu never move the parent menu.
    event.stopPropagation();
  };

  const run = (action: () => unknown, keepFocus = false) => {
    onDone(keepFocus);
    void action();
  };

  const nextHint = IS_MAC ? "⌘⇧B" : "Ctrl+Shift+B";

  return (
    <div ref={panelRef} className="ectx-menu ectx-submenu" role="menu" aria-label="Appearance" tabIndex={-1}
      onKeyDown={onKeyDown}
      onPointerMove={(event) => {
        if (event.pointerType === "touch") return;
        const item = (event.target as Element).closest?.<HTMLElement>("button");
        if (item && !(item as HTMLButtonElement).disabled && document.activeElement !== item) item.focus({ preventScroll: true });
      }}>
      {blocked ? <p className="ectx-note">{STUDIO_PREVIEW_NOTICE}</p> : null}
      <div role="group" aria-labelledby={`${id}-theme`}>
        <div id={`${id}-theme`} className="husk-context-menu-label" aria-hidden="true">Theme</div>
        {THEME_CHOICES.map((choice) => (
          <button key={choice.value} type="button" role="menuitemradio" aria-checked={current === choice.value}
            className="ectx-item ectx-choice" disabled={blocked}
            onClick={() => run(() => setThemeChoice(choice.value))}>
            <Check on={current === choice.value} />
            <span className="ectx-theme-swatch" data-glyph={choice.value} aria-hidden="true" />
            <span className="ectx-item-label">{choice.label}</span>
          </button>
        ))}
      </div>
      <div className="ectx-separator" role="separator" />
      <div role="group" aria-labelledby={`${id}-icons`}>
        <div id={`${id}-icons`} className="husk-context-menu-label" aria-hidden="true">Icons</div>
        {ICON_CHOICES.map((choice) => (
          <button key={choice.value} type="button" role="menuitemradio" aria-checked={prefs.interfaceIcons === choice.value}
            className="ectx-item ectx-choice" disabled={blocked}
            onClick={() => run(() => setIconChoice(choice.value))}>
            <Check on={prefs.interfaceIcons === choice.value} />
            <span className="ectx-item-label">{choice.label}</span>
          </button>
        ))}
      </div>
      <div className="ectx-separator" role="separator" />
      <div role="group" aria-labelledby={`${id}-wallpaper`}>
        <div id={`${id}-wallpaper`} className="husk-context-menu-label" aria-hidden="true">Wallpaper</div>
        <button type="button" role="menuitemcheckbox" aria-checked={background.enabled && Boolean(background.path)}
          className="ectx-item ectx-choice" disabled={blocked || !background.path}
          title={background.path ? undefined : "Choose a wallpaper first"}
          onClick={() => run(() => setWallpaperShown(!background.enabled))}>
          <Check on={background.enabled && Boolean(background.path)} />
          <span className="ectx-item-label">Show wallpaper</span>
        </button>
        {BUILT_IN_WALLPAPERS.map((wallpaper) => {
          const path = builtInWallpaperPath(wallpaper.id);
          const checked = background.enabled && background.path === path;
          return (
            <button key={wallpaper.id} type="button" role="menuitemradio" aria-checked={checked}
              className="ectx-item ectx-choice" disabled={blocked} title={wallpaper.description}
              onClick={() => run(() => selectWallpaper(path))}>
              <Check on={checked} />
              <span className="ectx-thumb" style={{ backgroundImage: `url("${wallpaper.thumb}")` }} aria-hidden="true" />
              <span className="ectx-item-label">{wallpaper.name}</span>
            </button>
          );
        })}
        {custom ? (
          <button type="button" role="menuitemradio" aria-checked={background.enabled}
            className="ectx-item ectx-choice" disabled={blocked} title="Your image"
            onClick={() => run(() => selectWallpaper(custom))}>
            <Check on={background.enabled} />
            <CustomThumb path={custom} />
            <span className="ectx-item-label">{wallpaperName(custom)}</span>
          </button>
        ) : null}
        <button type="button" role="menuitem" className="ectx-item ectx-choice" disabled={blocked}
          onClick={() => run(() => chooseWallpaperImage())}>
          <Check on={false} />
          <span className="ectx-item-label">Choose image…</span>
        </button>
      </div>
      <div className="ectx-separator" role="separator" />
      <button type="button" role="menuitem" className="ectx-item ectx-choice" disabled={blocked} onClick={() => run(() => cycleWallpaper(-1))}>
        <Check on={false} /><span className="ectx-item-label">Previous wallpaper</span>
      </button>
      <button type="button" role="menuitem" className="ectx-item ectx-choice" disabled={blocked} onClick={() => run(() => cycleWallpaper(1))}>
        <Check on={false} /><span className="ectx-item-label">Next wallpaper</span><span className="ectx-hint" aria-hidden="true">{nextHint}</span>
      </button>
      <button type="button" role="menuitem" className="ectx-item ectx-choice" disabled={blocked} onClick={() => run(() => shuffleWallpaper())}>
        <Check on={false} /><span className="ectx-item-label">Random wallpaper</span>
      </button>
      <div className="ectx-separator" role="separator" />
      <button type="button" role="menuitem" className="ectx-item ectx-choice" onClick={() => run(() => openAppearanceStudio(), true)}>
        <Check on={false} /><span className="ectx-item-label">Open Appearance Studio…</span>
      </button>
    </div>
  );
}

/** The chosen local image, only if the wallpaper layer already loaded it:
 *  the menu never reads a file just to draw a thumbnail. An <img> rather
 *  than a CSS background, so a large image is not re-parsed as a style. */
function CustomThumb({ path }: { path: string }) {
  const url = peekWallpaperImage(path);
  return url
    ? <img className="ectx-thumb" src={url} alt="" decoding="async" aria-hidden="true" />
    : <span className="ectx-thumb is-local" aria-hidden="true" />;
}
