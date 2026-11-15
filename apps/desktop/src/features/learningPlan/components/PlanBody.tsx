import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

import { StatusTag } from "@/components/common/StatusTag";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import {
  useCompletePlanItem,
  useSkipPlanItem,
  useUpdatePlanItem,
  type PlanDetail,
  type PlanItem,
  type PlanItemUpdateBody,
} from "@/features/learningPlan/api/learningPlan";
import { toastMutationError } from "@/features/learningPlan/mutationError";
import {
  PLAN_ITEM_TYPE_KEYS,
  isPlanItemType,
} from "@/features/learningPlan/planItemTypes";

import { QueryError } from "./QueryError";

export function PlanBody({
  courseId,
  isPending,
  isError,
  onRetry,
  plan,
  editable,
  focusItemId,
  dailyBudget = 120,
  workbench = false,
}: {
  courseId: string;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
  plan: PlanDetail | undefined;
  editable: boolean;
  focusItemId?: string;
  dailyBudget?: number;
  workbench?: boolean;
}) {
  const { t } = useTranslation();

  if (isPending) {
    return (
      <p
        role="status"
        className="text-body text-ink-muted flex items-center gap-2 px-5 py-6"
      >
        <Spinner aria-hidden="true" />
        {t("learningPlan.loading")}
      </p>
    );
  }
  if (isError || !plan) {
    return (
      <div className="px-5 py-6">
        <QueryError
          title={t("learningPlan.errorTitle")}
          description={t("learningPlan.errorDescription")}
          retryLabel={t("learningPlan.retry")}
          onRetry={onRetry}
        />
      </div>
    );
  }

  const dailyUsage = new Map<string, number>();
  for (const item of plan.items)
    dailyUsage.set(
      item.scheduled_date,
      (dailyUsage.get(item.scheduled_date) ?? 0) +
        (item.estimated_minutes ?? 0),
    );
  const overBudget = [...dailyUsage].filter(
    ([, minutes]) => minutes > (plan.daily_limit_minutes ?? dailyBudget),
  );
  return (
    <div className={workbench ? "pt-3" : "px-5 py-5"}>
      {overBudget.length ? (
        <p role="status" className="text-label text-warning-foreground">
          {t(
            plan.daily_limit_minutes
              ? "chat.planDraft.limitExceeded"
              : "chat.planDraft.budgetExceeded",
            {
              limit: plan.daily_limit_minutes ?? dailyBudget,
              days: overBudget
                .map(([day, minutes]) => `${day}: ${minutes}`)
                .join(", "),
            },
          )}
        </p>
      ) : null}
      {plan.daily_limit_minutes != null ? (
        <p className="text-label text-ink-muted">
          {t("chat.planDraft.activeLimit", { limit: plan.daily_limit_minutes })}
        </p>
      ) : null}
      {groupByPhase(plan.items).map(([title, items]) => (
        <section
          key={title}
          className={cn("mt-6 first:mt-0", workbench && "mt-3")}
          aria-label={title}
        >
          <h3
            className={cn(
              "text-body-dense text-ink-strong font-medium",
              workbench &&
                "bg-workbench-accent-soft text-workbench-accent rounded-md px-2.5 py-1.5 font-semibold wrap-break-word",
            )}
          >
            {title}
          </h3>
          <ul className="divide-border-subtle mt-2 divide-y">
            {items.map((item) => (
              <PlanItemRow
                key={item.id}
                courseId={courseId}
                planId={plan.id}
                item={item}
                editable={editable}
                focused={item.id === focusItemId}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** 计划项行：勾选完成 / 跳过 / 内联编辑（改日期、时长、内容）。
 *
 * 编辑与执行仅 editable（当前生效版本）时出现；DONE 行复选框置选且不可再改
 * （完成单向，无取消完成入口），SKIPPED 行淡化呈现。 */
function PlanItemRow({
  courseId,
  planId,
  item,
  editable,
  focused,
}: {
  courseId: string;
  planId: string;
  item: PlanItem;
  editable: boolean;
  focused?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!focused) return;
    row.current?.focus();
    row.current?.scrollIntoView?.({ block: "nearest" });
  }, [focused]);
  const [editing, setEditing] = useState(false);
  const complete = useCompletePlanItem();
  const skip = useSkipPlanItem(courseId);
  const update = useUpdatePlanItem(courseId);
  const busy =
    (complete.isPending && complete.variables?.itemId === item.id) ||
    (skip.isPending && skip.variables?.itemId === item.id);

  if (editing && editable) {
    return (
      <li className="py-3">
        <PlanItemEditRow
          item={item}
          savePending={update.isPending}
          onSave={(body) =>
            update.mutate(
              { planId, itemId: item.id, body },
              {
                onSuccess: () => setEditing(false),
                onError: (error) =>
                  toastMutationError(error, t("learningPlan.mutationFailed")),
              },
            )
          }
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  const done = item.status === "DONE";
  const skipped = item.status === "SKIPPED";
  return (
    <li
      ref={row}
      tabIndex={-1}
      className="focus-visible:ring-ring flex min-w-0 items-start gap-3 rounded-sm py-3 focus-visible:ring-2"
    >
      <Checkbox
        aria-label={t("learningPlan.item.completeLabel", {
          content: item.content,
        })}
        checked={done}
        disabled={!editable || done || skipped || busy}
        onCheckedChange={() =>
          complete.mutate(
            { courseId, planId, itemId: item.id },
            {
              onError: (error) =>
                toastMutationError(error, t("learningPlan.mutationFailed")),
            },
          )
        }
        className="mt-1"
      />
      <div className="min-w-0 flex-1">
        <p
          className={
            skipped
              ? "text-body text-ink-faint line-through"
              : "text-body text-ink-strong"
          }
        >
          {item.title ?? item.content}
        </p>
        {item.title && item.title !== item.content ? (
          <p className="text-body text-ink-muted">{item.content}</p>
        ) : null}
        <p className="text-label text-ink-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <StatusTag>{itemActionLabel(item.action_type, t)}</StatusTag>
          <span>
            {formatShortDate(item.scheduled_date, i18n.resolvedLanguage)}
          </span>
          {item.estimated_minutes != null ? (
            <span>
              {t("learningPlan.item.minutes", {
                minutes: item.estimated_minutes,
              })}
            </span>
          ) : null}
          {item.user_locked ? (
            <span
              className="inline-flex items-center gap-0.5"
              title={t("learningPlan.item.lockedTitle")}
            >
              <Lock aria-hidden="true" className="size-3" />
              {t("learningPlan.item.locked")}
            </span>
          ) : null}
          {done ? <span>{t("learningPlan.item.done")}</span> : null}
          {skipped ? <span>{t("learningPlan.item.skipped")}</span> : null}
        </p>
        {item.reason ? (
          <p className="text-label text-ink-faint mt-1" title={item.reason}>
            {item.reason}
          </p>
        ) : null}
        {item.action_type === "STUDY_RECORD" ? (
          <Link
            to="/plan-items/$itemId/study"
            params={{ itemId: item.id }}
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "mt-3",
            })}
          >
            {t(editable && !skipped ? "study.openItem" : "study.viewResult")}
          </Link>
        ) : null}
        {item.action_type === "PRACTICE_QUIZ" ? (
          <Link
            to="/plan-items/$itemId/practice"
            params={{ itemId: item.id }}
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "mt-3",
            })}
          >
            {t("practice.title")}
          </Link>
        ) : null}
      </div>
      {editable && !done && !skipped ? (
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => setEditing(true)}
          >
            {t("learningPlan.item.edit")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() =>
              skip.mutate(
                { planId, itemId: item.id },
                {
                  onError: (error) =>
                    toastMutationError(error, t("learningPlan.mutationFailed")),
                },
              )
            }
          >
            {t("learningPlan.item.skip")}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/** 内联编辑行：日期 / 时长 / 内容三输入 + 保存取消（PATCH 至少一字段，
 * 未变更字段不下发）。 */
function PlanItemEditRow({
  item,
  onSave,
  onCancel,
  savePending,
}: {
  item: PlanItem;
  onSave: (body: PlanItemUpdateBody) => void;
  onCancel: () => void;
  savePending: boolean;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState(item.scheduled_date);
  const [minutes, setMinutes] = useState(
    item.estimated_minutes != null ? String(item.estimated_minutes) : "",
  );
  const [content, setContent] = useState(item.content);
  const [locked, setLocked] = useState(item.user_locked);

  // 仅提交变更字段（PATCH 至少一字段）：无变更时禁用保存，不发会被后端
  // _require_any_field 拒绝的空载荷。
  const changes: PlanItemUpdateBody = {
    ...(date !== item.scheduled_date ? { scheduled_date: date } : {}),
    ...(minutes !== "" && Number(minutes) !== item.estimated_minutes
      ? { estimated_minutes: Number(minutes) }
      : {}),
    ...(content.trim() !== item.content
      ? { content: content.trim(), title: content.trim() }
      : {}),
    ...(locked !== item.user_locked ? { user_locked: locked } : {}),
  };
  const hasChanges = Object.keys(changes).length > 0;

  return (
    <div className="grid gap-2">
      <Textarea
        aria-label={t("learningPlan.edit.contentLabel")}
        value={content}
        maxLength={200}
        onChange={(event) => setContent(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-label flex items-center gap-2">
          <Checkbox checked={locked} onCheckedChange={setLocked} />
          {t("chat.planDraft.preserve")}
        </label>
        <Input
          type="date"
          aria-label={t("learningPlan.edit.dateLabel")}
          value={date}
          onChange={(event) => setDate(event.target.value)}
          className="w-40"
        />
        <Input
          type="number"
          min={1}
          max={600}
          aria-label={t("learningPlan.edit.minutesLabel")}
          value={minutes}
          placeholder={t("learningPlan.edit.minutesPlaceholder")}
          onChange={(event) => setMinutes(event.target.value)}
          className="w-24"
        />
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="sm"
            disabled={savePending || !content.trim() || !date || !hasChanges}
            onClick={() => onSave(changes)}
          >
            {t("learningPlan.edit.save")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={savePending}
            onClick={onCancel}
          >
            {t("learningPlan.edit.cancel")}
          </Button>
        </div>
      </div>
    </div>
  );
}

// action_type 是生成枚举经字符串列落库：收窄后才可索引文案映射（工单 03 先例）。
function itemActionLabel(
  actionType: string,
  t: (key: string) => string,
): string {
  return t(
    PLAN_ITEM_TYPE_KEYS[isPlanItemType(actionType) ? actionType : "CUSTOM"],
  );
}

function groupByPhase(items: PlanItem[]): Array<[string, PlanItem[]]> {
  const phases: Array<[string, PlanItem[]]> = [];
  for (const item of items) {
    const last = phases[phases.length - 1];
    if (last && last[0] === item.phase_title) {
      last[1].push(item);
    } else {
      phases.push([item.phase_title, [item]]);
    }
  }
  return phases;
}

function formatShortDate(value: string, language: string | undefined): string {
  const date = new Date(`${value}T00:00:00`);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(language, {
    ...(sameYear ? {} : { year: "numeric" }),
    month: "short",
    day: "numeric",
  }).format(date);
}
