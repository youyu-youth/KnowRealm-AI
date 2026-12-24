import { BaseChart } from "@/charts/BaseChart";
import { chartPalette, darkTooltipStyle } from "@/charts/token";
import type { LearningOrbit } from "@/features/today/api/today";
import { useAppearanceSnapshot } from "@/hooks/useAppearanceSnapshot";

type StatsRadarChartProps = {
  ariaLabel: string;
  courses: LearningOrbit["mastery"];
  className?: string;
};

export function StatsRadarChart({
  ariaLabel,
  courses,
  className,
}: StatsRadarChartProps) {
  useAppearanceSnapshot();
  const palette = chartPalette();
  const option = {
    tooltip: {
      trigger: "item",
      ...darkTooltipStyle(),
      valueFormatter: (value: unknown) => `${Math.round(Number(value))}%`,
    },
    radar: {
      indicator: courses.map((course) => ({
        name: course.course_name,
        max: 100,
      })),
      radius: "62%",
      center: ["50%", "52%"],
      axisName: {
        color: palette.mutedForeground,
        width: 82,
        overflow: "truncate",
      },
      axisLine: { lineStyle: { color: palette.border } },
      splitLine: { lineStyle: { color: palette.border } },
      splitArea: { show: false },
    },
    series: [
      {
        type: "radar",
        data: [
          {
            name: ariaLabel,
            value: courses.map((course) => course.score * 100),
          },
        ],
        lineStyle: { width: 1.5, color: palette.foreground },
        itemStyle: { color: palette.foreground },
        areaStyle: { color: palette.foreground, opacity: 0.14 },
        symbolSize: 4,
      },
    ],
  };

  return (
    <BaseChart option={option} ariaLabel={ariaLabel} className={className} />
  );
}
