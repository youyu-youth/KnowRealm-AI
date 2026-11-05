import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  documentApi,
  documentKey,
  documentListKey,
  documentHistoryKey,
  type DocumentContent,
} from "@/features/documents/api";
import { PlateDocument } from "@/features/documents/PlateDocument";
import { DocumentActions } from "@/features/documents/DocumentActions";
import { useDocumentBinding } from "@/features/documents/useDocumentBinding";
import { useDurableDraft } from "@/features/workbench/useDurableDraft";

export function DocumentEditor({ documentId }: { documentId: string }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [preview, setPreview] = useState(false);
  const { saved, pending, payload, change, retry, reload } = useDurableDraft<
    Awaited<ReturnType<typeof documentApi.get>>,
    DocumentContent
  >({
    key: documentKey(documentId),
    scope: `workspace-document:${documentId}`,
    read: () => documentApi.get(documentId),
    write: async (revision, content) => {
      const document = await documentApi.save(documentId, revision, content);
      void client.invalidateQueries({ queryKey: documentListKey });
      void client.invalidateQueries({
        queryKey: documentHistoryKey(documentId),
      });
      void client.invalidateQueries({ queryKey: ["chat-workbench"] });
      return document;
    },
  });
  const bind = useDocumentBinding(saved.data);
  if (!saved.data || !payload || (saved.isError && !pending))
    return (
      <div className="p-4">
        <p role={saved.isError ? "alert" : "status"}>
          {saved.isError ? saved.error.message : t("documents.loading")}
        </p>
        {saved.isError ? (
          <Button variant="outline" onClick={() => void saved.refetch()}>
            {t("documents.retryLoad")}
          </Button>
        ) : null}
      </div>
    );
  return (
    <section className="min-w-0" aria-label={t("documents.editor")}>
      <div className="border-border-subtle flex flex-wrap items-center gap-2 border-b p-3">
        <Input
          aria-label={t("documents.title")}
          value={payload.title}
          maxLength={200}
          readOnly={preview}
          className="min-w-32 flex-1"
          onChange={(event) =>
            change({ ...payload, title: event.target.value })
          }
        />
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={preview}
          onClick={() => setPreview(!preview)}
        >
          {t(preview ? "documents.edit" : "documents.preview")}
        </Button>
        <DocumentActions document={saved.data} disabled={!!pending} />
        <span
          role="status"
          className="text-label text-muted-foreground tabular-nums"
        >
          {t(
            pending?.error
              ? "documents.failed"
              : pending
                ? "documents.saving"
                : "documents.saved",
            { revision: saved.data.revision },
          )}
        </span>
      </div>
      {pending?.error ? (
        <div
          role="alert"
          className="text-label flex flex-wrap items-center gap-2 p-3"
        >
          <p className="text-destructive w-full">{pending.error}</p>
          <Button variant="outline" size="sm" onClick={retry}>
            {t("documents.retry")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void reload()}>
            {t("documents.reload")}
          </Button>
        </div>
      ) : null}
      <PlateDocument
        key={documentId}
        content={payload}
        preview={preview}
        onChange={change}
        onUseNodes={!pending ? bind : undefined}
      />
    </section>
  );
}
