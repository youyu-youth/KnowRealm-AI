import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { documentApi, documentHistoryKey } from "@/features/documents/api";
import { PlateDocument } from "@/features/documents/PlateDocument";
import { useDocumentManagement } from "@/features/documents/useDocumentManagement";

export function DocumentHistory({
  documentId,
  revision,
  disabled,
}: {
  documentId: string;
  revision: number;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const manage = useDocumentManagement();
  const history = useQuery({
    queryKey: [...documentHistoryKey(documentId), offset],
    queryFn: () => documentApi.history(documentId, offset),
    enabled: open,
  });
  const preview = useQuery({
    queryKey: ["document-revision", documentId, selected],
    queryFn: () => documentApi.revision(documentId, selected ?? 1),
    enabled: open && selected !== null,
  });
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {t("documents.history")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-surface-overlay [&_button:disabled]:bg-surface-subtle [&_button:disabled]:text-muted-foreground max-h-[85vh] overflow-y-auto [&_button]:border-0 [&_button]:disabled:opacity-100">
          <DialogHeader>
            <DialogTitle>{t("documents.history")}</DialogTitle>
          </DialogHeader>
          {history.isError ? (
            <div role="alert">
              <p>{history.error.message}</p>
              <Button
                variant="secondary"
                onClick={() => void history.refetch()}
              >
                {t("documents.retryLoad")}
              </Button>
            </div>
          ) : history.isPending ? (
            <p role="status">{t("documents.loading")}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {history.data.map((version) => (
                <li key={version.revision}>
                  <Button
                    variant={
                      selected === version.revision ? "default" : "secondary"
                    }
                    className="h-auto w-full justify-between gap-3 py-2"
                    onClick={() => setSelected(version.revision)}
                  >
                    <span className="min-w-0 truncate">{version.title}</span>
                    <span className="shrink-0 tabular-nums">
                      r{version.revision}
                    </span>
                  </Button>
                </li>
              ))}
              {!history.data.length ? (
                <li className="text-muted-foreground text-body py-4">
                  {t("documents.emptyHistory")}
                </li>
              ) : null}
            </ul>
          )}
          <div className="flex justify-between gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!offset}
              onClick={() => setOffset(Math.max(0, offset - 30))}
            >
              {t("documents.previous")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={(history.data?.length ?? 0) < 30}
              onClick={() => setOffset(offset + 30)}
            >
              {t("documents.next")}
            </Button>
          </div>
          {selected !== null ? (
            <section aria-label={t("documents.historyPreview")}>
              <p className="text-label text-muted-foreground tabular-nums">
                {t("documents.revision", { revision: selected })}
              </p>
              {preview.isError ? (
                <p role="alert">{preview.error.message}</p>
              ) : preview.data ? (
                <PlateDocument
                  key={selected}
                  content={preview.data}
                  preview
                  onChange={() => {}}
                />
              ) : (
                <p role="status">{t("documents.loading")}</p>
              )}
              <Button
                variant="secondary"
                disabled={disabled || !preview.data || manage.isPending}
                onClick={() =>
                  manage.mutate(
                    {
                      id: documentId,
                      action: "restore_revision",
                      base_revision: revision,
                      revision: selected,
                    },
                    { onSuccess: () => setOpen(false) },
                  )
                }
              >
                {t("documents.restoreRevision")}
              </Button>
            </section>
          ) : null}
          {manage.isError ? (
            <p role="alert" className="text-destructive text-label">
              {manage.error.message}
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
