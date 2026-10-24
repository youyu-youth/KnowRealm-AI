import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { itemKey } from "@/features/chat/workbench/api";
import { useWorkbench } from "@/features/chat/workbench/WorkbenchContext";
import { itemTitle, itemStatus } from "@/features/chat/workbench/itemLabels";

export function ChatPlanSummaries({ messageId }: { messageId?: string }) {
  const { t } = useTranslation();
  const workspace = useWorkbench();
  if (!workspace) return null;
  const items = workspace.items.filter(
    (item) =>
      ["proposal", "run", "generation"].includes(item.kind) &&
      (messageId ? item.message_id === messageId : !item.message_id),
  );
  if (!items.length) return null;
  return (
    <ul aria-label={t("chat.workbench.results")} className="grid gap-2 py-2">
      {items.map((item) => (
        <li
          key={itemKey(item)}
          className="border-border-subtle flex min-w-0 flex-wrap items-center gap-2 border-l-2 pl-3"
        >
          <span className="text-label min-w-0 flex-1 break-words">
            {itemTitle(item, t)}
          </span>
          <span className="text-label text-muted-foreground">
            {itemStatus(item, t)}
          </span>
          <Button
            size="xs"
            variant="outline"
            onClick={() => workspace.openItem(itemKey(item))}
          >
            {t("chat.workbench.openItem")}
          </Button>
        </li>
      ))}
    </ul>
  );
}
