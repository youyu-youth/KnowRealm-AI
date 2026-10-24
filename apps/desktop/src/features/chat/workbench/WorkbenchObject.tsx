import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  draggable,
  dropTargetForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { ChevronDown, GripVertical, X, ArrowUp, ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { WorkbenchItem } from "@/features/chat/workbench/api";
import { itemKey } from "@/features/chat/workbench/api";
import { itemTitle, itemStatus } from "@/features/chat/workbench/itemLabels";
import { WorkbenchItemView } from "@/features/chat/workbench/WorkbenchItemView";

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
        "bg-surface-raised border-border-subtle focus-visible:ring-ring min-w-0 rounded-md border focus-visible:ring-2",
        (focused || over) && "border-ring",
      )}
    >
      <header className="bg-surface-subtle flex min-w-0 flex-wrap items-center gap-1 rounded-t-md px-2 py-2">
        <Button
          ref={handle}
          size="icon-xs"
          variant="ghost"
          aria-label={t("chat.workbench.reorder", { title })}
        >
          <GripVertical aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onCollapse}
          aria-expanded={!collapsed}
          className="min-w-0 flex-1 justify-start"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn(collapsed && "-rotate-90")}
          />
          <span className="truncate">{title}</span>
        </Button>
        <span className="text-label text-muted-foreground">
          {itemStatus(item, t)}
        </span>
        <Button
          size="icon-xs"
          variant="ghost"
          disabled={index === 0}
          aria-label={t("chat.workbench.moveUp", { title })}
          onClick={() => onMove(key, index - 1)}
        >
          <ArrowUp aria-hidden="true" />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          disabled={index === count - 1}
          aria-label={t("chat.workbench.moveDown", { title })}
          onClick={() => onMove(key, index + 1)}
        >
          <ArrowDown aria-hidden="true" />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={onClose}
          aria-label={t("chat.workbench.closeItem", { title })}
        >
          <X aria-hidden="true" />
        </Button>
      </header>
      <div hidden={collapsed} className="min-w-0 p-4">
        <WorkbenchItemView item={item} sessionId={sessionId} />
      </div>
    </section>
  );
}
