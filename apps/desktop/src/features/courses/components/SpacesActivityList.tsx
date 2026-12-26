import { useTranslation } from "react-i18next";
import type { Course } from "@/features/courses/api/types";
import { formatCourseMoment } from "@/features/courses/spacesDateFormat";
import {
  activityDate,
  mockActivities,
} from "@/features/courses/spacesInsights";

export function SpacesActivityList({
  courses,
  limit,
}: {
  courses: Course[];
  limit?: number;
}) {
  const { t, i18n } = useTranslation();
  const activities = mockActivities(courses, limit);

  if (!activities.length) {
    return (
      <p className="text-label text-ink-muted mt-3">
        {t("spaces.insights.activity.empty")}
      </p>
    );
  }

  return (
    <ol className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2">
      {activities.map((activity) => (
        <li
          key={activity.id}
          className="col-span-full grid grid-cols-subgrid items-baseline"
        >
          <span className="text-label text-ink-muted whitespace-nowrap tabular-nums">
            {formatCourseMoment(
              activityDate(activity.daysAgo, activity.hour, activity.minute),
              t("spaces.time.yesterdayAt"),
              i18n.resolvedLanguage ?? "zh-CN",
            )}
          </span>
          <span className="text-body-dense text-ink min-w-0 wrap-anywhere">
            {t(`spaces.insights.activity.${activity.kind}`, {
              course: activity.course.name,
              count: activity.amount,
            })}
          </span>
        </li>
      ))}
    </ol>
  );
}
