import { useSyncExternalStore } from "react";

/** Whether the adaptive Context page is open in the workspace dock. */
let open = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function openContextInspector(): void { if (!open) { open = true; emit(); } }
export function closeContextInspector(): void { if (open) { open = false; emit(); } }
export function toggleContextInspector(): void { open = !open; emit(); }
export function isContextInspectorOpen(): boolean { return open; }
export function useContextInspectorOpen(): boolean {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => open);
}
