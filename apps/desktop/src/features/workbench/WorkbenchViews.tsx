import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PanelsTopLeft, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyHeader,
  EmptyDescription,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { itemKey, type WorkbenchItem } from "@/features/workbench/api";
import { WorkbenchObject } from "@/features/workbench/WorkbenchObject";
import type { WorkbenchLayout } from "@/features/workbench/workbenchStore";
import { useDocumentLeave } from "@/features/documents/useDocumentLeave";

export function WorkbenchViews({
  items,
  layout,
  sessionId,
  patch,
  move,
  locate,
  rememberPosition,
  onEmptyFocus,
}: {
  items: WorkbenchItem[];
  layout: WorkbenchLayout;
  sessionId: string;
  patch: (patch: Partial<WorkbenchLayout>) => void;
  move: (from: string, to: string | number) => void;
  locate: (key: string) => void;
  rememberPosition: (key: string) => void;
  onEmptyFocus: () => void;
}) {
  const { t } = useTranslation();
  const confirmDocumentLeave = useDocumentLeave();
  // 关闭提案只隐藏，保留本会话未提交的编辑；工作台卸载时释放。
  const [retainedKeys, setRetainedKeys] = useState<string[]>([]);
  const viewKeys = [
    ...layout.keys,
    ...retainedKeys.filter((key) => !layout.keys.includes(key)),
  ];
  const views = viewKeys.map((key) =>
    items.find((item) => itemKey(item) === key),
  );
  return (
    <>
      {!layout.keys.length ? (
        <Empty className="min-h-72 border-0">
          <EmptyHeader className="gap-2.5">
            <EmptyMedia
              variant="icon"
              className="text-workbench-accent mb-1 bg-transparent"
            >
              <PanelsTopLeft aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle className="text-ink-strong text-base">
              {t("chat.workbench.emptyTitle")}
            </EmptyTitle>
            <EmptyDescription>
              {t(
                items.length
                  ? "chat.workbench.empty"
                  : "chat.workbench.emptyNew",
              )}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
      <div
        className={
          layout.keys.length > 1
            ? "workbench-sheets grid items-start gap-5 p-4 @3xl:p-6"
            : "workbench-sheets grid items-start p-3 @3xl:p-5"
        }
        style={{
          gridTemplateColumns: layout.compare
            ? "repeat(auto-fit, minmax(min(100%, 26rem), 1fr))"
            : undefined,
        }}
      >
        {views.map((item, index) =>
          item ? (
            <WorkbenchObject
              key={itemKey(item)}
              item={item}
              sessionId={sessionId}
              index={index}
              count={layout.keys.length}
              hidden={!layout.keys.includes(itemKey(item))}
              focused={layout.focused === itemKey(item)}
              collapsed={layout.collapsed.includes(itemKey(item))}
              onMove={move}
              onCollapse={() => {
                if (layout.collapsed.includes(itemKey(item)))
                  locate(itemKey(item));
                else rememberPosition(itemKey(item));
                patch({
                  collapsed: layout.collapsed.includes(itemKey(item))
                    ? layout.collapsed.filter((key) => key !== itemKey(item))
                    : [...layout.collapsed, itemKey(item)],
                });
              }}
              onClose={async () => {
                if (
                  item.kind === "document" &&
                  !(await confirmDocumentLeave([item.id]))
                )
                  return;
                rememberPosition(itemKey(item));
                if (item.kind === "proposal" || item.kind === "document")
                  setRetainedKeys((keys) =>
                    keys.includes(itemKey(item))
                      ? keys
                      : [...keys, itemKey(item)],
                  );
                const remaining = layout.keys.filter(
                  (key) => key !== itemKey(item),
                );
                patch({
                  keys: remaining,
                  collapsed: layout.collapsed.filter(
                    (key) => key !== itemKey(item),
                  ),
                  focused:
                    remaining[Math.min(index, remaining.length - 1)] ?? null,
                });
                if (remaining.length)
                  locate(remaining[Math.min(index, remaining.length - 1)]);
                else onEmptyFocus();
              }}
            />
          ) : (
            <div
              key={viewKeys[index]}
              hidden={!layout.keys.includes(viewKeys[index])}
              role="status"
              className="bg-surface-subtle text-body text-muted-foreground flex items-center justify-between gap-3 rounded-md p-4"
            >
              {t("chat.workbench.unavailable")}
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t("chat.workbench.closeUnavailable")}
                onClick={() =>
                  patch({
                    keys: layout.keys.filter((key) => key !== viewKeys[index]),
                  })
                }
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          ),
        )}
      </div>
    </>
  );
}
