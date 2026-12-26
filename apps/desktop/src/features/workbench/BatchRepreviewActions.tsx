import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { libraryKeys } from "@/features/library/api/keys";
import {
  batchDraftApi,
  batchDraftKey,
} from "@/features/workbench/batchDraftApi";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";

export function BatchRepreviewActions({
  proposalId,
  extend,
  disabled = false,
}: {
  proposalId: string;
  extend: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const workbench = useWorkbench();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replacementId, setReplacementId] = useState<string | null>(null);
  const repreview = async (intent: "NEW" | "EXTEND") => {
    setBusy(true);
    setError(null);
    try {
      const result = await batchDraftApi.repreview(proposalId, { intent });
      setReplacementId(result.id);
      await Promise.all([
        client.invalidateQueries({
          queryKey: [...libraryKeys.all, "proposals"],
        }),
        client.invalidateQueries({
          queryKey: batchDraftKey(proposalId),
          exact: true,
        }),
        client.invalidateQueries({ queryKey: ["chat-workbench"] }),
      ]);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={disabled || busy}
          onClick={() => void repreview(extend ? "EXTEND" : "NEW")}
        >
          {t(
            extend
              ? "chat.batchDraft.refreshPreview"
              : "chat.batchDraft.previewAsNew",
          )}
        </Button>
        {extend ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled || busy}
            onClick={() => void repreview("NEW")}
          >
            {t("chat.batchDraft.previewAsNew")}
          </Button>
        ) : null}
        {replacementId && workbench ? (
          <Button
            size="sm"
            disabled={
              !workbench.items.some((item) => item.id === replacementId)
            }
            onClick={() => workbench.openItem(`proposal:${replacementId}`)}
          >
            {t("chat.batchDraft.openPreview")}
          </Button>
        ) : null}
      </div>
      {replacementId ? (
        <p role="status">{t("chat.batchDraft.previewSaved")}</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-label">
          {error}
        </p>
      ) : null}
    </div>
  );
}
