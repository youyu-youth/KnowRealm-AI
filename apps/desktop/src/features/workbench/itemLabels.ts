import type { TFunction } from "i18next";
import type { WorkbenchItem } from "@/features/workbench/api";

export function itemTitle(item: WorkbenchItem, t: TFunction): string {
  if (
    ["OP_PLAN_DRAFT_UPDATE", "OP_PLAN_DRAFT_REWRITE"].includes(
      item.proposal_type ?? "",
    )
  )
    return t("chat.planChanges.title");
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
