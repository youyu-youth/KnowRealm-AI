import type { TFunction } from "i18next";
import type { WorkbenchItem } from "@/features/chat/workbench/api";

export function itemTitle(item: WorkbenchItem, t: TFunction): string {
  const title = item.title || t(`chat.workbench.kind.${item.kind}`);
  return item.version == null
    ? title
    : t("chat.workbench.versionTitle", { title, version: item.version });
}

export function itemStatus(item: WorkbenchItem, t: TFunction): string {
  return t(`chat.workbench.status.${item.status}`, {
    defaultValue: item.status,
  });
}
