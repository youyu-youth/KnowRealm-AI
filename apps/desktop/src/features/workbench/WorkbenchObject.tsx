import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  draggable,
  dropTargetForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { ChevronUp, GripVertical, X, ArrowUp, ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusTag } from "@/components/common/StatusTag";
import { cn } from "@/lib/utils";
import type { WorkbenchItem } from "@/features/workbench/api";
import { itemKey } from "@/features/workbench/api";
import { itemTitle, itemStatus } from "@/features/workbench/itemLabels";
import { WorkbenchItemView } from "@/features/workbench/WorkbenchItemView";

export function WorkbenchObject({
  item,
  sessionId,
  collapsed,
  focused,
  onCollapse,
  onClose,
  onMove,
  index,
  count,
  hidden = false,
}: {
  item: WorkbenchItem;
  sessionId: string;
  collapsed: boolean;
  focused: boolean;
  onCollapse: () => void;
  onClose: () => void;
  onMove: (from: string, to: string | number) => void;
  index: number;
  count: number;
  hidden?: boolean;
}) {
  const { t } = useTranslation();
  const element = useRef<HTMLElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState(false);
  const key = itemKey(item);
  useEffect(() => {
    if (hidden || !element.current || !handle.current) return;
    return combine(
      draggable({
        element: element.current,
        dragHandle: handle.current,
        getInitialData: () => ({ type: "workbench-view", sessionId, key }),
      }),
      dropTargetForElements({
        element: element.current,
        canDrop: ({ source }) =>
          source.data.type === "workbench-view" &&
          source.data.sessionId === sessionId &&
          source.data.key !== key,
        onDragEnter: () => setOver(true),
        onDragLeave: () => setOver(false),
        onDrop: ({ source }) => {
          setOver(false);
          if (typeof source.data.key === "string") onMove(source.data.key, key);
        },
      }),
    );
  }, [key, sessionId, onMove, hidden]);
  const title = itemTitle(item, t);
  const heading =
    !collapsed &&
    (item.kind === "document" ||
      item.kind === "goal" ||
      item.proposal_type === "OP_PLAN_CONFIRM" ||
      item.proposal_type === "OP_PLAN_REGENERATE")
      ? t(`chat.workbench.kind.${item.kind}`)
      : title;
  return (
    <section
      hidden={hidden}
      ref={element}
      id={`workbench-${key}`}
      tabIndex={-1}
      aria-label={title}
      role="region"
      data-workbench-key={key}
      className={cn(
        "workbench-sheet bg-surface-raised focus-visible:outline-workbench-accent @container min-w-0 scroll-mt-3 focus-visible:outline-2 focus-visible:-outline-offset-2",
        over && "outline-workbench-accent outline-2",
      )}
    >
      <header
        className={cn(
          "workbench-sheet-header border-border-subtle text-ink flex min-w-0 flex-wrap items-center gap-1 border-b px-2 py-1 select-none @lg:px-4",
          collapsed && "border-b-0",
          focused && "workbench-sheet-header-active",
        )}
      >
        <Button
          ref={handle}
          size="icon-sm"
          variant="ghost"
          className={cn(
            "cursor-grab active:cursor-grabbing",
            count < 2 && "hidden",
          )}
          aria-label={t("chat.workbench.reorder", { title })}
        >
          <GripVertical aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onCollapse}
          aria-label={heading === title ? title : `${heading}: ${title}`}
          aria-expanded={!collapsed}
          className="aria-expanded:hover:bg-muted h-auto min-h-8 min-w-0 flex-1 cursor-pointer justify-between gap-2 px-1.5 py-1 text-left aria-expanded:bg-transparent motion-reduce:transition-none"
        >
          <span
            className={cn(
              "font-section line-clamp-2 wrap-anywhere whitespace-normal",
              item.kind !== "document" &&
                "font-course-display text-base @lg:text-lg",
            )}
            title={title}
          >
            {heading}
          </span>
          <ChevronUp
            aria-hidden="true"
            className={cn(collapsed && "rotate-180")}
          />
        </Button>
        <StatusTag className="text-muted-foreground ml-auto h-5 bg-transparent px-1.5 text-xs">
          {itemStatus(item, t)}
        </StatusTag>
        <div className="flex shrink-0 items-center">
          {count > 1 ? (
            <>
              <Button
                size="icon-sm"
                variant="ghost"
                className="cursor-pointer motion-reduce:transition-none"
                disabled={index === 0}
                aria-label={t("chat.workbench.moveUp", { title })}
                onClick={() => onMove(key, index - 1)}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                className="cursor-pointer motion-reduce:transition-none"
                disabled={index === count - 1}
                aria-label={t("chat.workbench.moveDown", { title })}
                onClick={() => onMove(key, index + 1)}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
            </>
          ) : null}
          <Button
            size="icon-sm"
            variant="ghost"
            className="hover:bg-danger-soft hover:text-destructive cursor-pointer motion-reduce:transition-none"
            onClick={onClose}
            aria-label={t("chat.workbench.closeItem", { title })}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </header>
      <div
        hidden={collapsed}
        className={cn(
          "min-w-0",
          item.kind !== "document" && "px-4 py-5 @lg:px-7 @3xl:px-10",
        )}
      >
        <WorkbenchItemView item={item} sessionId={sessionId} />
      </div>
    </section>
  );
}
