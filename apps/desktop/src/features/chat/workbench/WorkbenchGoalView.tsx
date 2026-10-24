import { useTranslation } from "react-i18next";
import {
  useLearningGoals,
  usePlanDetail,
  usePlanVersions,
} from "@/features/learningPlan/api/learningPlan";
import { GoalCard } from "@/features/learningPlan/components/GoalCard";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { WorkbenchItem } from "@/features/chat/workbench/api";
import { useWorkbench } from "@/features/chat/workbench/WorkbenchContext";

export function WorkbenchGoalView({ item }: { item: WorkbenchItem }) {
  const { t } = useTranslation();
  const workspace = useWorkbench();
  const goals = useLearningGoals(item.course_id ?? "");
  const versions = usePlanVersions(item.course_id ?? "", item.id);
  const activeVersion = versions.data?.find(
    (version) => version.status === "ACTIVE",
  );
  const plan = usePlanDetail(item.course_id ?? "", activeVersion?.id ?? null);
  if (goals.isPending) return <Spinner aria-label={t("chat.loading")} />;
  if (goals.isError) return <p role="alert">{goals.error.message}</p>;
  const goal = goals.data.find((goal) => goal.id === item.id);
  if (!goal) return <p role="status">{t("chat.workbench.unavailable")}</p>;
  if (versions.isError) return <p role="alert">{versions.error.message}</p>;
  if (activeVersion && plan.isError)
    return <p role="alert">{plan.error.message}</p>;
  if (versions.isPending || (activeVersion && plan.isPending))
    return <Spinner aria-label={t("chat.loading")} />;
  const items = plan.data?.items;
  return (
    <div className="grid gap-3">
      <GoalCard
        goal={goal}
        progress={
          items
            ? {
                done: items.filter((item) => item.status === "DONE").length,
                total: items.length,
              }
            : null
        }
      />
      <div className="flex flex-wrap gap-2">
        {versions.data?.map((version) => (
          <Button
            key={version.id}
            size="sm"
            variant="outline"
            onClick={() => workspace?.openItem(`plan:${version.id}`)}
          >
            {t("chat.workbench.versionTitle", {
              title: t("chat.workbench.kind.plan"),
              version: version.plan_version,
            })}
          </Button>
        ))}
      </div>
    </div>
  );
}
