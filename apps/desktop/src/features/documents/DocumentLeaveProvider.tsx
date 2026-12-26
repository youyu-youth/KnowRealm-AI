import "./documentOverlays.css";
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { documentKey } from "@/features/documents/api";
import {
  pendingDocument,
  saveDocumentDraft,
  unsavedDocumentIds,
} from "@/features/documents/documentDraft";
import {
  DocumentLeaveContext,
  type ConfirmDocumentLeave,
} from "@/features/documents/useDocumentLeave";
import { discardDurableDraft } from "@/features/workbench/useDurableDraft";

type LeaveRequest = {
  documents: { id: string; title: string }[];
  single: boolean;
  resolve: (allow: boolean) => void;
};

export function DocumentLeaveProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const { t } = useTranslation();
  const [request, setRequest] = useState<LeaveRequest | null>(null);
  const activeRequest = useRef<LeaveRequest | null>(null);
  const [saving, setSaving] = useState(false);
  const [remaining, setRemaining] = useState(false);
  const [, refresh] = useReducer((version: number) => version + 1, 0);
  useEffect(
    () =>
      request ? client.getQueryCache().subscribe(() => refresh()) : undefined,
    [client, request],
  );
  useEffect(
    () => () => {
      activeRequest.current?.resolve(false);
      activeRequest.current = null;
    },
    [],
  );

  const finish = useCallback((allow: boolean) => {
    const current = activeRequest.current;
    activeRequest.current = null;
    setRequest(null);
    current?.resolve(allow);
  }, []);
  const confirmDocumentLeave = useCallback<ConfirmDocumentLeave>(
    (documentIds) => {
      if (activeRequest.current) return Promise.resolve(false);
      const ids = [
        ...new Set(documentIds ?? unsavedDocumentIds(client)),
      ].filter((id) => pendingDocument(client, id));
      if (!ids.length) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => {
        const next = {
          documents: ids.map((id) => ({
            id,
            title:
              pendingDocument(client, id)?.payload.title ||
              t("documents.untitled"),
          })),
          single: documentIds !== undefined && ids.length === 1,
          resolve,
        };
        activeRequest.current = next;
        setSaving(false);
        setRemaining(false);
        setRequest(next);
      });
    },
    [client, t],
  );

  const busy =
    saving ||
    !!request?.documents.some(({ id }) => pendingDocument(client, id)?.saving);
  const saveAndLeave = async () => {
    if (!request || busy) return;
    setSaving(true);
    for (const { id } of request.documents) {
      if (activeRequest.current !== request) return;
      await saveDocumentDraft(client, id);
    }
    if (activeRequest.current !== request) return;
    setSaving(false);
    if (request.documents.some(({ id }) => pendingDocument(client, id)))
      setRemaining(true);
    else finish(true);
  };

  return (
    <DocumentLeaveContext value={confirmDocumentLeave}>
      {children}
      <Dialog
        open={!!request}
        onOpenChange={(open) => {
          if (!open) finish(false);
        }}
      >
        <DialogContent className="document-overlay sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {t(
                request?.single
                  ? "documents.leaveTitle"
                  : "documents.leaveManyTitle",
                { title: request?.documents[0]?.title },
              )}
            </DialogTitle>
            <DialogDescription>
              {t("documents.leaveDescription")}
            </DialogDescription>
          </DialogHeader>
          {!request?.single ? (
            <ul className="max-h-48 overflow-y-auto">
              {request?.documents.map(({ id, title }) => (
                <li key={id} className="break-words">
                  {title}
                </li>
              ))}
            </ul>
          ) : null}
          {request?.documents.map(({ id, title }) => {
            const error = pendingDocument(client, id)?.error;
            return error ? (
              <p key={id} role="alert" className="text-destructive break-words">
                {title}: {error}
              </p>
            ) : null;
          })}
          {remaining ? (
            <p role="status">{t("documents.leaveRemaining")}</p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => finish(false)}>
              {t("documents.cancel")}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                request?.documents.forEach(({ id }) =>
                  discardDurableDraft(client, documentKey(id)),
                );
                finish(true);
              }}
            >
              {t("documents.discard")}
            </Button>
            <Button
              className="document-primary"
              disabled={busy}
              onClick={() => void saveAndLeave()}
            >
              {t(
                busy
                  ? "documents.saving"
                  : request?.single
                    ? "documents.saveAndClose"
                    : "documents.saveAllAndContinue",
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DocumentLeaveContext>
  );
}
