import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  planDraftApi,
  type PlanDraftContent,
} from "@/features/workbench/planDraftApi";
import {
  flatten,
  type DraftItem,
  type FlatEntry,
} from "@/features/chat/planDraftItems";
import { PlanDraftItemEditor } from "@/features/workbench/PlanDraftItemEditor";

export function PlanDraftEditor({
  payload,
  snapshot,
  proposalId,
  inheritedLockedIds = [],
  maxPhases = 8,
  onChange,
  t,
}: {
  payload: PlanDraftContent;
  snapshot?: Record<string, unknown> | null;
  proposalId?: string;
  inheritedLockedIds?: string[];
  maxPhases?: number;
  onChange: (next: PlanDraftContent) => void;
  t: TFunction;
}) {
  const [search, setSearch] = useState("");
  const references = useQuery({
    queryKey: ["plan-draft-references", proposalId, search],
    queryFn: () => planDraftApi.references(proposalId ?? "", search),
    enabled: Boolean(proposalId),
  });
  const entries = flatten(payload);
  const buildPhases = (next: FlatEntry[] | null) => {
    if (!next) return null;
    const phases: PlanDraftContent["phases"] = [];
    let previous: number | undefined;
    for (const { phaseTitle, phaseIndex, item } of next) {
      const last = phases[phases.length - 1];
      if (last && previous === phaseIndex) last.items.push(item);
      else phases.push({ title: phaseTitle, items: [item] });
      previous = phaseIndex;
    }
    return phases.length <= maxPhases ? phases : null;
  };
  const emit = (next: FlatEntry[] | null) => {
    const phases = buildPhases(next);
    if (phases) onChange({ ...payload, phases });
  };
  const patch = (index: number, changes: Partial<DraftItem>) =>
    emit(
      entries.map((entry, i) =>
        i === index ? { ...entry, item: { ...entry.item, ...changes } } : entry,
      ),
    );
  const move = (from: number, to: number) => {
    if (to < 0 || to >= entries.length || from === to) return null;
    const next = [...entries];
    const [entry] = next.splice(from, 1);
    if (!entry) return null;
    next.splice(to, 0, entry);
    return next;
  };
  const separate = (index: number) => {
    const entry = entries[index];
    if (!entry || (payload.phases[entry.phaseIndex]?.items.length ?? 0) < 2)
      return null;
    const next = entries.filter((_, i) => i !== index);
    const end = next.reduce(
      (position, value, i) =>
        value.phaseIndex === entry.phaseIndex ? i + 1 : position,
      0,
    );
    next.splice(end, 0, {
      ...entry,
      phaseIndex: payload.phases.length,
      phaseTitle: t("chat.planDraft.newPhase"),
    });
    return next;
  };
  const usage = new Map<string, number>();
  for (const { item } of entries)
    usage.set(
      item.scheduled_date,
      (usage.get(item.scheduled_date) ?? 0) + item.estimated_minutes,
    );
  const budget =
    typeof snapshot?.daily_minutes === "number" ? snapshot.daily_minutes : 120;
  const limit = payload.daily_limit_minutes;
  const over = [...usage].filter(([, minutes]) => minutes > (limit ?? budget));
  const add = (phaseIndex: number) => {
    const phase = payload.phases[phaseIndex];
    const today = new Date();
    const localDate = new Date(
      today.getTime() - today.getTimezoneOffset() * 60000,
    )
      .toISOString()
      .slice(0, 10);
    emit([
      ...entries,
      {
        phaseIndex,
        phaseTitle: phase?.title ?? t("chat.planDraft.newPhase"),
        item: {
          client_item_id: crypto.randomUUID(),
          action_type: "CUSTOM",
          content: t("chat.planDraft.newItem"),
          title: t("chat.planDraft.newItem"),
          reason: t("chat.planDraft.manualReason"),
          estimated_minutes: 30,
          scheduled_date: localDate,
          user_locked: false,
        },
      },
    ]);
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="text-label flex flex-wrap gap-2 in-[.workbench-sheet]:items-baseline">
        <span className="in-[.workbench-sheet]:font-course-display in-[.workbench-sheet]:text-ink-strong font-medium in-[.workbench-sheet]:text-xl in-[.workbench-sheet]:font-semibold in-[.workbench-sheet]:wrap-anywhere">
          {typeof snapshot?.title === "string"
            ? snapshot.title
            : payload.goal_id}
        </span>
        {typeof snapshot?.course_name === "string" ? (
          <span className="text-muted-foreground">{snapshot.course_name}</span>
        ) : null}
      </div>
      <p className="text-label text-muted-foreground">
        {t("chat.operationProposal.planConfirm.scheduleSummary", {
          count: entries.length,
          minutes: [...usage.values()].reduce((a, b) => a + b, 0),
          from: [...usage.keys()].sort()[0] ?? "",
          to: [...usage.keys()].sort().slice(-1)[0] ?? "",
        })}
      </p>
      <label className="text-label flex flex-wrap items-center gap-2">
        {t("chat.planDraft.dailyLimit")}
        <Input
          type="number"
          min={1}
          max={1440}
          className="w-28"
          value={limit ?? ""}
          placeholder={t("chat.planDraft.noLimit")}
          onChange={(event) => {
            const value = event.target.value;
            if (!value || Number(value) > 0)
              onChange({
                ...payload,
                daily_limit_minutes: value ? Number(value) : null,
              });
          }}
        />
      </label>
      {over.length > 0 ? (
        <p role="status" className="text-label text-warning-foreground">
          {t(
            limit
              ? "chat.planDraft.limitExceeded"
              : "chat.planDraft.budgetExceeded",
            {
              limit: limit ?? budget,
              days: over
                .map(([day, minutes]) => `${day}: ${minutes}`)
                .join(", "),
            },
          )}
        </p>
      ) : null}
      {proposalId ? (
        <Input
          aria-label={t("chat.planDraft.searchReferences")}
          placeholder={t("chat.planDraft.searchReferences")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      ) : null}
      {references.isError ? (
        <p role="alert">{references.error.message}</p>
      ) : null}
      {references.data?.truncated ? (
        <p className="text-label text-muted-foreground">
          {t("chat.planDraft.referencesTruncated")}
        </p>
      ) : null}
      <ol className="flex flex-col gap-3">
        {entries.map((entry, index) => (
          <PlanDraftItemEditor
            key={
              entry.item.client_item_id ??
              entry.item.draft_item_id ??
              `new-${index}`
            }
            entry={entry}
            showPhase={
              index === 0 || entries[index - 1].phaseIndex !== entry.phaseIndex
            }
            index={index}
            canMoveUp={buildPhases(move(index, index - 1)) !== null}
            canMoveDown={buildPhases(move(index, index + 1)) !== null}
            canSeparate={buildPhases(separate(index)) !== null}
            goalId={payload.goal_id}
            inherited={inheritedLockedIds.includes(
              entry.item.draft_item_id ?? "",
            )}
            phaseLocked={entries.some(
              (value) =>
                value.phaseIndex === entry.phaseIndex &&
                inheritedLockedIds.includes(value.item.draft_item_id ?? ""),
            )}
            references={references.data}
            onChange={(changes) => patch(index, changes)}
            onMove={(to) => emit(move(index, to))}
            onDrop={(id) => {
              const from = entries.findIndex(
                ({ item }) => item.draft_item_id === id,
              );
              if (from >= 0) emit(move(from, index));
            }}
            onRemove={() => emit(entries.filter((_, i) => i !== index))}
            onPhase={(title) =>
              emit(
                entries.map((value) =>
                  value.phaseIndex === entry.phaseIndex
                    ? { ...value, phaseTitle: title }
                    : value,
                ),
              )
            }
            onNewPhase={() => emit(separate(index))}
            t={t}
          />
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={
            (payload.phases[payload.phases.length - 1]?.items.length ?? 0) >= 15
          }
          onClick={() => add(Math.max(0, payload.phases.length - 1))}
        >
          {t("chat.planDraft.addItem")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={payload.phases.length >= maxPhases}
          onClick={() => add(payload.phases.length)}
        >
          {t("chat.planDraft.addPhase")}
        </Button>
      </div>
      {entries.length === 0 ? (
        <p role="alert" className="text-label text-destructive">
          {t("chat.operationProposal.planEdit.emptyDraft")}
        </p>
      ) : null}
    </div>
  );
}
