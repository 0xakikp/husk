import type { ReactElement, ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../components/ui/tooltip";

/**
 * The shared tooltip for an Ask Glyph control that shows only an icon, or a
 * control whose action its text alone does not say. The control keeps its own
 * accessible name (aria-label); this only shows the label on hover or focus,
 * on the popover material, in place of a native title.
 *
 * It brings its own provider, because the detached chat window mounts
 * outside the app's provider.
 */
export function ComposerTip({ label, side = "top", children }: {
  label: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactElement;
}) {
  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent side={side} sideOffset={6}>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
