import { useToasts, dismissToast } from "./store";

export function ToastContainer() {
  const toasts = useToasts();
  // The region stays mounted (empty, zero-sized) so assistive technology is
  // already observing it when a toast arrives; errors interrupt as alerts.
  return (
    <div className="toast-container" role="region" aria-label="Notifications" aria-live="polite" aria-relevant="additions">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.variant}`} role={t.variant === "error" ? "alert" : "status"}>
          <div className="toast-body">
            <div className="toast-title">{t.title}</div>
            {t.message ? <div className="toast-msg">{t.message}</div> : null}
          </div>
          {t.action || t.actions?.length ? (
            <div className="toast-actions">
              {[...(t.action ? [t.action] : []), ...(t.actions || [])].map((action) => (
                <button
                  key={action.label}
                  type="button"
                  className="toast-action"
                  onClick={() => {
                    action.onClick();
                    dismissToast(t.id);
                  }}
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}
          <button
            type="button"
            className="toast-close"
            aria-label="Dismiss"
            onClick={() => dismissToast(t.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
