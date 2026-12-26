import { useAppearanceSnapshot } from "@/hooks/useAppearanceSnapshot";
import { useTranslation } from "react-i18next";

import { BaseChart } from "@/charts/BaseChart";
import { chartPalette, darkTooltipStyle } from "@/charts/token";
import type { LearningOrbit } from "@/features/today/api/today";
import { formatLearningDurationText } from "@/features/today/duration";

type StatsDistributionChartProps = {
  ariaLabel: string;
  slices: LearningOrbit["duration_distribution"];
};

export function StatsDistributionChart({
  ariaLabel,
  slices,
}: StatsDistributionChartProps) {
  const { t, i18n } = useTranslation();
  useAppearanceSnapshot();
  const palette = chartPalette();
  const colors = [
    palette.primary,
    palette.foreground,
    palette.neutralForeground,
    palette.mutedForeground,
    palette.faintForeground,
    palette.borderStrong,
    palette.mutedForeground,
  ];
  const totalMs = slices.reduce((total, slice) => total + slice.total_ms, 0);
  const percent = new Intl.NumberFormat(i18n.resolvedLanguage, {
    style: "percent",
  });
  const chartSlices = slices.map((slice, index) => ({
    id: slice.course_id ?? slice.kind,
    name:
      slice.course_name ??
      t(
        slice.kind === "unassigned"
          ? "today.stats.insights.unassigned"
          : "today.stats.insights.other",
      ),
    value: slice.total_ms,
    itemStyle: { color: colors[index] },
  }));
  const option = {
    tooltip: {
      trigger: "item",
      ...darkTooltipStyle(),
      valueFormatter: (value: unknown) =>
        formatLearningDurationText(Number(value), t),
    },
    series: [
      {
        type: "pie",
        radius: ["64%", "88%"],
        center: ["50%", "50%"],
        label: { show: false },
        labelLine: { show: false },
        // 静态色面：hover 不缩放不位移，仅出 tooltip（DESIGN 禁悬浮动画）。
        emphasis: { scale: false },
        itemStyle: { borderColor: palette.card, borderWidth: 2 },
        data: chartSlices,
      },
    ],
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-4">
      <div className="relative size-36 shrink-0">
        <BaseChart
          option={option}
          ariaLabel={ariaLabel}
          className="size-full"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
        >
          <p className="text-body text-ink-strong max-w-24 text-center font-medium tabular-nums">
            {formatLearningDurationText(totalMs, t)}
          </p>
          <p className="text-label text-muted-foreground mt-0.5 max-w-24 text-center">
            {t("today.stats.insights.distributionTotal")}
          </p>
        </div>
      </div>
      <ul
        aria-label={t("today.stats.insights.legendLabel")}
        className="flex max-w-64 min-w-24 flex-1 flex-col gap-1.5"
      >
        {chartSlices.map((slice) => (
          <li
            key={slice.id}
            className="text-label text-muted-foreground flex min-w-0 items-center gap-1.5"
          >
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: slice.itemStyle.color }}
            />
            <span className="min-w-0 truncate" title={slice.name}>
              {slice.name}
            </span>
            <span className="ml-auto tabular-nums">
              {percent.format(slice.value / totalMs)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
