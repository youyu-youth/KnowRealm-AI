import { Link } from "@tanstack/react-router";
import { Bot, MessageSquare } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { StatusTag } from "@/components/common/StatusTag";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  useLearningGoals,
  usePlanDetail,
  usePlanVersions,
  type LearningGoal,
  type PlanVersion,
} from "@/features/learningPlan/api/learningPlan";
import { useRecordStudy } from "@/features/learningPlan/api/study";

import { GoalCard } from "./GoalCard";
import { DeletePlanDialog } from "./DeletePlanDialog";
import { PlanBody } from "./PlanBody";
import { QueryError } from "./QueryError";

type LearningPlanTabProps = { courseId: string; focusItemId?: string };

/** 学习计划 Tab（工单 04）：目标卡 + 版本切换 + 阶段分组计划项 + 项级执行面。
 *
 * 读取面与执行面全部走工单 03 已就位的课程嵌套端点；历史版本只读查看（编辑 /
 * 完成 / 跳过仅当前生效版本可用）。完结 / 归档的目标保留只读查看入口（spec
 * 用户故事 16 的追溯要求）：默认仍跟随进行中目标（日常执行面），无进行中目标
 * 时回落最近的历史目标只读展示，并保留"设定新目标"引导。空态两档：完全无目标
 * → 引导对话设定目标（新建目标主路径＝对话，本 Tab 为手动兜底与日常执行面）；
 * 有目标无计划 → 引导对话生成计划草案。 */
export function LearningPlanTab({
  courseId,
  focusItemId,
}: LearningPlanTabProps) {
  const { t } = useTranslation();
  const goals = useLearningGoals(courseId);
  const focused = useRecordStudy(focusItemId);
  const focus = focused.data?.course_id === courseId ? focused.data : undefined;
  // null = 跟随默认目标（进行中优先）；显式选择后固定该目标。
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);

  if (goals.isPending) {
    return (
      <p
        role="status"
        className="text-body text-ink-muted flex items-center gap-2"
      >
        <Spinner aria-hidden="true" />
        {t("learningPlan.loading")}
      </p>
    );
  }
  if (goals.isError) {
    return (
      <QueryError
        title={t("learningPlan.errorTitle")}
        description={t("learningPlan.errorDescription")}
        retryLabel={t("learningPlan.retry")}
        onRetry={() => void goals.refetch()}
      />
    );
  }

  const activeGoal = goals.data?.find((goal) => goal.status === "ACTIVE");
  // 后端按"进行中在前、其余更新时间倒序"返回：首个非 ACTIVE 即最近的历史
  // 目标，作为无进行中目标时的只读回落。
  const fallbackGoal = goals.data?.find((goal) => goal.status !== "ACTIVE");
  const currentGoal =
    goals.data?.find((goal) => goal.id === selectedGoalId) ??
    goals.data?.find((goal) => goal.id === focus?.goal_id) ??
    activeGoal ??
    fallbackGoal;

  if (!currentGoal) {
    return (
      <GuideCard
        title={t("learningPlan.emptyGoal.title")}
        description={t("learningPlan.emptyGoal.description")}
        action={t("learningPlan.emptyGoal.cta")}
      />
    );
  }
  return (
    <div className="grid gap-6">
      {(goals.data?.length ?? 0) > 1 ? (
        <div className="flex justify-end">
          <Select
            items={(goals.data ?? []).map((goal) => goalLabel(goal, t))}
            value={currentGoal.id}
            onValueChange={(value) => setSelectedGoalId(String(value))}
          >
            <SelectTrigger
              size="sm"
              className="min-w-44"
              aria-label={t("learningPlan.goalSelect.label")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(goals.data ?? []).map((goal) => (
                <SelectItem key={goal.id} value={goal.id}>
                  {goalLabel(goal, t).label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      {/* key 重挂载：切换目标后版本选择状态随目标重置（各目标版本互不相干）。 */}
      <GoalWorkspace
        key={currentGoal.id}
        courseId={courseId}
        goal={currentGoal}
        focusedPlanId={focus?.plan_id}
        focusItemId={focusItemId}
      />
      {activeGoal == null ? (
        <GuideCard
          title={t("learningPlan.emptyGoal.title")}
          description={t("learningPlan.emptyGoal.description")}
          action={t("learningPlan.emptyGoal.cta")}
        />
      ) : null}
    </div>
  );
}

function GoalWorkspace({
  courseId,
  goal,
  focusedPlanId,
  focusItemId,
}: {
  courseId: string;
  goal: LearningGoal;
  focusedPlanId?: string;
  focusItemId?: string;
}) {
  const { t } = useTranslation();
  const versions = usePlanVersions(courseId, goal.id);
  // null = 跟随生效版本（默认视图）；切换后显式选中历史版本（只读）。
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [deletingPlan, setDeletingPlan] = useState<PlanVersion | null>(null);

  const activeVersion = versions.data?.find(
    (version) => version.status === "ACTIVE",
  );
  const currentVersion =
    versions.data?.find((version) => version.id === selectedPlanId) ??
    versions.data?.find((version) => version.id === focusedPlanId) ??
    activeVersion ??
    versions.data?.[0];
  const currentPlanId = currentVersion?.id ?? null;
  const plan = usePlanDetail(courseId, currentPlanId);

  if (versions.isError) {
    return (
      <QueryError
        title={t("learningPlan.errorTitle")}
        description={t("learningPlan.errorDescription")}
        retryLabel={t("learningPlan.retry")}
        onRetry={() => void versions.refetch()}
      />
    );
  }
  if (versions.isPending) {
    return (
      <>
        <GoalCard goal={goal} progress={null} />
        <p
          role="status"
          className="text-body text-ink-muted mt-6 flex items-center gap-2"
        >
          <Spinner aria-hidden="true" />
          {t("learningPlan.loading")}
        </p>
      </>
    );
  }
  if (!versions.data || versions.data.length === 0) {
    return (
      <>
        <GoalCard goal={goal} progress={null} />
        <GuideCard
          title={t("learningPlan.emptyPlan.title")}
          description={t("learningPlan.emptyPlan.description")}
          action={t("learningPlan.emptyPlan.cta")}
          className="mt-6"
        />
      </>
    );
  }

  const items = plan.data?.items;
  const done = items?.filter((item) => item.status === "DONE").length;
  const isCurrent = plan.data?.status === "ACTIVE";
  // 历史版本只读；完结 / 归档目标的执行面整体只读（其计划不再催办，今日
  // 待学同口径排除非 ACTIVE 目标）。
  const editable = goal.status === "ACTIVE" && isCurrent !== false;

  return (
    <div className="grid gap-6">
      <GoalCard
        goal={goal}
        progress={
          items != null && done != null ? { done, total: items.length } : null
        }
      />
      <section
        aria-label={t("learningPlan.version.sectionLabel")}
        className="bg-surface-raised border-border-subtle rounded-md border"
      >
        <div className="border-border-subtle flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-section font-section text-ink-strong">
              {t("learningPlan.version.sectionTitle")}
            </h2>
            {isCurrent === false ? (
              <StatusTag>{t("learningPlan.version.readonly")}</StatusTag>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              items={versions.data.map((version) => versionLabel(version, t))}
              value={currentPlanId ?? undefined}
              onValueChange={(value) => setSelectedPlanId(String(value))}
            >
              <SelectTrigger
                size="sm"
                className="min-w-44"
                aria-label={t("learningPlan.version.selectLabel")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {versions.data.map((version) => (
                  <SelectItem key={version.id} value={version.id}>
                    {versionLabel(version, t).label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="sm"
              disabled={!currentVersion}
              onClick={() => setDeletingPlan(currentVersion ?? null)}
            >
              {t("learningPlan.delete.action")}
            </Button>
          </div>
        </div>
        <PlanBody
          dailyBudget={goal.daily_minutes ?? 120}
          courseId={courseId}
          isPending={plan.isPending}
          isError={plan.isError}
          onRetry={() => void plan.refetch()}
          plan={plan.data}
          editable={editable}
          focusItemId={focusItemId}
        />
      </section>
      {deletingPlan ? (
        <DeletePlanDialog
          courseId={courseId}
          goalTitle={goal.title}
          plan={deletingPlan}
          onClose={() => setDeletingPlan(null)}
        />
      ) : null}
    </div>
  );
}

function GuideCard({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description: string;
  action: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <section
      className={`bg-surface-raised border-border-subtle rounded-md border px-5 py-10 text-center ${className ?? ""}`}
    >
      <MessageSquare
        aria-hidden="true"
        className="text-ink-muted mx-auto size-6"
      />
      <h2 className="text-section font-section text-ink-strong mt-3">
        {title}
      </h2>
      <p className="text-body text-ink-muted max-w-reading mx-auto mt-2">
        {description}
      </p>
      <Link to="/chat" className={buttonVariants({ className: "mt-6" })}>
        <Bot aria-hidden="true" className="size-4" />
        {action}
      </Link>
      <p className="text-label text-ink-faint mt-3">
        {t("learningPlan.guide.chatHint")}
      </p>
    </section>
  );
}

/** 版本选项文案（Select items 与 SelectItem 共用一份，防两处改漏）。 */
function versionLabel(
  version: PlanVersion,
  t: (key: string, options?: Record<string, unknown>) => string,
): { value: string; label: string } {
  return {
    value: version.id,
    label:
      version.status === "ACTIVE"
        ? t("learningPlan.version.activeOption", {
            version: version.plan_version,
          })
        : t("learningPlan.version.historyOption", {
            version: version.plan_version,
          }),
  };
}

/** 目标选项文案（目标切换 Select 两处共用一份，versionLabel 同式）。 */
function goalLabel(
  goal: LearningGoal,
  t: (key: string, options?: Record<string, unknown>) => string,
): { value: string; label: string } {
  return {
    value: goal.id,
    label:
      goal.status === "ACTIVE"
        ? t("learningPlan.goalSelect.activeOption", { title: goal.title })
        : t("learningPlan.goalSelect.historyOption", { title: goal.title }),
  };
}
