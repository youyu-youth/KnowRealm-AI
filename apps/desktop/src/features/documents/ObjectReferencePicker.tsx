import { useEffect, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { draggable } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { GripVertical, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  const search = t("documents.references.search");
  const workspace = useWorkbench();
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState(false);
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
        onDragStart: () => setDragging(true),
        onDrop: () => setDragging(false),
      });
      return () => {
        cleanup();
        objectReferenceSources.delete(element);
      };
    });
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [found.data]);
  return (
    <Popover.Positioner
      positionMethod="fixed"
      collisionAvoidance={{ align: "shift", fallbackAxisSide: "none" }}
      collisionPadding={24}
      sideOffset={6}
      className={dragging ? "invisible" : "z-50 data-[anchor-hidden]:invisible"}
    >
      <Popover.Popup
        ref={root}
        className="document-overlay flex max-h-(--available-height) w-md max-w-[min(var(--available-width),90cqi)] flex-col overflow-hidden outline-none"
        aria-label={t("documents.references.picker")}
        onKeyDown={(event) => {
          if (
            event.nativeEvent.isComposing ||
            !["ArrowDown", "ArrowUp"].includes(event.key)
          )
            return;
          const items = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              "input, [data-insert]",
            ),
          );
          const next =
            items.indexOf(event.target as HTMLElement) +
            (event.key === "ArrowDown" ? 1 : -1);
          event.preventDefault();
          items[next]?.focus();
        }}
      >
        <div className="border-border-subtle text-muted-foreground flex items-center gap-2 border-b px-3 py-2">
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <Input
            aria-label={search}
            placeholder={search}
            className="text-ink caret-workbench-accent h-7 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
            value={query}
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Popover.Close className="text-label border-border hover:bg-surface-subtle rounded border px-1.5">
            Esc
          </Popover.Close>
        </div>
        {found.isError ? (
          <p role="alert" className="text-destructive text-label p-3">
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
        {found.isPending ? (
          <p
            role="status"
            className="text-muted-foreground text-body p-4 text-center"
          >
            {t("documents.loading")}
          </p>
        ) : null}
        <ul className="max-h-80 overflow-y-auto overscroll-contain p-1 empty:hidden">
          {found.data?.items.map((reference) => (
            <li
              key={`${reference.kind}:${reference.object_id}`}
              className="hover:bg-workbench-accent-soft focus-within:bg-workbench-accent-soft flex min-w-0 items-center rounded-md px-1"
            >
              <AppTooltip
                label={t("documents.references.dragObject", {
                  title: reference.title,
                })}
              >
                <Button
                  data-reference-source
                  tabIndex={-1}
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("documents.references.dragObject", {
                    title: reference.title,
                  })}
                  className="text-muted-foreground cursor-grab! active:cursor-grabbing!"
                >
                  <GripVertical aria-hidden="true" />
                </Button>
              </AppTooltip>
              <Button
                data-insert
                variant="ghost"
                size="sm"
                className="text-body h-auto min-w-0 flex-1 justify-between gap-3 px-2 py-2 text-left font-normal whitespace-normal hover:bg-transparent focus-visible:ring-0 dark:hover:bg-transparent"
                aria-label={t("documents.references.insertObject", {
                  title: reference.title,
                })}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onInsert(reference)}
              >
                <span className="wrap-anywhere">{reference.title}</span>
                <span className="text-label text-muted-foreground shrink-0">
                  {t(`documents.references.${reference.kind}`)}
                </span>
              </Button>
            </li>
          ))}
        </ul>
        {found.data && !found.data.items.length ? (
          <p
            role="status"
            className="text-body text-muted-foreground p-5 text-center"
          >
            {t("documents.references.empty")}
          </p>
        ) : null}
        {found.data?.truncated ? (
          <p
            role="status"
            className="text-label text-muted-foreground border-border-subtle border-t px-4 py-2"
          >
            {t("documents.references.truncated")}
          </p>
        ) : null}
      </Popover.Popup>
    </Popover.Positioner>
  );
}
