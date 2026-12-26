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
  const { t, i18n } = useTranslation();
  const time = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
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
        <DialogContent className="document-overlay sm:max-w-lg md:has-[section]:max-w-[min(94vw,var(--container-5xl))]">
          <DialogHeader>
            <DialogTitle>{t("documents.history")}</DialogTitle>
          </DialogHeader>
          <div className="grid min-w-0 gap-4 md:has-[section]:grid-cols-[minmax(14rem,1fr)_2fr]">
            <div className="flex min-w-0 flex-col gap-3">
              {history.isError ? (
                <div role="alert">
                  <p>{history.error.message}</p>
                  <Button
                    variant="ghost"
                    onClick={() => void history.refetch()}
                  >
                    {t("documents.retryLoad")}
                  </Button>
                </div>
              ) : history.isPending ? (
                <p role="status">{t("documents.loading")}</p>
              ) : (
                <ul className="flex max-h-[52vh] flex-col gap-1 overflow-y-auto overscroll-contain md:max-h-[60vh]">
                  {history.data.map((version) => (
                    <li key={version.revision}>
                      <Button
                        variant="ghost"
                        aria-pressed={selected === version.revision}
                        className="aria-pressed:bg-workbench-accent-soft aria-pressed:text-workbench-accent h-auto w-full justify-between gap-3 py-2"
                        onClick={() => setSelected(version.revision)}
                      >
                        <span className="flex min-w-0 flex-col gap-1 text-left">
                          <span className="truncate">{version.title}</span>
                          <time
                            className="text-label text-muted-foreground font-normal tabular-nums"
                            dateTime={version.created_at}
                          >
                            {time.format(
                              new Date(
                                version.created_at.replace(
                                  /(T[\d:.]+)$/,
                                  "$1Z",
                                ),
                              ),
                            )}
                          </time>
                        </span>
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
              {offset > 0 || history.data?.length === 30 ? (
                <div className="flex justify-between gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!offset}
                    onClick={() => setOffset(Math.max(0, offset - 30))}
                  >
                    {t("documents.previous")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={(history.data?.length ?? 0) < 30}
                    onClick={() => setOffset(offset + 30)}
                  >
                    {t("documents.next")}
                  </Button>
                </div>
              ) : null}
            </div>
            {selected !== null ? (
              <section
                className="workbench-sheet bg-surface-raised border-border-subtle @container flex min-w-0 flex-col overflow-hidden rounded-lg border"
                aria-label={t("documents.historyPreview")}
              >
                <div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
                  <p className="text-label text-muted-foreground tabular-nums">
                    {t("documents.revision", { revision: selected })}
                  </p>
                  <Button
                    className="document-primary"
                    size="sm"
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
                </div>
                <div
                  key={selected}
                  className="max-h-[52vh] overflow-auto overscroll-contain"
                >
                  {preview.isError ? (
                    <p role="alert">{preview.error.message}</p>
                  ) : preview.data ? (
                    <PlateDocument
                      titleField={
                        <h2 className="font-course-display text-ink-strong text-2xl font-semibold wrap-anywhere">
                          {preview.data.title}
                        </h2>
                      }
                      content={preview.data}
                      preview
                      onChange={() => {}}
                    />
                  ) : (
                    <p role="status">{t("documents.loading")}</p>
                  )}
                </div>
              </section>
            ) : null}
          </div>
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
