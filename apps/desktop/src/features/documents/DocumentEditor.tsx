import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { appToast } from "@/components/common/appToastManager";
import {
  documentApi,
  documentKey,
  type DocumentContent,
} from "@/features/documents/api";
import { PlateDocument } from "@/features/documents/PlateDocument";
import { DocumentActions } from "@/features/documents/DocumentActions";
import { DocumentDigestSources } from "@/features/documents/DocumentDigestSources";
import { useDocumentBinding } from "@/features/documents/useDocumentBinding";
import { useDurableDraft } from "@/features/workbench/useDurableDraft";
import { writeDocumentDraft } from "@/features/documents/documentDraft";

export function DocumentEditor({ documentId }: { documentId: string }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [preview, setPreview] = useState(false);
  const notifiedRevision = useRef<number | undefined>(undefined);
  const { saved, pending, payload, change, saveNow, isSaving, reload } =
    useDurableDraft<
      Awaited<ReturnType<typeof documentApi.get>>,
      DocumentContent
    >({
      key: documentKey(documentId),
      scope: `workspace-document:${documentId}`,
      autoSave: false,
      read: () => documentApi.get(documentId),
      write: (revision, content) =>
        writeDocumentDraft(client, documentId, revision, content),
    });
  const bind = useDocumentBinding(saved.data, payload);
  useEffect(() => {
    if (!pending) notifiedRevision.current = undefined;
  }, [pending]);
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
  const edit = (content: DocumentContent) => {
    const revision = saved.data?.revision;
    if (revision !== undefined && notifiedRevision.current !== revision) {
      notifiedRevision.current = revision;
      void documentApi.markEditing(documentId, revision).catch(() => {
        notifiedRevision.current = undefined;
        appToast.add({
          description: t("documents.aiEdit.conflictNoticeFailed"),
          type: "error",
        });
      });
    }
    change(content);
  };
  return (
    <section
      className="min-w-0"
      aria-label={t("documents.editor")}
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          event.key.toLowerCase() === "s"
        ) {
          event.preventDefault();
          if (pending && !isSaving) void saveNow();
        }
      }}
    >
      <div className="border-border-subtle flex flex-wrap items-center gap-2 border-b p-3 in-[.workbench-sheet]:gap-x-1 in-[.workbench-sheet]:gap-y-2 in-[.workbench-sheet]:px-5 in-[.workbench-sheet]:pt-5 in-[.workbench-sheet]:pb-3">
        <Input
          aria-label={t("documents.title")}
          value={payload.title}
          maxLength={200}
          readOnly={preview}
          className="in-[.workbench-sheet]:text-ink-strong in-[.workbench-sheet]:hover:border-border-subtle in-[.workbench-sheet]:focus-visible:border-workbench-accent min-w-32 flex-1 in-[.workbench-sheet]:h-10 in-[.workbench-sheet]:min-w-0 in-[.workbench-sheet]:basis-full in-[.workbench-sheet]:rounded-sm in-[.workbench-sheet]:border-transparent in-[.workbench-sheet]:bg-transparent in-[.workbench-sheet]:text-xl in-[.workbench-sheet]:font-semibold md:in-[.workbench-sheet]:text-xl"
          onChange={(event) => edit({ ...payload, title: event.target.value })}
        />
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={preview}
          className="in-[.workbench-sheet]:aria-pressed:bg-workbench-accent-soft in-[.workbench-sheet]:aria-pressed:text-ink-strong"
          onClick={() => setPreview(!preview)}
        >
          {t(preview ? "documents.edit" : "documents.preview")}
        </Button>
        <Button
          size="sm"
          disabled={!pending || isSaving}
          onClick={() => void saveNow()}
        >
          {t("documents.save")}
        </Button>
        <DocumentActions document={saved.data} disabled={!!pending} />
        <span
          role="status"
          className="text-label text-muted-foreground tabular-nums in-[.workbench-sheet]:ml-auto"
        >
          {t(
            isSaving
              ? "documents.saving"
              : pending?.error
                ? "documents.failed"
                : pending
                  ? "documents.unsaved"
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
          <Button
            variant="outline"
            size="sm"
            disabled={isSaving}
            onClick={() => void saveNow()}
          >
            {t("documents.retry")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={isSaving}
            onClick={() => void reload()}
          >
            {t("documents.reload")}
          </Button>
        </div>
      ) : null}
      <DocumentDigestSources documentId={documentId} />
      <PlateDocument
        key={documentId}
        content={payload}
        preview={preview}
        onChange={edit}
        onUseNodes={!pending ? bind?.bindRead : undefined}
        onEditRanges={bind?.bindEdit}
        undoableUpdate={!pending && saved.data.ai_edit}
        documentId={documentId}
        courseId={saved.data.course_id}
        onEdit={() => setPreview(false)}
      />
    </section>
  );
}
