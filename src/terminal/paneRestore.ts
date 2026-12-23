/* Split-pane restore for Reopen Closed Terminal (operator decision 2026-12-23).
 *
 * When one pane of a split closes, we remember where it sat: the tab, the
 * sibling subtree it shared a split with (as the set of its leaf ids), the
 * split's direction and ratio, and which side it was on. Reopening puts it
 * back:
 *   exact    the sibling subtree is still intact, so the pane returns to its
 *            original position, direction, side and ratio;
 *   nearby   the sibling was changed but one of its panes survives, so the
 *            pane is split back in beside it in the same direction and side;
 *   null     nothing from the old position survives (or the tab is gone):
 *            the caller falls back to a new tab.
 * Pure tree functions; no sessions are touched here. */
import { allocatePaneId, type Pane } from "../terminalPanes";
import { leafIds } from "./paneUtils";

export type PaneOrigin = {
  tabId: number;
  /** Leaf ids of the subtree the closed pane shared its split with. */
  sibling: number[];
  dir: "row" | "col";
  ratio: number;
  /** The closed pane's side of that split. */
  side: "a" | "b";
};

/** Where `leafId` sits in `root`, or null when it is the whole tab. */
export function paneOrigin(root: Pane, leafId: number, tabId: number): PaneOrigin | null {
  if (root.kind === "leaf") return null;
  const contains = (node: Pane) => leafIds(node).includes(leafId);
  if (root.a.kind === "leaf" && root.a.id === leafId) return { tabId, sibling: leafIds(root.b), dir: root.dir, ratio: root.ratio, side: "a" };
  if (root.b.kind === "leaf" && root.b.id === leafId) return { tabId, sibling: leafIds(root.a), dir: root.dir, ratio: root.ratio, side: "b" };
  return contains(root.a) ? paneOrigin(root.a, leafId, tabId) : contains(root.b) ? paneOrigin(root.b, leafId, tabId) : null;
}

const sameSet = (left: number[], right: number[]) => left.length === right.length && left.every((id) => right.includes(id));

function joined(origin: PaneOrigin, anchor: Pane, pane: Pane, ratio: number): Pane {
  return { kind: "split", id: allocatePaneId(), dir: origin.dir, ratio,
    a: origin.side === "a" ? pane : anchor, b: origin.side === "a" ? anchor : pane };
}

function replace(node: Pane, match: (node: Pane) => boolean, make: (node: Pane) => Pane): { node: Pane; done: boolean } {
  if (match(node)) return { node: make(node), done: true };
  if (node.kind === "leaf") return { node, done: false };
  const a = replace(node.a, match, make);
  if (a.done) return { node: { ...node, a: a.node }, done: true };
  const b = replace(node.b, match, make);
  return b.done ? { node: { ...node, b: b.node }, done: true } : { node, done: false };
}

/** Puts `pane` back into `root` at `origin`, or returns null for the new-tab fallback. */
export function restorePane(root: Pane, origin: PaneOrigin, pane: Pane): { root: Pane; exact: boolean } | null {
  const present = leafIds(root);
  // Never duplicate a pane that is somehow already on screen.
  if (leafIds(pane).some((id) => present.includes(id))) return null;
  const exact = replace(root, (node) => sameSet(leafIds(node), origin.sibling), (node) => joined(origin, node, pane, origin.ratio));
  if (exact.done) return { root: exact.node, exact: true };
  const survivor = origin.sibling.find((id) => present.includes(id));
  if (survivor === undefined) return null;
  const nearby = replace(root, (node) => node.kind === "leaf" && node.id === survivor, (node) => joined(origin, node, pane, 0.5));
  return nearby.done ? { root: nearby.node, exact: false } : null;
}
