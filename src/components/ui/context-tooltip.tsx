import { useId, useState, type ReactElement, type ReactNode } from "react";
import { ChevronDown, CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

type ContextTooltipProps = {
  title: string;
  description: string;
  children: ReactElement;
  enabled?: boolean;
  side?: "top" | "right" | "bottom" | "left";
};

/** A short, non-interactive explanation; essential actions stay on the page. */
export function ContextTooltip({ title, description, children, enabled = true, side = "top" }: ContextTooltipProps) {
  if (!enabled) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} className="max-w-[min(280px,calc(100vw_-_24px))] px-3.5 py-3">
        <div className="space-y-1">
          <p className="font-semibold text-popover-foreground">{title}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

/** Persistent help is a disclosure, not an interactive tooltip, so touch users can read it. */
export function ContextHelp({ label, title, description, children }: {
  label: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="w-full min-w-0">
      <TooltipProvider delayDuration={350} skipDelayDuration={120}>
        <ContextTooltip title={title} description={description}>
          <Button type="button" variant="ghost" className="min-h-11 h-auto w-full whitespace-normal text-primary"
            aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>
            <CircleHelp aria-hidden="true" />
            <span>{label}</span>
            <ChevronDown aria-hidden="true" className={expanded ? "rotate-180" : ""} />
          </Button>
        </ContextTooltip>
      </TooltipProvider>
      <div id={id} hidden={!expanded} role="region" aria-label={title}
        className="rounded-xl border border-border bg-muted/50 p-3 text-left text-sm leading-relaxed text-foreground">
        {expanded && children}
      </div>
    </div>
  );
}
