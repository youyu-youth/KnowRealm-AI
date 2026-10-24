import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { itemKey, type WorkbenchItem } from "@/features/chat/workbench/api";
import { WorkbenchObject } from "@/features/chat/workbench/WorkbenchObject";
import type { WorkbenchLayout } from "@/features/chat/workbench/workbenchStore";

export function WorkbenchViews({
  items,
  layout,
  sessionId,
  patch,
  move,
  locate,
  onEmptyFocus,
}: {
  items: WorkbenchItem[];
  layout: WorkbenchLayout;
  sessionId: string;
  patch: (patch: Partial<WorkbenchLayout>) => void;
  move: (from: string, to: string | number) => void;
  locate: (key: string) => void;
  onEmptyFocus: () => void;
}) {
  const { t } = useTranslation();
  const opened = layout.keys.map((key) =>
    items.find((item) => itemKey(item) === key),
  );
  return (
    <>
      {!layout.keys.length ? (
        <p className="text-body text-muted-foreground py-6">
          {t("chat.workbench.empty")}
        </p>
      ) : null}
      <div
        className="grid items-start gap-4"
        style={{
          gridTemplateColumns: layout.compare
            ? "repeat(auto-fit, minmax(min(100%, 26rem), 1fr))"
            : undefined,
        }}
      >
        {opened.map((item, index) =>
          item ? (
            <WorkbenchObject
              key={itemKey(item)}
              item={item}
              sessionId={sessionId}
              index={index}
              count={opened.length}
              focused={layout.focused === itemKey(item)}
              collapsed={layout.collapsed.includes(itemKey(item))}
              onMove={move}
              onCollapse={() =>
                patch({
                  collapsed: layout.collapsed.includes(itemKey(item))
                    ? layout.collapsed.filter((key) => key !== itemKey(item))
                    : [...layout.collapsed, itemKey(item)],
                })
              }
              onClose={() => {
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
              key={layout.keys[index]}
              role="status"
              className="border-border-subtle rounded-md border p-3"
            >
              {t("chat.workbench.unavailable")}
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t("chat.workbench.closeUnavailable")}
                onClick={() =>
                  patch({
                    keys: layout.keys.filter((_, i) => i !== index),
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
