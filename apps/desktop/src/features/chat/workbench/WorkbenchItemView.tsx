import { useTranslation } from "react-i18next";
import { AgentRunProgress } from "@/features/agent/AgentRunProgress";
import { ChatOperationProposalCard } from "@/features/chat/ChatOperationProposalCard";
import { ChatBatchPlanCard } from "@/features/chat/ChatBatchPlanCard";
import { PlanPhasesPreview } from "@/features/chat/PlanPhasesPreview";
import { Button } from "@/components/ui/button";
import type { WorkbenchItem } from "@/features/chat/workbench/api";
import { useWorkbench } from "@/features/chat/workbench/WorkbenchContext";
import { WorkbenchGoalView } from "@/features/chat/workbench/WorkbenchGoalView";
import { WorkbenchPlanView } from "@/features/chat/workbench/WorkbenchPlanView";

export function WorkbenchItemView({
  item,
  sessionId,
}: {
  item: WorkbenchItem;
  sessionId: string;
}) {
  const { t } = useTranslation();
  const workspace = useWorkbench();
  switch (item.kind) {
    case "goal":
      return <WorkbenchGoalView item={item} />;
    case "plan":
      return <WorkbenchPlanView item={item} />;
    case "run":
      return <AgentRunProgress runId={item.id} />;
    case "proposal":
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
          {item.error_code ? (
            <p role="alert">
              {t(`errors.${item.error_code}`, {
                defaultValue: item.error_code,
              })}
            </p>
          ) : null}
          {item.preview ? (
            <PlanPhasesPreview payload={item.preview} snapshot={null} t={t} />
          ) : null}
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
