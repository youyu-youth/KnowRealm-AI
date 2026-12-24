import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function ProposalActions({
  accept,
  reject,
  acceptLabel,
  rejectLabel,
  destructive,
  busy,
  onDecide,
  children,
}: {
  accept?: string;
  reject: string;
  acceptLabel?: string;
  rejectLabel?: string;
  destructive?: boolean;
  busy: boolean;
  onDecide: (accept: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 [&>button]:h-auto [&>button]:min-h-8 [&>button]:max-w-full [&>button]:py-1 [&>button]:whitespace-normal">
      {children}
      <Button
        variant="ghost"
        size="sm"
        aria-label={rejectLabel}
        disabled={busy}
        onClick={() => onDecide(false)}
      >
        {reject}
      </Button>
      {accept ? (
        <Button
          variant={destructive ? "destructive" : "default"}
          size="sm"
          aria-label={acceptLabel}
          disabled={busy}
          onClick={() => onDecide(true)}
        >
          {accept}
        </Button>
      ) : null}
    </div>
  );
}
