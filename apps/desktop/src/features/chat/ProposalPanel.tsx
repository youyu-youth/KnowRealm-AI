import { ChevronDown, ChevronUp, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AppTooltip } from "@/components/common/AppTooltip";
import { Button } from "@/components/ui/button";

export function ProposalPanel({
  title,
  icon: Icon,
  children,
  embedded = false,
}: {
  title: string;
  icon?: LucideIcon;
  children: ReactNode;
  embedded?: boolean;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);
  const contentId = useId();
  if (embedded) {
    return (
      <section aria-label={title} className="flex min-w-0 flex-col gap-3">
        {children}
      </section>
    );
  }
  const label = expanded
    ? t("chat.operationProposal.minimize", { title })
    : t("chat.operationProposal.expand", { title });
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <section
      aria-label={title}
      className="border-border bg-surface-raised text-body-dense text-ink mt-2 min-w-0 rounded-xl border wrap-anywhere"
    >
      <div className="bg-surface-raised sticky top-0 z-10 flex items-center justify-between gap-2 rounded-xl py-1.5 pr-2 pl-4">
        <h3 className="text-body flex items-center gap-2 font-medium">
          {Icon ? (
            <Icon className="text-ink-muted size-4 shrink-0" aria-hidden />
          ) : null}
          {title}
        </h3>
        <AppTooltip label={label} side="top">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={label}
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={() => setExpanded((open) => !open)}
          >
            <Chevron aria-hidden />
          </Button>
        </AppTooltip>
      </div>
      <div id={contentId} hidden={!expanded}>
        <div className="flex min-w-0 flex-col gap-3 px-4 pt-1 pb-3">
          {children}
        </div>
      </div>
    </section>
  );
}
