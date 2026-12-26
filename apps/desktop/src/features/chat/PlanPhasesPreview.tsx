import type { TFunction } from "i18next";
import type { components } from "@knowrealm/api-types";
import { cn } from "@/lib/utils";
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
  showItemDetails = false,
  references,
  variant = "compact",
}: PreviewFieldsProps & {
  lockedBadge?: boolean;
  showItemDetails?: boolean;
  references?: components["schemas"]["PlanDraftReferences"];
  variant?: "compact" | "workbench";
}) {
  const workbench = variant === "workbench";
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
    <div
      className={cn(
        "flex w-full flex-col gap-1.5",
        workbench && "min-w-0 gap-3",
      )}
    >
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
        <div
          key={phaseIndex}
          className={cn("flex flex-col gap-1", workbench && "min-w-0 gap-2")}
        >
          <p
            className={
              workbench
                ? "text-ink-strong font-course-display border-border-subtle mt-3 border-b pb-2 text-lg font-semibold wrap-break-word"
                : "text-label text-ink-muted font-medium"
            }
          >
            {excerpt(fieldString(phase, "title") ?? "", 40) ||
              t("chat.operationProposal.planConfirm.unnamedPhase")}
          </p>
          <ul
            className={cn(
              "flex flex-col gap-1",
              workbench && "divide-border-subtle gap-0 divide-y",
            )}
          >
            {arrayField(phase, "items").map((item, itemIndex) => {
              const itemType = fieldString(item, "action_type");
              const minutes = fieldNumber(item, "estimated_minutes");
              const reason = fieldString(item, "reason");
              const locked = item.user_locked === true;
              const recordId = fieldString(item, "record_id");
              const conceptId = fieldString(item, "concept_id");
              return (
                <li
                  key={itemIndex}
                  className={
                    workbench
                      ? "text-label text-ink-muted flex min-w-0 flex-col gap-1.5 py-3 first:pt-1 last:pb-0"
                      : "text-label text-ink-muted flex flex-col gap-0.5"
                  }
                >
                  <span
                    className={cn(
                      "flex flex-wrap items-baseline gap-x-1.5",
                      workbench && "items-start gap-x-3 gap-y-1",
                    )}
                  >
                    <span
                      className={cn(
                        "text-ink-faint tabular-nums",
                        workbench && "text-muted-foreground",
                      )}
                    >
                      {fieldString(item, "scheduled_date")?.slice(5) ?? ""}
                    </span>
                    <span
                      className={
                        workbench
                          ? "text-body text-ink min-w-0 flex-1 basis-48 break-words"
                          : "min-w-0 break-words"
                      }
                    >
                      {fieldString(item, "title") ? (
                        <span
                          className={cn(
                            "mr-1 font-medium",
                            workbench &&
                              "text-ink-strong mb-1 block font-semibold",
                          )}
                        >
                          {fieldString(item, "title")}
                        </span>
                      ) : null}
                      {fieldString(item, "content") ?? ""}
                    </span>
                    {minutes !== null ? (
                      <span
                        className={cn(
                          "text-ink-faint shrink-0",
                          workbench && "text-muted-foreground tabular-nums",
                        )}
                      >
                        {t("chat.operationProposal.planFields.minutesValue", {
                          count: minutes,
                        })}
                      </span>
                    ) : null}
                    {itemType !== null && isPlanItemType(itemType) ? (
                      <span
                        className={cn(
                          "text-ink-faint shrink-0",
                          workbench && "text-muted-foreground",
                        )}
                      >
                        {t(PLAN_ITEM_TYPE_KEYS[itemType])}
                      </span>
                    ) : null}
                    {lockedBadge && locked ? (
                      <span className="text-ink-faint shrink-0">
                        {t("chat.operationProposal.planRegenerate.lockedBadge")}
                      </span>
                    ) : null}
                  </span>
                  {showItemDetails ? (
                    <div className="text-label text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 break-words">
                      <span>
                        {t(
                          locked
                            ? "chat.planChanges.preserved"
                            : "chat.planChanges.notPreserved",
                        )}
                      </span>
                      {recordId ? (
                        <details className="max-w-full min-w-0">
                          <summary className="cursor-pointer break-words">
                            {t("chat.planChanges.recordReference", {
                              title:
                                references?.records.find(
                                  (record) => record.id === recordId,
                                )?.title ?? recordId,
                            })}
                          </summary>
                          <p className="break-all">{recordId}</p>
                        </details>
                      ) : null}
                      {conceptId ? (
                        <details className="max-w-full min-w-0">
                          <summary className="cursor-pointer break-words">
                            {t("chat.planChanges.conceptReference", {
                              title:
                                references?.concepts.find(
                                  (concept) => concept.id === conceptId,
                                )?.title ?? conceptId,
                            })}
                          </summary>
                          <p className="break-all">{conceptId}</p>
                        </details>
                      ) : null}
                      {!recordId && !conceptId ? (
                        <span>{t("chat.planDraft.noReference")}</span>
                      ) : null}
                    </div>
                  ) : null}
                  {reason !== null ? (
                    <span
                      className={cn(
                        "text-ink-faint break-words",
                        workbench && "text-muted-foreground leading-relaxed",
                      )}
                    >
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
