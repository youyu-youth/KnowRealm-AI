import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { PlanDraftEditor } from "@/features/chat/PlanDraftEditor";
import { planDraftItemCount } from "@/features/chat/planDraftItems";
import { PlanPhasesPreview } from "@/features/chat/PlanPhasesPreview";
import type { AgentProposalOut } from "@/features/library/api/library";
import { PlanDraftHistory } from "@/features/workbench/PlanDraftHistory";
import {
  planDraftApi,
  planDraftKey,
  type DraftApproval,
} from "@/features/workbench/planDraftApi";
import { usePlanDraft } from "@/features/workbench/usePlanDraft";
import { DraftQuestionActions } from "@/features/workbench/DraftQuestionActions";

export function DurablePlanDraft({
  proposal,
  busy,
  onConfirm,
  onReject,
  onReplace,
}: {
  proposal: AgentProposalOut;
  busy: boolean;
  onConfirm: (approval: DraftApproval) => void;
  onReject: () => void;
  onReplace?: () => void;
}) {
  const { t } = useTranslation();
  const regenerate = proposal.proposal_type === "OP_PLAN_REGENERATE";
  const client = useQueryClient();
  const { saved, pending, payload, change, retry, reload } = usePlanDraft(
    proposal.id,
  );
  const [error, setError] = useState<string | null>(null);
  const restore = useMutation({
    scope: { id: `plan-draft:${proposal.id}` },
    mutationFn: (revision: number) =>
      planDraftApi.restore(proposal.id, {
        base_revision: saved.data?.revision ?? 0,
        restore_revision: revision,
      }),
    onSuccess: (result) => {
      client.setQueryData(planDraftKey(proposal.id), result);
      setError(null);
    },
    onError: (reason) => setError(reason.message),
  });
  const stale = proposal.error_code === "OPERATION_SNAPSHOT_STALE";
  const settled =
    proposal.status === "APPLIED" || proposal.status === "REJECTED";
  const savedStatus = saved.data?.proposal_status;
  const refetchDraft = saved.refetch;
  useEffect(() => {
    if (savedStatus && savedStatus !== proposal.status) void refetchDraft();
  }, [savedStatus, proposal.status, refetchDraft]);
  if (
    !saved.data ||
    !payload ||
    (settled && saved.data.proposal_status !== proposal.status)
  )
    return (
      <li className="flex flex-col gap-2">
        <p role={saved.isError ? "alert" : "status"}>
          {saved.isError ? saved.error.message : t("chat.planDraft.loading")}
        </p>
        {saved.isError ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void saved.refetch()}
          >
            {t("chat.planDraft.retry")}
          </Button>
        ) : null}
      </li>
    );
  const blocked =
    busy || Boolean(pending) || restore.isPending || settled || stale;
  return (
    <li className="flex min-w-0 flex-col gap-4 py-2">
      <p
        role="status"
        className="text-label text-muted-foreground bg-surface-subtle w-fit max-w-full rounded-md px-2.5 py-1.5 tabular-nums"
      >
        {settled
          ? t(
              proposal.status === "APPLIED"
                ? "chat.planDraft.approved"
                : "chat.planDraft.saved",
              { revision: saved.data.approved_revision ?? saved.data.revision },
            )
          : pending?.error
            ? t("chat.planDraft.failed")
            : pending
              ? t("chat.planDraft.saving")
              : t(
                  proposal.status === "APPLIED"
                    ? "chat.planDraft.approved"
                    : "chat.planDraft.saved",
                  {
                    revision:
                      saved.data.approved_revision ?? saved.data.revision,
                  },
                )}
      </p>
      {regenerate ? (
        <p className="text-label text-muted-foreground">
          {t("chat.operationProposal.planRegenerate.hint")}
        </p>
      ) : null}
      {proposal.error_code ? (
        <p role="alert" className="text-label text-destructive">
          {t(`errors.${proposal.error_code}`, proposal.error_code)}
        </p>
      ) : null}
      {settled || stale ? (
        <PlanPhasesPreview
          payload={saved.data.payload}
          snapshot={proposal.snapshot ?? null}
          lockedBadge={regenerate}
          variant="workbench"
          t={t}
        />
      ) : (
        <fieldset disabled={busy || restore.isPending} className="min-w-0">
          <PlanDraftEditor
            proposalId={proposal.id}
            maxPhases={regenerate ? 16 : 8}
            inheritedLockedIds={saved.data.inherited_locked_item_ids}
            payload={payload}
            snapshot={proposal.snapshot}
            onChange={change}
            t={t}
          />
        </fieldset>
      )}
      {pending?.error ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-label text-destructive">
            {pending.error}
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={retry}
            disabled={settled}
          >
            {t("chat.planDraft.retry")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void reload()}>
            {t("chat.planDraft.reload")}
          </Button>
        </div>
      ) : null}
      {settled && pending ? (
        <p className="text-label text-muted-foreground">
          {t("chat.planDraft.unsavedAfterDecision")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-label text-destructive">
          {error}
        </p>
      ) : null}
      {!settled ? (
        <div className="border-border-subtle flex flex-wrap gap-2 border-t pt-4">
          <Button
            size="sm"
            disabled={blocked || planDraftItemCount(payload) === 0}
            onClick={() =>
              onConfirm({
                draft_id: saved.data.id,
                draft_revision: saved.data.revision,
              })
            }
          >
            {t(
              regenerate
                ? "chat.operationProposal.planRegenerate.accept"
                : "chat.operationProposal.planConfirm.accept",
            )}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || Boolean(pending) || restore.isPending}
            onClick={onReject}
          >
            {t(
              regenerate
                ? "chat.operationProposal.planRegenerate.reject"
                : "chat.operationProposal.planConfirm.reject",
            )}
          </Button>
          {onReplace ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || Boolean(pending) || restore.isPending}
              onClick={onReplace}
            >
              {t("chat.operationProposal.planConfirm.regenerate")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {saved.data.decision_reason ? (
        <p className="text-label text-muted-foreground">
          {t(
            saved.data.decision_reason === "REPLACED"
              ? "chat.planDraft.replaced"
              : "chat.operationProposal.planConfirm.rejected",
          )}
        </p>
      ) : null}
      <DraftQuestionActions
        draft={saved.data}
        payload={payload}
        title={
          typeof proposal.snapshot?.title === "string"
            ? proposal.snapshot.title
            : undefined
        }
      />
      <PlanDraftHistory
        draft={saved.data}
        snapshot={proposal.snapshot ?? null}
        restore={
          settled || stale ? undefined : (revision) => restore.mutate(revision)
        }
        disabled={blocked}
      />
    </li>
  );
}
