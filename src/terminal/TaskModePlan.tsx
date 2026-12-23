import { useLayoutEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { CircleIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import type { AiTaskPlan } from "../ai/taskMode";
import { cn } from "../lib/utils";

/** The AI's plan from its latest Task Mode reply. A tick is what the AI
 * reports; the task stages stay Glyph's evidence. */
export function TaskModePlan({ plan }: { plan: AiTaskPlan | undefined }) {
  if (!plan?.steps.length) return null;
  return <PlanList plan={plan} />;
}

function PlanList({ plan }: { plan: AiTaskPlan }) {
  const list = useRef<HTMLOListElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const done = plan.steps.filter((step) => step.done).length;

  // The list has a fixed height so a long plan cannot push the conversation
  // out of a short window. Keep the first step still to do in view, with the
  // step before it for context, and let the keyboard reach a list that scrolls.
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const measure = () => setScrolls(element.scrollHeight > element.clientHeight + 1);
    measure();
    const next = element.querySelector<HTMLElement>(".task-mode-plan-step:not(.is-done)");
    const previous = next?.previousElementSibling as HTMLElement | null | undefined;
    element.scrollTop = next && previous ? previous.offsetTop : 0;
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [plan]);

  return (
    <div className="task-mode-plan">
      <div className="task-mode-plan-head" title="From the AI's latest reply. A tick is what the AI reports; the stages below are Glyph's evidence.">
        Plan <span>{done} of {plan.steps.length} done</span>
      </div>
      <ol ref={list} aria-label="Plan" tabIndex={scrolls ? 0 : undefined}>
        {plan.steps.map((step, index) => (
          <li key={index} className={cn("task-mode-plan-step", step.done && "is-done")}>
            <span className="task-mode-plan-mark" aria-hidden="true">
              <HugeiconsIcon icon={step.done ? Tick02Icon : CircleIcon} size={11} strokeWidth={1.8} />
            </span>
            <span className="task-mode-plan-text">{step.text}{step.done ? <span className="sr-only"> (done)</span> : null}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
