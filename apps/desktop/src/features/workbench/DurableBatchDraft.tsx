import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useCourseNames } from "@/features/chat/useCourseNames";
import { BatchDraftEditor } from "@/features/workbench/BatchDraftEditor";
import { BatchRepreviewActions } from "@/features/workbench/BatchRepreviewActions";
import {
  batchDraftApi,
  batchDraftKey,
  type BatchContent,
  type BatchDraft,
} from "@/features/workbench/batchDraftApi";
import { useDurableDraft } from "@/features/workbench/useDurableDraft";
import type { DraftApproval } from "@/features/workbench/planDraftApi";

export function DurableBatchDraft({
  proposalId,
  busy,
  onConfirm,
  onReject,
  readOnly = false,
  errorCode,
}: {
  proposalId: string;
  busy: boolean;
  onConfirm: (approval: DraftApproval) => void;
  onReject: () => void;
  readOnly?: boolean;
  errorCode?: string | null;
}) {
  const { t } = useTranslation();
  const courseNames = useCourseNames();
  const { saved, payload, pending, change, retry, reload } = useDurableDraft<
    BatchDraft,
    BatchContent
  >({
    key: batchDraftKey(proposalId),
    scope: `batch-draft:${proposalId}`,
    read: () => batchDraftApi.get(proposalId),
    write: (revision, payload) =>
      batchDraftApi.save(proposalId, revision, payload),
  });
  const refetch = saved.refetch;
  useEffect(() => {
    if (readOnly || errorCode) void refetch();
  }, [readOnly, errorCode, refetch]);
  if (!saved.data || !payload)
    return (
      <div className="flex flex-col gap-2">
        <p role={saved.isError ? "alert" : "status"}>
          {saved.isError ? saved.error.message : t("chat.planDraft.loading")}
        </p>
        {saved.isError ? (
          <Button onClick={() => void saved.refetch()}>
            {t("chat.planDraft.retry")}
          </Button>
        ) : null}
      </div>
    );
  const settled =
    readOnly || ["APPLIED", "REJECTED"].includes(saved.data.proposal_status);
  const stale = [
    "OPERATION_SNAPSHOT_STALE",
    "AGENT_RUN_ALREADY_FINISHED",
    "BATCH_PLAN_REPREVIEW_REQUIRED",
  ].includes(saved.data.error_code ?? "");
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p role="status" className="text-label text-muted-foreground">
        {!settled && pending?.error
          ? t("chat.planDraft.failed")
          : !settled && pending
            ? t("chat.planDraft.saving")
            : t(
                saved.data.approved_revision
                  ? "chat.planDraft.approved"
                  : "chat.planDraft.saved",
                {
                  revision: saved.data.approved_revision ?? saved.data.revision,
                },
              )}
      </p>
      {payload.intent === "EXTEND" ? (
        <p className="text-label text-muted-foreground">
          {t("chat.batchDraft.extensionVersion", {
            id: payload.run_id?.slice(0, 8),
            version: payload.base_plan_version,
          })}
        </p>
      ) : null}
      {saved.data.error_code ? (
        <p role="alert" className="text-label text-destructive">
          {saved.data.error_code === "OPERATION_SNAPSHOT_STALE"
            ? t("chat.batchDraft.stalePreview")
            : t(`errors.${saved.data.error_code}`, saved.data.error_code)}
        </p>
      ) : null}
      <fieldset className="min-w-0" disabled={busy || settled || stale}>
        <BatchDraftEditor
          payload={settled ? saved.data.payload : payload}
          courseNames={courseNames}
          titles={(saved.data.snapshot.items ?? []).map((item) =>
            typeof item.state.title === "string" ? item.state.title : undefined,
          )}
          onChange={change}
          readOnly={settled || stale}
        />
      </fieldset>
      {!settled && pending?.error ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-destructive text-label">
            {pending.error}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={settled}
            onClick={retry}
          >
            {t("chat.planDraft.retry")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void reload()}>
            {t("chat.planDraft.reload")}
          </Button>
        </div>
      ) : null}
      {stale ? (
        <BatchRepreviewActions
          proposalId={proposalId}
          extend={payload.intent === "EXTEND"}
          disabled={busy || Boolean(pending)}
        />
      ) : null}
      {!settled ? (
        <div className="flex flex-wrap gap-2 pt-2">
          <Button
            className="workbench-confirm"
            size="sm"
            disabled={busy || Boolean(pending) || stale}
            onClick={() =>
              onConfirm({
                draft_id: saved.data.id,
                draft_revision: saved.data.revision,
              })
            }
          >
            {t("chat.batchPlan.accept")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || Boolean(pending)}
            onClick={onReject}
          >
            {t("chat.batchPlan.reject")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
