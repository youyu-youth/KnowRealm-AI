import type { components } from "@knowrealm/api-types";
import { useTranslation } from "react-i18next";

import { StatusTag } from "@/components/common/StatusTag";
import { type LearningGoal } from "@/features/learningPlan/api/learningPlan";

type GoalStatus = components["schemas"]["GoalStatus"];

// 目标状态徽章文案（GoalCard 展示与生成枚举联动，planItemTypes 同式）。
const GOAL_STATUS_LABEL_KEYS: Record<GoalStatus, string> = {
  ACTIVE: "learningPlan.goalCard.activeGoal",
  COMPLETED: "learningPlan.goalCard.completedGoal",
  ARCHIVED: "learningPlan.goalCard.archivedGoal",
};

export function GoalCard({
  goal,
  progress,
}: {
  goal: LearningGoal;
  progress: { done: number; total: number } | null;
}) {
  const { t, i18n } = useTranslation();
  const deadline = goal.target_date
    ? new Intl.DateTimeFormat(i18n.resolvedLanguage, {
        year: "numeric",
        month: "long",
        day: "numeric",
      }).format(new Date(`${goal.target_date}T00:00:00`))
    : null;
  return (
    <section
      aria-label={t("learningPlan.goalCard.label")}
      className="bg-surface-raised border-border-subtle rounded-md border px-5 py-4 in-[.workbench-sheet]:border-0 in-[.workbench-sheet]:p-0"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <StatusTag>
              {t(`learningPlan.goalType.${goal.goal_type}`)}
            </StatusTag>
            <span className="text-label text-ink-muted">
              {t(GOAL_STATUS_LABEL_KEYS[goal.status])}
            </span>
          </div>
          <h2 className="text-section font-section text-ink-strong in-[.workbench-sheet]:font-course-display mt-2 in-[.workbench-sheet]:text-xl">
            {goal.title}
          </h2>
        </div>
        <dl className="text-label text-ink-muted grid grid-cols-1 gap-x-8 gap-y-1 in-[.workbench-sheet]:grid-cols-1 sm:grid-cols-3 @sm:in-[.workbench-sheet]:grid-cols-3">
          <div>
            <dt className="text-ink-faint">
              {t("learningPlan.goalCard.deadline")}
            </dt>
            <dd className="text-ink-strong mt-0.5">
              {deadline ?? t("learningPlan.goalCard.unset")}
            </dd>
          </div>
          <div>
            <dt className="text-ink-faint">
              {t("learningPlan.goalCard.dailyMinutes")}
            </dt>
            <dd className="text-ink-strong mt-0.5">
              {goal.daily_minutes != null
                ? t("learningPlan.goalCard.dailyMinutesValue", {
                    minutes: goal.daily_minutes,
                  })
                : t("learningPlan.goalCard.unset")}
            </dd>
          </div>
          <div>
            <dt className="text-ink-faint">
              {t("learningPlan.goalCard.progress")}
            </dt>
            <dd className="text-ink-strong mt-0.5">
              {progress
                ? t("learningPlan.goalCard.progressValue", {
                    done: progress.done,
                    total: progress.total,
                  })
                : t("learningPlan.goalCard.progressEmpty")}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
