import { useAppearanceSnapshot } from "@/hooks/useAppearanceSnapshot";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";

import { BaseChart } from "@/charts/BaseChart";
import { chartPalette, darkTooltipStyle, hexWithAlpha } from "@/charts/token";

function buildFocusOption(counts: number[], t: TFunction) {
  const palette = chartPalette();

  return {
    grid: { left: 8, right: 8, top: 12, bottom: 0 },
    tooltip: {
      trigger: "axis",
      ...darkTooltipStyle(),
      valueFormatter: (value: unknown) =>
        t("today.stats.insights.activityCount", { count: Number(value) }),
    },
    xAxis: {
      type: "category",
      data: counts.map((_, hour) => `${hour}:00`),
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: palette.border } },
      axisLabel: {
        color: palette.mutedForeground,
        interval: (index: number) => index % 6 === 0,
      },
    },
    yAxis: { type: "value", show: false, minInterval: 1 },
    series: [
      {
        type: "line",
        data: counts,
        showSymbol: false,
        lineStyle: { width: 1.5, color: palette.foreground },
        areaStyle: palette.foreground
          ? {
              color: {
                type: "linear",
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: hexWithAlpha(palette.foreground, "4D") },
                  { offset: 1, color: hexWithAlpha(palette.foreground, "0D") },
                ],
              },
            }
          : undefined,
      },
    ],
  };
}

type StatsFocusChartProps = {
  ariaLabel: string;
  counts: number[];
  className?: string;
};

export function StatsFocusChart({
  ariaLabel,
  counts,
  className,
}: StatsFocusChartProps) {
  const { t } = useTranslation();
  useAppearanceSnapshot();
  const option = buildFocusOption(counts, t);
  return (
    <BaseChart option={option} ariaLabel={ariaLabel} className={className} />
  );
}
