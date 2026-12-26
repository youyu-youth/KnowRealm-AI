import { BookOpenText, CalendarClock, FileText, Layers3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatusTag } from "@/components/common/StatusTag";
import type { Course } from "@/features/courses/api/types";
import { CourseAvatar } from "@/features/courses/components/CourseCard";
import { SpacesActivityList } from "@/features/courses/components/SpacesActivityList";
import { formatCourseMoment } from "@/features/courses/spacesDateFormat";
import {
  activityDate,
  mockRecentCourses,
  mockSpacesOverview,
  type SpacesCourseInsight,
} from "@/features/courses/spacesInsights";

const statItems = [
  {
    key: "courseCount",
    icon: BookOpenText,
  },
  {
    key: "knowledgePointCount",
    icon: Layers3,
  },
  {
    key: "recordCount",
    icon: FileText,
  },
  {
    key: "activeThisWeek",
    icon: CalendarClock,
  },
] as const;

export function ProfileSpacesInsights({ courses }: { courses: Course[] }) {
  const { t, i18n } = useTranslation();
  const overview = mockSpacesOverview(courses);
  const recent = mockRecentCourses(courses);

  return (
    <div className="view-switch-enter @container">
      <section className="border-border-subtle border-b pb-6">
        <InsightHeading title={t("spaces.insights.stats.title")} />
        <dl className="mt-4 grid grid-cols-2 gap-5 @2xl:grid-cols-4">
          {statItems.map(({ key, icon: Icon }) => (
            <div key={key}>
              <dt className="text-body-dense text-ink-muted flex items-center gap-2">
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {t(`spaces.insights.stats.${key}`)}
              </dt>
              <dd className="text-headline font-headline text-ink-strong mt-1 tabular-nums">
                {overview[key].toLocaleString(i18n.resolvedLanguage)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="divide-border-subtle grid divide-y @2xl:mt-6 @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0">
        <section className="min-w-0 py-5 @2xl:py-0 @2xl:pr-6">
          <InsightHeading title={t("spaces.insights.recent.title")} />
          {recent.length > 0 ? (
            <ol className="mt-3 grid gap-3">
              {recent.map((insight, index) => (
                <RecentCourseRow
                  key={insight.course.id}
                  insight={insight}
                  index={index + 1}
                />
              ))}
            </ol>
          ) : (
            <p className="text-label text-ink-muted mt-3">
              {t("spaces.insights.recent.empty")}
            </p>
          )}
        </section>
        <section className="min-w-0 pt-5 @2xl:pt-0 @2xl:pl-6">
          <InsightHeading title={t("spaces.insights.activity.title")} />
          <SpacesActivityList courses={courses} />
        </section>
      </div>
    </div>
  );
}

function InsightHeading({ title }: { title: string }) {
  const { t } = useTranslation();
  return (
    <header className="flex flex-wrap items-center gap-2">
      <h2 className="text-profile-section font-section text-ink-strong">
        {title}
      </h2>
      <StatusTag>{t("spaces.insights.sample")}</StatusTag>
    </header>
  );
}

function RecentCourseRow({
  insight,
  index,
}: {
  insight: SpacesCourseInsight;
  index: number;
}) {
  const { t, i18n } = useTranslation();
  const time = formatCourseMoment(
    activityDate(
      insight.lastActiveDaysAgo,
      insight.lastActiveHour,
      insight.lastActiveMinute,
    ),
    t("spaces.time.yesterdayAt"),
    i18n.resolvedLanguage ?? "zh-CN",
  );
  return (
    <li className="flex min-w-0 items-center gap-2.5">
      <span className="text-label text-ink-muted w-3 shrink-0 tabular-nums">
        {index}
      </span>
      <CourseAvatar context={insight.course.learning_context} size="sm" />
      <div className="min-w-0 flex-1">
        <p
          className="text-body-dense text-ink-strong truncate font-medium"
          title={insight.course.name}
        >
          {insight.course.name}
        </p>
        <p className="text-label text-ink-muted mt-0.5 flex flex-wrap gap-x-3">
          <span className="tabular-nums">{time}</span>
          {t(`spaces.insights.recent.${insight.activityKind}`, {
            count: insight.activityAmount,
          })}
        </p>
      </div>
    </li>
  );
}
