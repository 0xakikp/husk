import { forwardRef } from "react";
import type { ResponseProvenance } from "./responseProvenance";
import "./ResponseDetails.css";

/* The expanded execution details for one reply. Rendered identically by the
   docked and full composer and by the detached window, so provenance never
   differs between surfaces. Text stays selectable for copying a path. */
export const ResponseDetails = forwardRef<HTMLDListElement, { provenance: ResponseProvenance; id?: string }>(function ResponseDetails({ provenance, id }, ref) {
  return (
    <dl ref={ref} id={id} className="ai-reply-trace-details" aria-label="Response details">
      {provenance.rows.map((row) => (
        <div key={row.key} className="ai-reply-trace-detail-row" data-row={row.key}>
          <dt>{row.label}</dt>
          <dd>
            <span className="ai-reply-trace-detail-value">{row.value}</span>
            {row.items?.map((item, index) => (
              <span key={index} className={row.code && index === 0 && row.key !== "model" ? "ai-reply-trace-detail-item is-code" : "ai-reply-trace-detail-item"}>{item}</span>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
});
