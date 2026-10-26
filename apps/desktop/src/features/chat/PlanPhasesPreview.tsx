import type { TFunction } from "i18next";
import {
  PLAN_ITEM_TYPE_KEYS,
  isPlanItemType,
} from "@/features/learningPlan/planItemTypes";
import {
  arrayField,
  fieldString,
  fieldNumber,
  excerpt,
} from "./proposalFields";
type PreviewFieldsProps = {
  payload: Record<string, unknown>;
  snapshot: Record<string, unknown> | null;
  t: TFunction;
};

export function PlanPhasesPreview({
  payload,
  snapshot,
  t,
  lockedBadge = false,
}: PreviewFieldsProps & { lockedBadge?: boolean }) {
  const phases = arrayField(payload, "phases");
  const items = phases.flatMap((phase) => arrayField(phase, "items"));
  const dates = items
    .map((item) => fieldString(item, "scheduled_date"))
    .filter((value): value is string => value !== null)
    .sort();
  const totalMinutes = items.reduce(
    (total, item) => total + (fieldNumber(item, "estimated_minutes") ?? 0),
    0,
  );
  const dailyLimit = fieldNumber(payload, "daily_limit_minutes");
  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        <span className="text-label text-ink min-w-0 font-medium break-words">
          {excerpt(fieldString(snapshot, "title") ?? "", 60) ||
            fieldString(payload, "goal_id")}
        </span>
        <span className="text-label text-muted-foreground">
          {fieldString(snapshot, "course_name") ?? ""}
        </span>
      </div>
      <p className="text-label text-muted-foreground">
        {dates.length > 0
          ? t("chat.operationProposal.planConfirm.scheduleSummary", {
              count: items.length,
              minutes: totalMinutes,
              from: dates[0],
              to: dates[dates.length - 1],
            })
          : t("chat.operationProposal.planConfirm.scheduleEmpty")}
      </p>
      {dailyLimit !== null ? (
        <p className="text-label text-muted-foreground">
          {t("chat.planDraft.activeLimit", { limit: dailyLimit })}
        </p>
      ) : null}
      {phases.map((phase, phaseIndex) => (
        <div key={phaseIndex} className="flex flex-col gap-1">
          <p className="text-label text-ink-muted font-medium">
            {excerpt(fieldString(phase, "title") ?? "", 40) ||
              t("chat.operationProposal.planConfirm.unnamedPhase")}
          </p>
          <ul className="flex flex-col gap-1">
            {arrayField(phase, "items").map((item, itemIndex) => {
              const itemType = fieldString(item, "action_type");
              const minutes = fieldNumber(item, "estimated_minutes");
              const reason = fieldString(item, "reason");
              const locked = item.user_locked === true;
              return (
                <li
                  key={itemIndex}
                  className="text-label text-ink-muted flex flex-col gap-0.5"
                >
                  <span className="flex flex-wrap items-baseline gap-x-1.5">
                    <span className="text-ink-faint tabular-nums">
                      {fieldString(item, "scheduled_date")?.slice(5) ?? ""}
                    </span>
                    <span className="min-w-0 break-words">
                      {fieldString(item, "title") ? (
                        <span className="mr-1 font-medium">
                          {fieldString(item, "title")}
                        </span>
                      ) : null}
                      {fieldString(item, "content") ?? ""}
                    </span>
                    {minutes !== null ? (
                      <span className="text-ink-faint shrink-0">
                        {t("chat.operationProposal.planFields.minutesValue", {
                          count: minutes,
                        })}
                      </span>
                    ) : null}
                    {itemType !== null && isPlanItemType(itemType) ? (
                      <span className="text-ink-faint shrink-0">
                        {t(PLAN_ITEM_TYPE_KEYS[itemType])}
                      </span>
                    ) : null}
                    {lockedBadge && locked ? (
                      <span className="text-ink-faint shrink-0">
                        {t("chat.operationProposal.planRegenerate.lockedBadge")}
                      </span>
                    ) : null}
                  </span>
                  {reason !== null ? (
                    <span className="text-ink-faint break-words">
                      {t("chat.operationProposal.planFields.reasonLabel") +
                        reason}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
