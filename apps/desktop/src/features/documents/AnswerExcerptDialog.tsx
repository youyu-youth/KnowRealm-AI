import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import type { ChatMessage } from "@/features/chat/api/types";
import {
  answerExcerptApi,
  queueAnswerExcerpt,
} from "@/features/documents/answerExcerpts";
import { documentApi, documentListKey } from "@/features/documents/api";
import {
  defaultDocumentTitle,
  loadDefaultDocumentTitle,
} from "@/features/documents/defaultDocumentTitle";
import { saveDocumentDraft } from "@/features/documents/documentDraft";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import { workbenchKey, type WorkbenchItem } from "@/features/workbench/api";
import type { components } from "@knowrealm/api-types";

export function AnswerExcerptDialog({
  message,
  sessionId,
  selection,
  onClose,
}: {
  message: ChatMessage;
  sessionId: string;
  selection: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const workspace = useWorkbench();
  const openDocument = useRef(workspace?.openItem);
  useEffect(() => {
    openDocument.current = workspace?.openItem;
  }, [workspace?.openItem]);
  const [target, setTarget] = useState("new");
  const [targetTitle, setTargetTitle] = useState("");
  const [useSelection, setUseSelection] = useState(selection !== null);
  const [customTitle, setCustomTitle] = useState<string>();
  const title = customTitle ?? defaultDocumentTitle(workspace?.items ?? [], t);
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const request = useRef({
    excerpt: crypto.randomUUID(),
    document: crypto.randomUUID(),
    link: crypto.randomUUID(),
  });
  const list = useQuery({
    queryKey: [...documentListKey, "ALL", search, undefined, offset],
    queryFn: () => documentApi.list("ALL", search, undefined, offset),
  });
  const add = useMutation({
    mutationFn: async () => {
      const documentTitle =
        target === "new" && customTitle === undefined
          ? await loadDefaultDocumentTitle(client, sessionId, t)
          : title;
      if (target === "new") setCustomTitle(documentTitle);
      const excerpt = await answerExcerptApi.create({
        request_id: request.current.excerpt,
        session_id: sessionId,
        message_id: message.id,
        expected_content: message.content,
        selection: useSelection ? selection : null,
      });
      let document;
      if (target === "new") {
        document = await documentApi.create({
          request_id: request.current.document,
          title: documentTitle,
          session_id: sessionId,
        });
      } else {
        document = await documentApi.get(target);
        if (
          !workspace?.items.some(
            (item) => item.kind === "document" && item.id === target,
          )
        ) {
          if (!(await saveDocumentDraft(client, target)))
            throw new Error(t("documents.excerpts.saveFailed"));
          document = await documentApi.get(target);
          await documentApi.manage(target, {
            request_id: request.current.link,
            base_revision: document.revision,
            action: "link",
            session_id: sessionId,
          });
          document = await documentApi.get(target);
        }
      }
      const item: WorkbenchItem = {
        kind: "document",
        id: document.id,
        title: document.title,
        status: "DRAFT",
        draft_revision: document.revision,
      };
      client.setQueryData<components["schemas"]["WorkbenchOut"]>(
        workbenchKey(sessionId),
        (current) => ({
          ...current,
          unavailable: current?.unavailable ?? false,
          items: [
            ...(current?.items ?? []).filter(
              (value) => value.kind !== "document" || value.id !== item.id,
            ),
            item,
          ],
        }),
      );
      queueAnswerExcerpt(client, document.id, excerpt);
      void client.invalidateQueries({ queryKey: workbenchKey(sessionId) });
      void client.invalidateQueries({ queryKey: documentListKey });
      return document.id;
    },
    onSuccess: (id) => {
      onClose();
      requestAnimationFrame(() => openDocument.current?.(`document:${id}`));
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !add.isPending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("documents.excerpts.add")}</DialogTitle>
        </DialogHeader>
        {selection ? (
          <div
            className="flex gap-2"
            role="group"
            aria-label={t("documents.excerpts.range")}
          >
            <Button
              variant={useSelection ? "secondary" : "ghost"}
              aria-pressed={useSelection}
              disabled={add.isPending}
              onClick={() => {
                setUseSelection(true);
                request.current.excerpt = crypto.randomUUID();
              }}
            >
              {t("documents.excerpts.selection")}
            </Button>
            <Button
              variant={!useSelection ? "secondary" : "ghost"}
              aria-pressed={!useSelection}
              disabled={add.isPending}
              onClick={() => {
                setUseSelection(false);
                request.current.excerpt = crypto.randomUUID();
              }}
            >
              {t("documents.excerpts.whole")}
            </Button>
          </div>
        ) : null}
        <Input
          aria-label={t("documents.search")}
          placeholder={t("documents.search")}
          value={search}
          disabled={add.isPending}
          onChange={(event) => {
            setSearch(event.target.value);
            setOffset(0);
          }}
        />
        <div
          className="flex max-h-64 flex-col gap-1 overflow-y-auto"
          role="group"
          aria-label={t("documents.excerpts.target")}
        >
          <Button
            variant={target === "new" ? "secondary" : "ghost"}
            aria-pressed={target === "new"}
            disabled={add.isPending}
            className="justify-start"
            onClick={() => setTarget("new")}
          >
            {t("documents.create")}
          </Button>
          {list.data?.items.map((doc) => (
            <Button
              key={doc.id}
              variant={target === doc.id ? "secondary" : "ghost"}
              aria-pressed={target === doc.id}
              disabled={add.isPending}
              className="h-auto justify-start py-2 text-start whitespace-normal"
              onClick={() => {
                if (target !== doc.id)
                  request.current.link = crypto.randomUUID();
                setTarget(doc.id);
                setTargetTitle(doc.title);
              }}
            >
              {doc.title}
            </Button>
          ))}
        </div>
        {target !== "new" &&
        !list.data?.items.some((doc) => doc.id === target) ? (
          <p className="text-label text-ink break-words">
            {t("documents.excerpts.selectedTarget", { title: targetTitle })}
          </p>
        ) : null}
        {list.isError ? (
          <p role="alert" className="text-destructive text-label">
            {list.error.message}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void list.refetch()}
            >
              {t("documents.retryLoad")}
            </Button>
          </p>
        ) : null}
        {list.isPending ? <p role="status">{t("documents.loading")}</p> : null}
        {(list.data?.total ?? 0) > 30 ? (
          <div className="flex gap-2">
            <Button
              variant="secondary"
              disabled={!offset || add.isPending}
              onClick={() => setOffset(offset - 30)}
            >
              {t("documents.previous")}
            </Button>
            <Button
              variant="secondary"
              disabled={offset + 30 >= (list.data?.total ?? 0) || add.isPending}
              onClick={() => setOffset(offset + 30)}
            >
              {t("documents.next")}
            </Button>
          </div>
        ) : null}
        {target === "new" ? (
          <Input
            aria-label={t("documents.title")}
            value={title}
            maxLength={200}
            disabled={add.isPending}
            onChange={(event) => {
              setCustomTitle(event.target.value);
              request.current.document = crypto.randomUUID();
            }}
          />
        ) : null}
        {add.isError ? (
          <p role="alert" className="text-destructive text-label">
            {add.error.message}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            variant="secondary"
            disabled={add.isPending}
            onClick={onClose}
          >
            {t("documents.excerpts.cancel")}
          </Button>
          <Button
            disabled={add.isPending || (target === "new" && !title.trim())}
            onClick={() => add.mutate()}
          >
            {t(
              add.isPending
                ? "documents.excerpts.adding"
                : "documents.excerpts.confirm",
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
