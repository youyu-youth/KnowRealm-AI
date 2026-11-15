import { useTranslation } from "react-i18next";
import { CalendarDays, Clock3, ListChecks } from "lucide-react";
import {
  useLearningGoals,
  usePlanDetail,
} from "@/features/learningPlan/api/learningPlan";
import { PlanBody } from "@/features/learningPlan/components/PlanBody";
import type { WorkbenchItem } from "@/features/workbench/api";

export function WorkbenchPlanView({ item }: { item: WorkbenchItem }) {
  const { t } = useTranslation();
  const plan = usePlanDetail(item.course_id ?? "", item.id);
  const goals = useLearningGoals(item.course_id ?? "");
  if (goals.isError) return <p role="alert">{goals.error.message}</p>;
  const detail = plan.data;
  const done =
    detail?.items.filter((entry) => entry.status === "DONE").length ?? 0;
  const dates = detail?.items.map((entry) => entry.scheduled_date).sort() ?? [];
  const firstDate = dates[0];
  const lastDate = dates[dates.length - 1];
  return (
    <section aria-label={t("chat.workbench.kind.plan")}>
      {!plan.isError && detail && detail.items.length > 0 ? (
        <div className="border-border-subtle flex flex-col gap-2.5 border-b pb-3.5">
          <div className="text-label text-ink-muted flex flex-wrap items-center gap-x-4 gap-y-1.5 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <ListChecks
                className="text-workbench-accent size-3.5"
                aria-hidden="true"
              />
              {t("chat.workbench.planCompleted", {
                done,
                total: detail.items.length,
              })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock3
                className="text-workbench-accent size-3.5"
                aria-hidden="true"
              />
              {t("chat.operationProposal.planFields.minutesValue", {
                count: detail.items.reduce<number>(
                  (total, entry) => total + (entry.estimated_minutes ?? 0),
                  0,
                ),
              })}
            </span>
            {firstDate ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays
                  className="text-workbench-accent size-3.5"
                  aria-hidden="true"
                />
                <time dateTime={firstDate}>{firstDate}</time>
                {lastDate && lastDate !== firstDate ? (
                  <>
                    <span>–</span>
                    <time dateTime={lastDate}>{lastDate}</time>
                  </>
                ) : null}
              </span>
            ) : null}
          </div>
          <progress
            max={detail.items.length}
            value={done}
            aria-label={t("chat.workbench.planProgress")}
            className="bg-workbench-accent-soft [&::-webkit-progress-bar]:bg-workbench-accent-soft [&::-webkit-progress-value]:bg-workbench-accent h-1.5 w-full appearance-none overflow-hidden rounded-full"
          />
        </div>
      ) : null}
      <PlanBody
        workbench
        dailyBudget={
          goals.data?.find((goal) => goal.id === item.goal_id)?.daily_minutes ??
          120
        }
        courseId={item.course_id ?? ""}
        plan={plan.data}
        isPending={plan.isPending}
        isError={plan.isError}
        onRetry={() => void plan.refetch()}
        editable={
          plan.data?.status === "ACTIVE" &&
          goals.data?.some(
            (goal) => goal.id === item.goal_id && goal.status === "ACTIVE",
          ) === true
        }
      />
    </section>
  );
}
