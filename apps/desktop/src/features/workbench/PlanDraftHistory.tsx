import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { PlanPhasesPreview } from "@/features/chat/PlanPhasesPreview";
import {
  planDraftApi,
  planDraftKey,
  type PlanDraft,
} from "@/features/workbench/planDraftApi";

export function PlanDraftHistory({
  draft,
  snapshot,
  restore,
  disabled,
}: {
  draft: PlanDraft;
  snapshot: Record<string, unknown> | null;
  restore?: (revision: number) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(1);
  const history = useQuery({
    queryKey: [...planDraftKey(draft.proposal_id), "revision", revision],
    queryFn: () => planDraftApi.get(draft.proposal_id, revision),
    enabled: open,
  });
  return (
    <details
      className="border-border-subtle w-full border-t pt-3"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="text-label text-muted-foreground hover:text-ink focus-visible:ring-ring w-fit cursor-pointer rounded-sm py-1 font-medium focus-visible:ring-2">
        {t("chat.planDraft.history")}
      </summary>
      <div className="flex flex-col gap-2 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={revision <= 1}
            onClick={() => setRevision(revision - 1)}
          >
            {t("chat.planDraft.previous")}
          </Button>
          <span className="text-label">
            {t(
              revision === 1 && draft.original_available
                ? "chat.planDraft.original"
                : revision === 1 && !draft.original_available
                  ? "chat.planDraft.legacyApproved"
                  : draft.approved_revision === revision
                    ? "chat.planDraft.approved"
                    : "chat.planDraft.revision",
              { revision },
            )}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={revision >= draft.revision}
            onClick={() => setRevision(revision + 1)}
          >
            {t("chat.planDraft.next")}
          </Button>
          {restore && revision !== draft.revision ? (
            <Button
              size="sm"
              variant="outline"
              disabled={disabled || !history.data}
              onClick={() => restore(revision)}
            >
              {t("chat.planDraft.restore")}
            </Button>
          ) : null}
        </div>
        {history.isError ? (
          <p role="alert">{history.error.message}</p>
        ) : history.data ? (
          <PlanPhasesPreview
            payload={history.data.payload}
            snapshot={snapshot}
            t={t}
            variant="workbench"
          />
        ) : (
          <p role="status">{t("chat.planDraft.loading")}</p>
        )}
      </div>
    </details>
  );
}
