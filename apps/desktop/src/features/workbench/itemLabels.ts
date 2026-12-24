import {
  CalendarDays,
  FileText,
  ListChecks,
  ListTree,
  Sparkles,
  Target,
} from "lucide-react";
import type { TFunction } from "i18next";
import type { WorkbenchItem } from "@/features/workbench/api";
import { documentChangeTypes } from "@/features/documents/api";

export const itemIcons = {
  goal: Target,
  plan: CalendarDays,
  proposal: ListChecks,
  run: ListTree,
  generation: Sparkles,
  document: FileText,
} satisfies Record<WorkbenchItem["kind"], typeof FileText>;

export function itemTitle(item: WorkbenchItem, t: TFunction): string {
  if (documentChangeTypes.has(item.proposal_type ?? ""))
    return t("documents.aiEdit.itemTitle", { title: item.title });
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
