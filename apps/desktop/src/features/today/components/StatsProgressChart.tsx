import { BaseChart } from "@/charts/BaseChart";
import { chartPalette, darkTooltipStyle } from "@/charts/token";
import type { LearningOrbit } from "@/features/today/api/today";
import { useAppearanceSnapshot } from "@/hooks/useAppearanceSnapshot";

type StatsProgressChartProps = {
  ariaLabel: string;
  points: LearningOrbit["practice_accuracy"];
  className?: string;
};

export function StatsProgressChart({
  ariaLabel,
  points,
  className,
}: StatsProgressChartProps) {
  useAppearanceSnapshot();
  const palette = chartPalette();
  const option = {
    grid: { left: 36, right: 18, top: 12, bottom: 22 },
    tooltip: {
      trigger: "axis",
      ...darkTooltipStyle(),
      valueFormatter: (value: unknown) =>
        typeof value === "number" ? `${value}%` : "—",
    },
    xAxis: {
      type: "category",
      data: points.map((point) => point.date),
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: palette.border } },
      axisLabel: {
        color: palette.mutedForeground,
        hideOverlap: true,
        formatter: (value: string) => value.slice(5).replace("-", "/"),
      },
    },
    yAxis: {
      type: "value",
      min: 0,
      max: 100,
      interval: 50,
      axisLabel: { color: palette.mutedForeground, formatter: "{value}%" },
      splitLine: { lineStyle: { color: palette.border } },
    },
    series: [
      {
        type: "line",
        name: ariaLabel,
        data: points.map((point) =>
          point.accuracy === null ? null : Math.round(point.accuracy * 100),
        ),
        connectNulls: false,
        showSymbol: true,
        symbolSize: 5,
        lineStyle: { width: 1.5, color: palette.primary },
        itemStyle: { color: palette.primary },
      },
    ],
  };

  return (
    <BaseChart option={option} ariaLabel={ariaLabel} className={className} />
  );
}
