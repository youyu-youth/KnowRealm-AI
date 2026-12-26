import { CircleCheck, CircleMinus } from "lucide-react";
import type { ReactNode } from "react";

export function ProposalReceipt({
  applied,
  children,
}: {
  applied: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      {applied ? (
        <CircleCheck
          className="text-success-foreground mt-0.5 size-4 shrink-0"
          aria-hidden
        />
      ) : (
        <CircleMinus
          className="text-ink-muted mt-0.5 size-4 shrink-0"
          aria-hidden
        />
      )}
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-3 gap-y-1">
        {children}
      </div>
    </div>
  );
}
