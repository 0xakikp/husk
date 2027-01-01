import type { KeyboardEvent as ReactKeyboardEvent } from "react";

/**
 * Keyboard behaviour shared by Glyph's own (non-Radix) menus: the file
 * explorer's and the terminal's context menus and their submenus. Arrow keys,
 * Home and End move between the menu's own items, typing a letter jumps to
 * the next item that starts with it, Escape and Tab close. Items belong to
 * the menu they are drawn in, so a submenu's items are never reached from
 * its parent.
 */

export type MenuTypeahead = { text: string; timer?: number };

export function createMenuTypeahead(): MenuTypeahead {
  return { text: "" };
}

export function clearMenuTypeahead(typeahead: MenuTypeahead): void {
  window.clearTimeout(typeahead.timer);
  typeahead.text = "";
}

const ITEM = "button, [role^='menuitem']";

/** The items of this menu panel that can take focus, excluding any nested
 *  menu's and disabled ones (a disabled button cannot be focused, so
 *  stepping onto one would strand the arrow keys). */
export function menuItems(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(ITEM)].filter((item, index, all) =>
    all.indexOf(item) === index && item.closest("[role='menu']") === menu && !item.hidden
    && !(item as HTMLButtonElement).disabled && item.getAttribute("aria-disabled") !== "true");
}

export function focusMenuItem(item: HTMLElement | undefined): void {
  if (!item) return;
  item.focus({ preventScroll: true });
  item.scrollIntoView?.({ block: "nearest" });
}

/**
 * Handle one key in a menu panel. Returns true when the key was a menu key,
 * so the caller can stop other handlers. `onClose` runs for Escape and Tab;
 * `onBack` (a submenu's ArrowLeft) runs for ArrowLeft when given. With
 * `holdTab`, Tab only closes the menu: focus returns to where the menu was
 * opened (a terminal) instead of moving on through the page.
 */
export function handleMenuKey(
  event: ReactKeyboardEvent<HTMLElement>,
  typeahead: MenuTypeahead,
  { onClose, onBack, holdTab = false }: { onClose: (reason: "escape" | "tab") => void; onBack?: () => void; holdTab?: boolean },
): boolean {
  if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return false;
  const menu = event.currentTarget;
  const items = menuItems(menu);
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (event.key === "Escape" || event.key === "Tab") {
    if (event.key === "Escape" || holdTab) { event.preventDefault(); event.stopPropagation(); }
    onClose(event.key === "Escape" ? "escape" : "tab");
    return true;
  }
  if (event.key === "ArrowLeft" && onBack) {
    event.preventDefault();
    event.stopPropagation();
    onBack();
    return true;
  }
  let next: HTMLElement | undefined;
  if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
    event.preventDefault();
    if (!items.length) return true;
    const target = event.key === "Home" ? 0
      : event.key === "End" ? items.length - 1
        : index < 0 ? (event.key === "ArrowDown" ? 0 : items.length - 1)
          : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    next = items[target];
  } else if (event.key.length === 1 && event.key !== " ") {
    window.clearTimeout(typeahead.timer);
    typeahead.text += event.key.toLocaleLowerCase();
    next = [...items.slice(index + 1), ...items.slice(0, index + 1)]
      .find((item) => (item.getAttribute("aria-label") ?? item.textContent ?? "").trim().toLocaleLowerCase().startsWith(typeahead.text));
    typeahead.timer = window.setTimeout(() => { typeahead.text = ""; }, 500);
    // A printable key in a menu is never typed anywhere else.
    event.preventDefault();
  } else {
    return false;
  }
  focusMenuItem(next);
  return true;
}
