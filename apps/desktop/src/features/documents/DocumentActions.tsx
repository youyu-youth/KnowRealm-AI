import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { DocumentHistory } from "@/features/documents/DocumentHistory";
import { useDocumentManagement } from "@/features/documents/useDocumentManagement";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import { useDocumentBinding } from "@/features/documents/useDocumentBinding";
import { OpenDocumentButton } from "@/features/documents/OpenDocumentButton";
import type { WorkspaceDocument } from "@/features/documents/api";

export function DocumentActions({
  document,
  disabled,
}: {
  document: WorkspaceDocument;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const workspace = useWorkbench();
  const openDocument = useRef(workspace?.openItem);
  useEffect(() => {
    openDocument.current = workspace?.openItem;
  }, [workspace?.openItem]);
  const bind = useDocumentBinding(document);
  const manage = useDocumentManagement();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const blocked = disabled || manage.isPending;
  const act = (action: "checkpoint" | "copy" | "delete" | "unlink") =>
    manage.mutate(
      {
        id: document.id,
        base_revision: document.revision,
        action,
        ...(action === "copy"
          ? {
              title: t("documents.copyTitle", { title: document.title }).slice(
                0,
                200,
              ),
              session_id: workspace?.sessionId,
            }
          : {}),
        ...(action === "unlink" ? { session_id: workspace?.sessionId } : {}),
      },
      {
        onSuccess: (result) => {
          setConfirmDelete(false);
          if (action === "copy" && workspace)
            requestAnimationFrame(() =>
              openDocument.current?.(`document:${result.document_id}`),
            );
        },
      },
    );
  return (
    <>
      <DocumentHistory
        documentId={document.id}
        revision={document.revision}
        disabled={blocked}
      />
      {bind ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={blocked}
          onClick={() => bind.bindRead()}
        >
          {t("documents.useInTurn")}
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button size="sm" variant="ghost" disabled={blocked} />}
        >
          {t("documents.manage")}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => act("checkpoint")}>
            {t("documents.checkpoint")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => act("copy")}>
            {t("documents.copy")}
          </DropdownMenuItem>
          {workspace?.sessionId ? (
            <DropdownMenuItem onClick={() => act("unlink")}>
              {t("documents.unlink")}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onClick={() => setConfirmDelete(true)}>
            {t("documents.deleteDocument")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {manage.isError ? (
        <span role="alert" className="text-destructive text-label">
          {manage.error.message}
        </span>
      ) : null}
      {manage.isSuccess && manage.data.action === "checkpoint" ? (
        <span role="status" className="text-label text-muted-foreground">
          {t("documents.checkpointSaved", { revision: manage.data.revision })}
        </span>
      ) : null}
      {manage.isSuccess && manage.data.action === "copy" && !workspace ? (
        <OpenDocumentButton documentId={manage.data.document_id} />
      ) : null}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("documents.deleteConfirm", { title: document.title })}
            </DialogTitle>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              {t("documents.cancel")}
            </Button>
            <Button
              variant="secondary"
              disabled={manage.isPending}
              onClick={() => act("delete")}
            >
              {t("documents.deleteDocument")}
            </Button>
          </DialogFooter>
          {manage.isError ? <p role="alert">{manage.error.message}</p> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
