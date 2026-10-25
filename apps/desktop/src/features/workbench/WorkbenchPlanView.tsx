import { useTranslation } from "react-i18next";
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
  return (
    <section aria-label={t("chat.workbench.kind.plan")}>
      <PlanBody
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
