import { useTranslation } from "react-i18next";
import { AgentRunProgress } from "@/features/agent/AgentRunProgress";
import { ChatOperationProposalCard } from "@/features/chat/ChatOperationProposalCard";
import { ChatBatchPlanCard } from "@/features/chat/ChatBatchPlanCard";
import { PlanPhasesPreview } from "@/features/chat/PlanPhasesPreview";
import { Button } from "@/components/ui/button";
import type { WorkbenchItem } from "@/features/workbench/api";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import { WorkbenchGoalView } from "@/features/workbench/WorkbenchGoalView";
import { WorkbenchPlanView } from "@/features/workbench/WorkbenchPlanView";
import { PlanDraftChangeView } from "@/features/workbench/PlanDraftChangeView";

export function WorkbenchItemView({
  item,
  sessionId,
}: {
  item: WorkbenchItem;
  sessionId: string;
}) {
  const { t } = useTranslation();
  const workspace = useWorkbench();
  const pendingPlans =
    item.kind === "generation" && item.goal_id && !item.proposal_id
      ? (workspace?.items.filter(
          (candidate) =>
            candidate.kind === "proposal" &&
            ["OP_PLAN_CONFIRM", "OP_PLAN_REGENERATE"].includes(
              candidate.proposal_type ?? "",
            ) &&
            candidate.goal_id === item.goal_id &&
            ["PENDING", "FAILED"].includes(candidate.status),
        ) ?? [])
      : [];
  switch (item.kind) {
    case "goal":
      return <WorkbenchGoalView item={item} />;
    case "plan":
      return <WorkbenchPlanView item={item} />;
    case "run":
      return <AgentRunProgress runId={item.id} />;
    case "proposal":
      if (
        ["OP_PLAN_DRAFT_UPDATE", "OP_PLAN_DRAFT_REWRITE"].includes(
          item.proposal_type ?? "",
        )
      )
        return (
          <PlanDraftChangeView proposalId={item.id} sessionId={sessionId} />
        );
      return (
        <>
          {item.proposal_type === "OP_BATCH" ? (
            <ChatBatchPlanCard
              sessionId={sessionId}
              proposalId={item.id}
              showRunProgress={false}
            />
          ) : (
            <ChatOperationProposalCard
              sessionId={sessionId}
              proposalId={item.id}
              onSendMessage={
                workspace?.canSend ? workspace.sendMessage : undefined
              }
            />
          )}
          {item.run_id ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => workspace?.openItem(`run:${item.run_id}`)}
            >
              {t("chat.workbench.openRun")}
            </Button>
          ) : null}
        </>
      );
    case "generation":
      return (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-label text-muted-foreground">
              {t("chat.workbench.generationReadonly")}
            </span>
            {pendingPlans.map((proposal, index) => (
              <Button
                key={proposal.id}
                variant="outline"
                size="sm"
                onClick={() => workspace?.openItem(`proposal:${proposal.id}`)}
              >
                {t(
                  pendingPlans.length === 1
                    ? "chat.workbench.openPendingPlan"
                    : "chat.workbench.openPendingPlanNumber",
                  { index: index + 1 },
                )}
              </Button>
            ))}
            {item.proposal_id ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  workspace?.openItem(`proposal:${item.proposal_id}`)
                }
              >
                {t("chat.workbench.openProposal")}
              </Button>
            ) : null}
          </div>
          {item.error_code ? (
            <p role="alert">
              {t(`errors.${item.error_code}`, {
                defaultValue: item.error_code,
              })}
            </p>
          ) : null}
          {item.preview ? (
            <PlanPhasesPreview
              payload={item.preview}
              snapshot={null}
              t={t}
              variant="workbench"
            />
          ) : null}
          {item.run_id ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => workspace?.openItem(`run:${item.run_id}`)}
            >
              {t("chat.workbench.openRun")}
            </Button>
          ) : null}
        </div>
      );
  }
}
