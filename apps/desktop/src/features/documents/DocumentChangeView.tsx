import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  documentApi,
  documentChangeKey,
  documentHistoryKey,
  documentKey,
  documentListKey,
} from "@/features/documents/api";
import { OpenDocumentButton } from "@/features/documents/OpenDocumentButton";
import { libraryApi } from "@/features/library/api/library";
import { agentKeys } from "@/features/agent/api/authMode";
import { workbenchKey } from "@/features/workbench/api";
import { ApiError } from "@/services/http/client";

export function DocumentChangeView({
  proposalId,
  sessionId,
}: {
  proposalId: string;
  sessionId: string;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const key = [...documentChangeKey(sessionId), proposalId];
  const suggestion = useQuery({
    queryKey: key,
    queryFn: () => documentApi.change(sessionId, proposalId),
    staleTime: 0,
    refetchInterval: (query) =>
      query.state.data?.status === "PENDING" && !query.state.data.cancelled
        ? 3000
        : false,
  });
  const proposal = suggestion.data;
  const change = proposal?.change;
  const id = change?.document_id;
  const target = documentKey(id ?? "");
  const current = useQuery({
    queryKey: target,
    queryFn: id ? () => documentApi.get(id) : skipToken,
    staleTime: 0,
    retry: false,
    refetchInterval: proposal?.status === "PENDING" ? 3000 : false,
  });
  const unsaved = useQuery({
    queryKey: [...target, "unsaved"],
    queryFn: skipToken,
  });
  const decision = useMutation({
    mutationFn: (accept: boolean) =>
      accept
        ? libraryApi.confirmProposal(proposalId, undefined)
        : libraryApi.rejectProposal(proposalId),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: target }),
        client.invalidateQueries({ queryKey: documentHistoryKey(id ?? "") }),
        client.invalidateQueries({ queryKey: documentListKey }),
        client.invalidateQueries({ queryKey: workbenchKey(sessionId) }),
        client.invalidateQueries({
          queryKey: agentKeys.sessionOperations(sessionId),
        }),
      ]);
    },
  });
  if (!proposal || !change) {
    return (
      <p role={suggestion.isError ? "alert" : "status"}>
        {suggestion.isError ? suggestion.error.message : t("documents.loading")}
      </p>
    );
  }
  const settled =
    proposal.status === "APPLIED" || proposal.status === "REJECTED";
  const cancelled = proposal.cancelled;
  const deleted =
    current.error instanceof ApiError &&
    current.error.code === "WORKSPACE_DOCUMENT_NOT_FOUND";
  const conflict =
    deleted ||
    proposal.conflicted ||
    proposal.error_code === "WORKSPACE_DOCUMENT_REVISION_CONFLICT" ||
    (current.data && current.data.revision !== change.base_revision);
  const state = settled
    ? proposal.status.toLowerCase()
    : cancelled
      ? "cancelled"
      : conflict
        ? "conflict"
        : proposal.status === "FAILED"
          ? "failed"
          : "pending";
  return (
    <section
      aria-label={t("documents.aiEdit.suggestion")}
      className="grid min-w-0 gap-3"
    >
      <h3 className="text-body font-medium break-words">{change.title}</h3>
      <p role="status" className="text-label text-muted-foreground">
        {t(`documents.aiEdit.${state}`, {
          base: change.base_revision,
          revision: proposal.result?.revision,
        })}
      </p>
      <details open={!settled}>
        <summary className="text-label cursor-pointer">
          {t("documents.aiEdit.suggestion")}
        </summary>
        {change.append_paragraphs?.length ? (
          <div className="mt-2 grid gap-2">
            <p className="text-label text-muted-foreground">
              {t("chat.digest.append")}
            </p>
            {change.append_paragraphs.map((paragraph, index) => (
              <p
                key={index}
                className="text-body break-words whitespace-pre-wrap"
              >
                {paragraph}
              </p>
            ))}
          </div>
        ) : null}
        <ol className="divide-border-subtle mt-2 grid gap-2 divide-y">
          {change.changes?.map((part) => (
            <li
              key={`${part.node_id}:${part.child_index}`}
              className="grid min-w-0 gap-2 pb-2"
            >
              <dl className="grid min-w-0 gap-2">
                <div className="min-w-0">
                  <dt className="text-label text-muted-foreground">
                    {t("chat.planChanges.before")}
                  </dt>
                  <dd className="text-body break-words whitespace-pre-wrap">
                    {part.before || t("documents.aiEdit.empty")}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-label text-muted-foreground">
                    {t("chat.planChanges.suggestion")}
                  </dt>
                  <dd className="text-body break-words whitespace-pre-wrap">
                    {part.text || t("documents.aiEdit.empty")}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ol>
      </details>
      {!!unsaved.data && !settled ? (
        <p role="status" className="text-label">
          {t("documents.aiEdit.unsaved")}
        </p>
      ) : null}
      {decision.isError || (current.isError && !deleted) ? (
        <p role="alert" className="text-label text-destructive">
          {decision.error?.message ?? current.error?.message}
        </p>
      ) : null}
      {proposal.error_code && state === "failed" ? (
        <p role="alert" className="text-label text-destructive">
          {t(`errors.${proposal.error_code}`, proposal.error_code)}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {id && !deleted ? <OpenDocumentButton documentId={id} /> : null}
        {!settled ? (
          <>
            <Button
              size="sm"
              disabled={
                decision.isPending ||
                !current.data ||
                !!conflict ||
                cancelled ||
                !!unsaved.data
              }
              onClick={() => decision.mutate(true)}
            >
              {t("documents.aiEdit.apply")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={decision.isPending}
              onClick={() => decision.mutate(false)}
            >
              {t("chat.planChanges.reject")}
            </Button>
          </>
        ) : null}
      </div>
    </section>
  );
}
