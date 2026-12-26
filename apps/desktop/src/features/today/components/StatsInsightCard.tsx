import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

type StatsInsightCardProps = {
  title: string;
  period?: string;
  children: ReactNode;
  empty?: boolean;
  className?: string;
};

export function StatsInsightCard({
  title,
  period,
  children,
  empty,
  className,
}: StatsInsightCardProps) {
  const { t } = useTranslation();

  return (
    <section
      aria-label={title}
      className={cn(
        "bg-surface-raised border-border-subtle flex min-w-0 flex-col gap-3 rounded-md border p-4",
        className,
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-section font-section text-ink">{title}</h3>
        {period && (
          <span className="text-label text-muted-foreground">{period}</span>
        )}
      </div>
      {empty ? (
        <p className="text-muted-foreground text-body grid min-h-28 place-items-center text-center">
          {t("today.stats.insights.noData")}
        </p>
      ) : (
        children
      )}
    </section>
  );
}
