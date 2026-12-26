import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { documentApi, documentListKey } from "@/features/documents/api";
import { loadDefaultDocumentTitle } from "@/features/documents/defaultDocumentTitle";
import { workbenchKey, type WorkbenchItem } from "@/features/workbench/api";
import type { components } from "@knowrealm/api-types";

export function CreateDocumentButton({
  sessionId,
  onOpen,
}: {
  sessionId: string;
  onOpen: (key: string) => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const open = useRef(onOpen);
  useEffect(() => {
    open.current = onOpen;
  }, [onOpen]);
  const request = useRef<{
    request_id: string;
    title: string;
    session_id: string;
  } | null>(null);
  const create = useMutation({
    mutationFn: async () => {
      request.current ??= {
        request_id: crypto.randomUUID(),
        title: await loadDefaultDocumentTitle(client, sessionId, t),
        session_id: sessionId,
      };
      return documentApi.create(request.current);
    },
    onSuccess: async (document) => {
      request.current = null;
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
              (value) => value.id !== document.id,
            ),
            item,
          ],
        }),
      );
      // 打开函数会在目录缓存更新后的下一帧读取真实对象。
      requestAnimationFrame(() => open.current(`document:${document.id}`));
      await Promise.all([
        client.invalidateQueries({ queryKey: workbenchKey(sessionId) }),
        client.invalidateQueries({ queryKey: documentListKey }),
      ]);
    },
  });
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        className="workbench-create"
        disabled={create.isPending}
        onClick={() => create.mutate()}
      >
        <FilePlus2 aria-hidden="true" />
        {t("documents.create")}
      </Button>
      {create.isError ? (
        <span role="alert" className="text-destructive text-label">
          {create.error.message}
        </span>
      ) : null}
    </div>
  );
}
