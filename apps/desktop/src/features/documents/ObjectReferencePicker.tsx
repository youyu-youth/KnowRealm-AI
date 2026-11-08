import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { draggable } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppTooltip } from "@/components/common/AppTooltip";
import {
  objectReferenceApi,
  objectReferenceSources,
  type ObjectReference,
} from "@/features/documents/objectReferences";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";

export function ObjectReferencePicker({
  onInsert,
}: {
  onInsert: (reference: ObjectReference) => void;
}) {
  const { t } = useTranslation();
  const searchId = useId();
  const workspace = useWorkbench();
  const [query, setQuery] = useState("");
  const found = useQuery({
    queryKey: ["document-object-references", workspace?.sessionId, query],
    queryFn: () => objectReferenceApi.list(query, workspace?.sessionId),
  });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const buttons = root.current?.querySelectorAll<HTMLButtonElement>(
      "[data-reference-source]",
    );
    const cleanups = Array.from(buttons ?? []).map((element, index) => {
      const reference = found.data?.items[index];
      if (!reference) return () => {};
      objectReferenceSources.set(element, reference);
      const cleanup = draggable({
        element,
        getInitialData: () => ({ type: "document-object-reference" }),
      });
      return () => {
        cleanup();
        objectReferenceSources.delete(element);
      };
    });
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [found.data]);
  return (
    <div
      ref={root}
      className="bg-surface-subtle w-full p-3"
      role="group"
      aria-label={t("documents.references.picker")}
    >
      <Label htmlFor={searchId}>{t("documents.references.search")}</Label>
      <Input
        id={searchId}
        className="mt-2"
        value={query}
        maxLength={200}
        onChange={(event) => setQuery(event.target.value)}
      />
      {found.isError ? (
        <p role="alert" className="text-destructive text-label mt-2">
          {found.error.message}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void found.refetch()}
          >
            {t("documents.retryLoad")}
          </Button>
        </p>
      ) : null}
      {found.isPending ? <p role="status">{t("documents.loading")}</p> : null}
      <ul className="mt-2 max-h-64 overflow-y-auto">
        {found.data?.items.map((reference) => (
          <li
            key={`${reference.kind}:${reference.object_id}`}
            className="flex min-w-0 items-center gap-2 py-1"
          >
            <AppTooltip
              label={t("documents.references.dragObject", {
                title: reference.title,
              })}
            >
              <Button
                data-reference-source
                variant="ghost"
                size="icon"
                aria-label={t("documents.references.dragObject", {
                  title: reference.title,
                })}
                className="shrink-0 cursor-grab"
              >
                <GripVertical aria-hidden="true" />
              </Button>
            </AppTooltip>
            <span className="text-label text-muted-foreground shrink-0">
              {t(`documents.references.${reference.kind}`)}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-auto min-w-0 flex-1 justify-start text-left break-words whitespace-normal"
              aria-label={t("documents.references.insertObject", {
                title: reference.title,
              })}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onInsert(reference)}
            >
              {reference.title}
            </Button>
          </li>
        ))}
      </ul>
      {found.data && !found.data.items.length ? (
        <p role="status" className="text-label text-muted-foreground">
          {t("documents.references.empty")}
        </p>
      ) : null}
      {found.data?.truncated ? (
        <p role="status" className="text-label text-muted-foreground">
          {t("documents.references.truncated")}
        </p>
      ) : null}
    </div>
  );
}
