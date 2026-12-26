import type { components } from "@knowrealm/api-types";
import type { PlanDraftContent } from "@/features/workbench/planDraftApi";

export type DraftItem = components["schemas"]["PlanDraftEditItem"];
export type FlatEntry = {
  phaseTitle: string;
  phaseIndex: number;
  item: DraftItem;
};

/** 载荷 phases → 摊平条目（编辑与排序的全列表视角）。形状漂变时返回空。 */
export function flatten(payload: PlanDraftContent): FlatEntry[] {
  return payload.phases.flatMap((phase, phaseIndex) =>
    phase.items.map((item) => ({ phaseTitle: phase.title, phaseIndex, item })),
  );
}

/** 编辑后载荷的计划项计数（确认按钮的零项守卫）。 */
export function planDraftItemCount(payload: PlanDraftContent): number {
  return flatten(payload).length;
}
