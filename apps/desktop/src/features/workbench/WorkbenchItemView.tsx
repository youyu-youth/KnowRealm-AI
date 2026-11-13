import { DocumentEditor } from "@/features/documents/DocumentEditor";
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
import { DocumentChangeView } from "@/features/documents/DocumentChangeView";
import { documentChangeTypes } from "@/features/documents/api";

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
    case "document":
      return <DocumentEditor documentId={item.id} />;
    case "goal":
      return <WorkbenchGoalView item={item} />;
    case "plan":
      return <WorkbenchPlanView item={item} />;
    case "run":
      return <AgentRunProgress runId={item.id} />;
    case "proposal":
      if (documentChangeTypes.has(item.proposal_type ?? ""))
        return (
          <DocumentChangeView proposalId={item.id} sessionId={sessionId} />
        );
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
          {item.status === "FAILED" &&
          !item.run_id &&
          item.retry_generation_id ? (
            <Button
              variant="outline"
              size="sm"
              disabled={!workspace?.canSend}
              onClick={() =>
                workspace?.sendMessage(
                  t("chat.workbench.retryGenerationMessage", {
                    generationId: item.retry_generation_id,
                  }),
                )
              }
            >
              {t("chat.workbench.retryGeneration")}
            </Button>
          ) : null}
        </div>
      );
  }
}
