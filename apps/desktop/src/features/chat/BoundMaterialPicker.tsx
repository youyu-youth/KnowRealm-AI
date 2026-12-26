import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { components } from "@knowrealm/api-types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { libraryApi } from "@/features/library/api/library";
import { libraryKeys } from "@/features/library/api/keys";
import { contextApi } from "@/features/chat/api/context";
import { useBoundInputStore } from "@/features/chat/boundInputStore";

export function BoundMaterialPicker({
  sessionId,
  disabled,
}: {
  sessionId: string;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [q, setQuery] = useState("");
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [selected, setSelected] = useState<{
    content: string;
    offset: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const items = useQuery({
    queryKey: libraryKeys.items({ q, limit: 50 }),
    queryFn: () => libraryApi.listItems({ q, limit: 50 }),
    enabled: open,
  });
  const records = useQuery({
    queryKey: [...libraryKeys.all, "records"],
    queryFn: libraryApi.listRecords,
    enabled: open,
  });
  const original = useInfiniteQuery({
    queryKey: ["bound-material", sessionId, sourceId],
    queryFn: ({ pageParam }) =>
      contextApi.readMaterial(sessionId, {
        source_id: sourceId ?? "",
        max_chars: 2400,
        cursor: pageParam || undefined,
      }),
    initialPageParam: "",
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    enabled: open && sourceId !== null,
    staleTime: 0,
    retry: false,
  });
  const pages = original.data?.pages ?? [];
  const result = pages[0];
  const content = pages.map((page) => page.content).join("");
  const remaining = pages[pages.length - 1]?.remaining ?? 0;
  const add = (snippet: boolean) => {
    if (!result || (snippet && !selected)) return;
    const previous = useBoundInputStore.getState().sessions[sessionId];
    const material: components["schemas"]["BoundMaterial"] = {
      source_id: result.source.source_id,
      source_version: result.source.version,
      offset: 0,
      ...(snippet && selected ? selected : {}),
    };
    const materials = previous?.input.materials ?? [];
    if (
      materials.length >= 8 &&
      !materials.some((item) => item.source_id === material.source_id)
    ) {
      setError(t("chat.bound.materialLimit"));
      return;
    }
    useBoundInputStore.getState().set(sessionId, {
      ...previous,
      persistent: previous?.persistent ?? false,
      input: {
        ...previous?.input,
        materials: [
          ...materials.filter((item) => item.source_id !== material.source_id),
          material,
        ],
      },
      materialTitles: {
        ...previous?.materialTitles,
        [material.source_id]: result.source.title,
      },
    });
    setOpen(false);
  };
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled}
        onClick={() => {
          setOpen(true);
          setSourceId(null);
          setSelected(null);
          setError(null);
        }}
      >
        {t("chat.bound.addMaterial")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-surface-overlay [&_[data-slot=dialog-close]]:bg-secondary [&_button]:border-0 [&_button]:disabled:opacity-100">
          <DialogHeader>
            <DialogTitle>{t("chat.bound.addMaterial")}</DialogTitle>
          </DialogHeader>
          <Input
            aria-label={t("chat.bound.searchMaterial")}
            placeholder={t("chat.bound.searchMaterial")}
            value={q}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
            {(items.data?.items ?? []).map((item) => (
              <Button
                key={item.id}
                variant="secondary"
                className="h-auto justify-start text-left whitespace-normal"
                onClick={() => {
                  setSelected(null);
                  setSourceId(`library:${item.id}`);
                }}
              >
                {item.title}
              </Button>
            ))}
            {(records.data ?? [])
              .filter((record) =>
                record.title.toLowerCase().includes(q.toLowerCase()),
              )
              .slice(0, 50)
              .map((record) => (
                <Button
                  key={record.id}
                  variant="secondary"
                  className="h-auto justify-start text-left whitespace-normal"
                  onClick={() => {
                    setSelected(null);
                    setSourceId(`record:${record.id}`);
                  }}
                >
                  {record.title}
                </Button>
              ))}
          </div>
          {items.isError || records.isError || original.isError || error ? (
            <p role="alert" className="text-destructive text-label">
              {error ??
                original.error?.message ??
                items.error?.message ??
                records.error?.message}
            </p>
          ) : null}
          {original.isError ? (
            <Button
              variant="secondary"
              disabled={original.isFetching}
              onClick={() =>
                void (original.isFetchNextPageError
                  ? original.fetchNextPage()
                  : original.refetch())
              }
            >
              {t("chat.retry")}
            </Button>
          ) : null}
          {sourceId && original.isPending ? (
            <p role="status">{t("chat.loading")}</p>
          ) : null}
          {result && sourceId ? (
            <>
              <Textarea
                readOnly
                rows={6}
                value={content}
                aria-label={t("chat.bound.materialPreview")}
                className="text-body bg-surface-subtle max-h-56 overflow-y-auto p-3 break-words whitespace-pre-wrap"
                onSelect={(event) => {
                  const {
                    value,
                    selectionStart: start,
                    selectionEnd: end,
                  } = event.currentTarget;
                  setSelected(
                    end > start
                      ? {
                          content: value.slice(start, end),
                          offset:
                            result.offset + [...value.slice(0, start)].length,
                        }
                      : null,
                  );
                }}
              />
              {original.hasNextPage && !original.isError ? (
                <Button
                  variant="secondary"
                  disabled={original.isFetching}
                  onClick={() => void original.fetchNextPage()}
                >
                  {original.isFetchingNextPage
                    ? t("chat.loading")
                    : t("chat.bound.readMore", { count: remaining })}
                </Button>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => add(false)}>
                  {t("chat.bound.addWhole")}
                </Button>
                <Button
                  variant="secondary"
                  disabled={!selected}
                  onClick={() => add(true)}
                >
                  {t("chat.bound.addSnippet")}
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
