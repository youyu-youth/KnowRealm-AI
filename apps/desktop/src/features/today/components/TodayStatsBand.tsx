import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  todayApi,
  type TodayTrendPoint,
  type TrendDays,
} from "@/features/today/api/today";
import { todayKeys } from "@/features/today/api/keys";
import { StatsFocusChart } from "@/features/today/components/StatsFocusChart";
import { StatsDistributionChart } from "@/features/today/components/StatsDistributionChart";
import { StatsInsightCard } from "@/features/today/components/StatsInsightCard";
import { StatsMetrics } from "@/features/today/components/StatsMetrics";
import { StatsProgressChart } from "@/features/today/components/StatsProgressChart";
import { StatsRadarChart } from "@/features/today/components/StatsRadarChart";
import { StatsTrendChart } from "@/features/today/components/StatsTrendChart";
import { formatLearningDurationParts } from "@/features/today/duration";

const MS_PER_HOUR = 3_600_000;

function sumMs(points: TodayTrendPoint[]): number {
  return points.reduce((total, point) => total + point.total_ms, 0);
}

// 大数字照参考稿用一位小数小时（28.6 h）；六格指标带维持两档中文格式。
function formatHoursBig(ms: number): string {
  return (ms / MS_PER_HOUR).toFixed(1);
}

export function TodayStatsBand({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const [days, setDays] = useState<TrendDays>(7);
  const stats = useQuery({
    queryKey: todayKeys.stats,
    queryFn: todayApi.stats,
    enabled: compact,
  });
  // 趋势固定取 30 天序列：7 天档 = 尾部切片，30 天档 = 全量；切档纯前端切片零请求，
  // 「较上周」由同序列前后两段计算（对比仅 7 天档有意义）。
  const trend = useQuery({
    queryKey: todayKeys.trend(30),
    queryFn: () => todayApi.trend(30),
    placeholderData: keepPreviousData,
    enabled: compact,
  });
  const orbit = useQuery({
    queryKey: todayKeys.learningOrbit,
    queryFn: todayApi.learningOrbit,
    enabled: !compact,
    refetchOnMount: "always",
  });

  const snapshot = orbit.data;
  const metrics = compact ? stats.data : snapshot?.stats;
  const isPending = compact
    ? stats.isPending || trend.isPending
    : orbit.isPending;
  const isError = compact ? stats.isError || trend.isError : orbit.isError;
  const points = (compact ? trend.data : snapshot?.trend) ?? [];
  const windowPoints = days === 7 ? points.slice(-7) : points;
  const windowTotalMs = sumMs(windowPoints);
  const comparison = buildWeekComparison(points, days);
  const durationParts =
    windowTotalMs > 0 && windowTotalMs < MS_PER_HOUR
      ? formatLearningDurationParts(windowTotalMs, t)
      : [
          { text: formatHoursBig(windowTotalMs), muted: false },
          { text: t("today.stats.insights.unitH"), muted: true },
        ];

  return (
    <section className={cn("min-w-0", compact && "today-trend-compact")}>
      <div
        aria-label={t("today.stats.title")}
        role="region"
        className="today-panel today-stats p-4"
      >
        <StatsBandHeader
          days={days}
          onDaysChange={setDays}
          comparison={compact ? comparison : undefined}
          total={
            compact && !isPending && !isError
              ? formatHoursBig(windowTotalMs)
              : undefined
          }
        />
        {isPending ? (
          <p
            role="status"
            className="text-body text-muted-foreground mt-6 flex items-center gap-2"
          >
            <Spinner aria-hidden="true" />
            {t("today.stats.loading")}
          </p>
        ) : isError ? (
          <div role="alert" className="border-border mt-6 border-t pt-6">
            <h3 className="text-section font-section text-ink">
              {t("today.stats.errorTitle")}
            </h3>
            <p className="text-body text-muted-foreground mt-2">
              {t("today.stats.errorDescription")}
            </p>
            <Button
              variant="outline"
              className="mt-5"
              onClick={() => {
                if (compact) {
                  void stats.refetch();
                  void trend.refetch();
                } else {
                  void orbit.refetch();
                }
              }}
            >
              {t("today.stats.retry")}
            </Button>
          </div>
        ) : (
          <>
            <div
              className={cn(
                "mt-3 flex min-w-0 gap-3",
                compact
                  ? "flex-col"
                  : "compact:flex-row compact:items-end compact:gap-8 flex-col",
              )}
            >
              {!compact ? (
                <div className="compact:w-32 compact:pb-5 shrink-0">
                  <p className="font-headline text-ink-strong text-stat tabular-nums">
                    {durationParts.map(({ text, muted }) =>
                      muted ? (
                        <span
                          key={text}
                          className="text-label font-label text-muted-foreground"
                        >
                          {" "}
                          {text}
                        </span>
                      ) : (
                        text
                      ),
                    )}
                  </p>
                  {comparison ? (
                    <p className="text-label text-muted-foreground mt-1">
                      {t("today.stats.weekOverWeek")}{" "}
                      <span className="text-ink font-medium">{comparison}</span>
                    </p>
                  ) : null}
                </div>
              ) : null}
              <StatsTrendChart
                bars={compact}
                points={windowPoints}
                showSymbol={days === 7}
                ariaLabel={t("today.stats.trendChartLabel")}
                className={cn(
                  "min-w-0",
                  compact
                    ? "h-36 w-full"
                    : "compact:w-auto compact:flex-1 h-44 w-full",
                )}
              />
            </div>
            {metrics && (
              <Collapsible
                defaultOpen={!compact}
                className="border-border mt-3 border-t pt-2"
              >
                <CollapsibleTrigger className="text-label text-ink-muted flex w-full items-center justify-between gap-2 py-1">
                  {t("today.workspace.metrics")}
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <StatsMetrics stats={metrics} />
                </CollapsibleContent>
              </Collapsible>
            )}
          </>
        )}
      </div>

      {!compact && snapshot && !isError ? (
        <div className="compact:grid-cols-2 mt-4 grid grid-cols-1 gap-3">
          <StatsInsightCard
            title={t("today.stats.insights.radarTitle")}
            empty={snapshot.mastery.length < 3}
          >
            <StatsRadarChart
              ariaLabel={t("today.stats.insights.radarChartLabel")}
              courses={snapshot.mastery}
              className="h-40 w-full"
            />
          </StatsInsightCard>
          <StatsInsightCard
            title={t("today.stats.insights.distributionTitle")}
            empty={!snapshot.duration_distribution.length}
          >
            <StatsDistributionChart
              ariaLabel={t("today.stats.insights.distributionChartLabel")}
              slices={snapshot.duration_distribution}
            />
          </StatsInsightCard>
          <StatsInsightCard
            title={t("today.stats.insights.focusTitle")}
            period={t("today.stats.last30Days")}
            empty={!snapshot.activity_by_hour.some(Boolean)}
          >
            <StatsFocusChart
              ariaLabel={t("today.stats.insights.focusChartLabel")}
              counts={snapshot.activity_by_hour}
              className="h-28 w-full"
            />
          </StatsInsightCard>
          <StatsInsightCard
            title={t("today.stats.insights.progressTitle")}
            empty={
              !snapshot.practice_accuracy.some(
                (point) => point.graded_count > 0,
              )
            }
          >
            <StatsProgressChart
              ariaLabel={t("today.stats.insights.progressChartLabel")}
              points={snapshot.practice_accuracy}
              className="h-28 w-full"
            />
          </StatsInsightCard>
        </div>
      ) : null}
    </section>
  );
}

// 近 7 天 vs 前 7 天（同一 30 天序列切片）：仅 7 天档提供对比；
// 前一周期全 0 时显示绝对增量，两段皆 0 则不显示。
function buildWeekComparison(
  points: TodayTrendPoint[],
  days: TrendDays,
): string | null {
  if (days !== 7 || points.length < 14) return null;
  const currentMs = sumMs(points.slice(-7));
  const previousMs = sumMs(points.slice(-14, -7));
  if (currentMs === 0 && previousMs === 0) return null;
  if (previousMs === 0) return `+${formatHoursBig(currentMs)}`;
  const percent = Math.round(((currentMs - previousMs) / previousMs) * 100);
  if (percent === 0) return "–";
  const arrow = percent > 0 ? "↑" : "↓";
  return `${arrow} ${Math.abs(percent)}%`;
}

type StatsBandHeaderProps = {
  days: TrendDays;
  onDaysChange: (days: TrendDays) => void;
  total?: string;
  comparison?: string | null;
};

function StatsBandHeader({
  days,
  onDaysChange,
  total,
  comparison,
}: StatsBandHeaderProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="today-heading">{t("today.stats.title")}</h2>
        {total !== undefined ? (
          <p className="text-body font-medium tabular-nums">
            {total}{" "}
            <span className="text-label text-ink-muted">
              {t("today.stats.insights.unitH")}
            </span>
          </p>
        ) : null}
        {comparison ? (
          <p className="text-label text-ink-muted">
            {t("today.stats.weekOverWeek")} {comparison}
          </p>
        ) : null}
      </div>
      <Tabs
        value={String(days)}
        onValueChange={(value) => onDaysChange(value === "30" ? 30 : 7)}
      >
        <TabsList>
          <TabsTrigger
            value="7"
            className="data-active:bg-primary data-active:text-primary-foreground after:hidden"
          >
            {t("today.stats.last7Days")}
          </TabsTrigger>
          <TabsTrigger
            value="30"
            className="data-active:bg-primary data-active:text-primary-foreground after:hidden"
          >
            {t("today.stats.last30Days")}
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  );
}
