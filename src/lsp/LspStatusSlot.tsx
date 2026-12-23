import { lazy, Suspense } from "react";
import { languageServersAvailable } from "./editorHooks";

const Segment = lazy(() => import("./LspStatusSegment"));
const Review = lazy(() => import("./LspReviewHost"));

/** Status-bar slot for the active document's language server. Nothing
    outside the native shell. */
export function LspStatusSlot() {
  if (!languageServersAvailable()) return null;
  return <Suspense fallback={null}><Segment /></Suspense>;
}

/** Host for multi-file change reviews; mounted with the (persistent) editor
    so a review survives switching to a terminal. */
export function LspReviewSlot() {
  if (!languageServersAvailable()) return null;
  return <Suspense fallback={null}><Review /></Suspense>;
}
