import { useSyncExternalStore } from "react";

export type ToastVariant = "info" | "success" | "warning" | "error";
export type ToastAction = { label: string; onClick: () => void };
export type Toast = {
  id: string;
  title: string;
  message?: string;
  variant: ToastVariant;
  duration?: number;
  /** Related operation family. Warnings and errors always stay separate. */
  group?: string;
  icon?: "terminal";
  /** Short inline label for a message that explains it in full. */
  detail?: string;
  action?: ToastAction;
  actions?: ToastAction[];
  createdAt: number;
};

/* A problem takes longer to read than a confirmation, and often to act on. */
const DEFAULT_DURATION: Record<ToastVariant, number> = { info: 4000, success: 4000, warning: 8000, error: 10_000 };

let toasts: Toast[] = [];
const subscribers = new Set<() => void>();
let idCounter = 0;

function emit() {
  for (const fn of subscribers) fn();
}

export function toast(opts: Omit<Toast, "id" | "createdAt">): string {
  const id = `toast-${++idCounter}`;
  toasts = [...toasts, { ...opts, id, createdAt: Date.now() }];
  emit();
  const duration = opts.duration ?? DEFAULT_DURATION[opts.variant];
  if (duration > 0) window.setTimeout(() => dismissToast(id), duration);
  return id;
}

export function dismissToast(id: string): void {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (fn) => {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    () => toasts,
  );
}
