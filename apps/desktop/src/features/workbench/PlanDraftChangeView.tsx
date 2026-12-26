import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PlanPhasesPreview } from "@/features/chat/PlanPhasesPreview";
import { libraryApi } from "@/features/library/api/library";
import { libraryKeys } from "@/features/library/api/keys";
import { agentKeys } from "@/features/agent/api/authMode";
import { workbenchKey } from "@/features/workbench/api";
import {
  planDraftApi,
  planDraftChangeKey,
  planDraftKey,
} from "@/features/workbench/planDraftApi";
import { apiErrorMessage } from "@/services/http/apiErrorMessage";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";

export function PlanDraftChangeView({
  proposalId,
  sessionId,
}: {
  proposalId: string;
  sessionId: string;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const workspace = useWorkbench();
  const queryKey = planDraftChangeKey(proposalId, sessionId);
  const suggestion = useQuery({
    queryKey,
    queryFn: () => planDraftApi.change(proposalId, sessionId),
    staleTime: 0,
    refetchInterval: 3000,
  });
  const current = suggestion.data?.current;
  const referenceProposalId = current?.proposal_id;
  const references = useQuery({
    queryKey: ["plan-draft-references", referenceProposalId, ""],
    queryFn: referenceProposalId
      ? () => planDraftApi.references(referenceProposalId, "")
      : skipToken,
  });
  const targetKey = planDraftKey(current?.proposal_id ?? "");
  const unsaved = useQuery<unknown>({
    queryKey: [...targetKey, "unsaved"],
    queryFn: skipToken,
  });
  const decide = useMutation({
    scope: { id: `plan-draft:${current?.proposal_id ?? proposalId}` },
    mutationFn: (accept: boolean) =>
      accept
        ? libraryApi.confirmProposal(proposalId, undefined)
        : libraryApi.rejectProposal(proposalId),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: targetKey }),
        client.invalidateQueries({
          queryKey: libraryKeys.sessionProposals(sessionId),
        }),
        client.invalidateQueries({
          queryKey: agentKeys.sessionOperations(sessionId),
        }),
        client.invalidateQueries({ queryKey: workbenchKey(sessionId) }),
      ]);
    },
  });
  if (!suggestion.data) {
    return (
      <div className="grid gap-2">
        <p role={suggestion.isError ? "alert" : "status"}>
          {suggestion.isError
            ? suggestion.error.message
            : t("chat.planDraft.loading")}
        </p>
        {suggestion.isError ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void suggestion.refetch()}
          >
            {t("chat.planDraft.retry")}
          </Button>
        ) : null}
      </div>
    );
  }
  const data = suggestion.data;
  const settled = data.status === "APPLIED" || data.status === "REJECTED";
  const conflict =
    !current ||
    ["OPERATION_SNAPSHOT_STALE", "PLAN_DRAFT_REVISION_CONFLICT"].includes(
      data.error_code ?? "",
    ) ||
    current.revision !== data.change.base_revision ||
    !["PENDING", "FAILED"].includes(current.proposal_status);
  const state =
    data.status === "APPLIED"
      ? "applied"
      : data.status === "REJECTED"
        ? "rejected"
        : data.cancelled
          ? "cancelled"
          : conflict
            ? "conflict"
            : data.status === "FAILED"
              ? "failed"
              : "pending";
  return (
    <div className="grid min-w-0 gap-4">
      <p role="status" className="text-label text-muted-foreground">
        {t(`chat.planChanges.${state}`, {
          base: data.change.base_revision,
          revision: data.result?.revision ?? current?.revision,
        })}
      </p>
      {data.error_code ? (
        <p role="alert" className="text-label text-destructive">
          {apiErrorMessage(data.error_code, data.error_code, undefined)}
        </p>
      ) : null}
      {references.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-label text-destructive">
            {references.error.message}
          </p>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void references.refetch()}
          >
            {t("chat.retry")}
          </Button>
        </div>
      ) : null}
      <Tabs defaultValue="suggestion" className="min-w-0">
        <TabsList variant="line" aria-label={t("chat.planChanges.compare")}>
          <TabsTrigger value="base">{t("chat.planChanges.before")}</TabsTrigger>
          <TabsTrigger value="suggestion">
            {t("chat.planChanges.suggestion")}
          </TabsTrigger>
          <TabsTrigger value="current" disabled={!current}>
            {t("chat.planChanges.current")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="base">
          <PlanPhasesPreview
            payload={data.base}
            showItemDetails
            references={references.data}
            snapshot={{ title: data.title ?? t("chat.planChanges.title") }}
            variant="workbench"
            t={t}
          />
        </TabsContent>
        <TabsContent value="suggestion">
          <PlanPhasesPreview
            payload={data.change.payload}
            showItemDetails
            references={references.data}
            snapshot={{ title: data.title ?? t("chat.planChanges.title") }}
            variant="workbench"
            t={t}
          />
        </TabsContent>
        <TabsContent value="current">
          {current ? (
            <PlanPhasesPreview
              payload={current.payload}
              showItemDetails
              references={references.data}
              snapshot={{ title: data.title ?? t("chat.planChanges.title") }}
              variant="workbench"
              t={t}
            />
          ) : null}
        </TabsContent>
      </Tabs>
      {current && workspace ? (
        <Button
          size="sm"
          variant="outline"
          className="w-fit"
          onClick={() => workspace.openItem(`proposal:${current.proposal_id}`)}
        >
          {t("chat.planChanges.openDraft")}
        </Button>
      ) : null}
      {decide.isError ? (
        <p role="alert" className="text-label text-destructive">
          {decide.error.message}
        </p>
      ) : null}
      {!settled ? (
        <div className="border-border-subtle flex flex-wrap gap-2 border-t pt-4">
          <Button
            size="sm"
            disabled={
              decide.isPending ||
              conflict ||
              data.cancelled ||
              Boolean(unsaved.data)
            }
            onClick={() => decide.mutate(true)}
          >
            {t("chat.planChanges.apply")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={decide.isPending}
            onClick={() => decide.mutate(false)}
          >
            {t("chat.planChanges.reject")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
