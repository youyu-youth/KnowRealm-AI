import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  draggable,
  dropTargetForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { ChevronDown, GripVertical, X, ArrowUp, ArrowDown } from "lucide-react";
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
        "workbench-sheet border-border-subtle focus-visible:outline-chat-accent @container min-w-0 scroll-mt-3 border-t focus-visible:outline-2",
        focused && "border-chat-accent/50",
        over && "outline-chat-accent outline-2",
      )}
    >
      <header
        className={cn(
          "border-border-subtle bg-surface-subtle flex min-w-0 flex-wrap items-center gap-1 border-b px-2 py-1.5 select-none",
          focused && "bg-chat-accent-soft",
        )}
      >
        <Button
          ref={handle}
          size="icon-sm"
          variant="ghost"
          className="text-muted-foreground cursor-grab active:cursor-grabbing"
          aria-label={t("chat.workbench.reorder", { title })}
        >
          <GripVertical aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onCollapse}
          aria-expanded={!collapsed}
          className="aria-expanded:hover:bg-muted/60 h-auto min-h-8 min-w-0 flex-1 cursor-pointer justify-start gap-2 px-1.5 py-1.5 text-left transition-colors aria-expanded:bg-transparent motion-reduce:transition-none"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "text-ink-muted transition-transform duration-150 motion-reduce:transition-none",
              focused && "text-chat-accent",
              collapsed && "-rotate-90",
            )}
          />
          <span
            className="text-section font-section text-ink-strong line-clamp-2 break-words whitespace-normal"
            title={title}
          >
            {title}
          </span>
        </Button>
        <StatusTag className="bg-paper ml-auto h-5 px-1.5 text-xs">
          {itemStatus(item, t)}
        </StatusTag>
        <div className="flex shrink-0 items-center">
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
          item.kind !== "document" && "px-3 py-4 @sm:px-4",
        )}
      >
        <WorkbenchItemView item={item} sessionId={sessionId} />
      </div>
    </section>
  );
}
