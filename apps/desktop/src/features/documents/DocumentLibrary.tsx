import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Files } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DocumentLibraryRow } from "@/features/documents/DocumentLibraryRow";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { documentApi, documentListKey } from "@/features/documents/api";
import { useDocumentManagement } from "@/features/documents/useDocumentManagement";

export function DocumentLibrary({
  sessionId,
  onOpen,
}: {
  sessionId?: string;
  onOpen?: (key: string) => void;
}) {
  const { t } = useTranslation();
  const openDocument = useRef(onOpen);
  useEffect(() => {
    openDocument.current = onOpen;
  }, [onOpen]);
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"CURRENT" | "ALL" | "DELETED">(
    sessionId ? "CURRENT" : "ALL",
  );
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const manage = useDocumentManagement();
  const list = useQuery({
    queryKey: [...documentListKey, scope, search, sessionId, offset],
    queryFn: () => documentApi.list(scope, search, sessionId, offset),
    enabled: open,
  });
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Files aria-hidden="true" />
        {t("documents.library")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-surface-overlay [&_button:disabled]:bg-surface-subtle [&_button:disabled]:text-muted-foreground [&_button]:border-0 [&_button]:disabled:opacity-100">
          <DialogHeader>
            <DialogTitle>{t("documents.library")}</DialogTitle>
          </DialogHeader>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={t("documents.scope")}
          >
            {(["CURRENT", "ALL", "DELETED"] as const)
              .filter((value) => value !== "CURRENT" || sessionId)
              .map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant={scope === value ? "default" : "secondary"}
                  aria-pressed={scope === value}
                  onClick={() => {
                    setScope(value);
                    setOffset(0);
                  }}
                >
                  {t(`documents.scopes.${value}`)}
                </Button>
              ))}
          </div>
          <Input
            aria-label={t("documents.search")}
            placeholder={t("documents.search")}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setOffset(0);
            }}
          />
          <div className="max-h-96 min-h-32 overflow-y-auto">
            {list.isPending ? (
              <p role="status">{t("documents.loading")}</p>
            ) : list.isError ? (
              <div role="alert">
                <p>{list.error.message}</p>
                <Button variant="secondary" onClick={() => void list.refetch()}>
                  {t("documents.retryLoad")}
                </Button>
              </div>
            ) : list.data.items.length ? (
              <ul className="flex flex-col gap-1">
                {list.data.items.map((doc) => (
                  <DocumentLibraryRow
                    key={doc.id}
                    document={doc}
                    deleted={scope === "DELETED"}
                    disabled={manage.isPending}
                    onNavigate={() => setOpen(false)}
                    onRestore={() =>
                      manage.mutate({
                        id: doc.id,
                        action: "restore",
                        base_revision: doc.revision,
                      })
                    }
                    onOpen={
                      onOpen && sessionId
                        ? () =>
                            manage.mutate(
                              {
                                id: doc.id,
                                action: "link",
                                base_revision: doc.revision,
                                session_id: sessionId,
                              },
                              {
                                onSuccess: () => {
                                  requestAnimationFrame(() =>
                                    openDocument.current?.(
                                      `document:${doc.id}`,
                                    ),
                                  );
                                  setOpen(false);
                                },
                              },
                            )
                        : undefined
                    }
                  />
                ))}
              </ul>
            ) : (
              <p className="text-body text-muted-foreground py-8 text-center">
                {t("documents.empty")}
              </p>
            )}
          </div>
          {manage.isError ? (
            <p role="alert" className="text-destructive text-label">
              {manage.error.message}
            </p>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!offset || list.isFetching}
              onClick={() => setOffset(Math.max(0, offset - 30))}
            >
              {t("documents.previous")}
            </Button>
            <span className="text-label text-muted-foreground tabular-nums">
              {t("documents.total", { count: list.data?.total ?? 0 })}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={
                !list.data || offset + 30 >= list.data.total || list.isFetching
              }
              onClick={() => setOffset(offset + 30)}
            >
              {t("documents.next")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
