import { useState } from "react";
import type { TFunction } from "i18next";
import type { components } from "@knowrealm/api-types";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select";
import {
  PLAN_ITEM_TYPE_KEYS,
  isPlanItemType,
} from "@/features/learningPlan/planItemTypes";
import type { DraftItem } from "@/features/chat/planDraftItems";

export function PlanDraftItemFields({
  item,
  inherited,
  references,
  onChange,
  t,
}: {
  item: DraftItem;
  inherited: boolean;
  references?: components["schemas"]["PlanDraftReferences"];
  onChange: (patch: Partial<DraftItem>) => void;
  t: TFunction;
}) {
  const [contentInput, setContentInput] = useState<string | null>(null);
  const options =
    item.action_type === "REVIEW_CONCEPT"
      ? references?.concepts
      : references?.records;
  const linked =
    item.action_type === "REVIEW_CONCEPT" ? item.concept_id : item.record_id;
  return (
    <>
      <Textarea
        disabled={inherited}
        aria-label={t("chat.planDraft.content")}
        maxLength={200}
        value={contentInput ?? item.content}
        onChange={(event) => {
          setContentInput(event.target.value);
          onChange({ content: event.target.value, title: event.target.value });
        }}
        onBlur={() => setContentInput(null)}
      />
      <p className="text-label text-ink-faint break-words">
        {t("chat.operationProposal.planFields.reasonLabel") + item.reason}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          disabled={inherited}
          type="date"
          className="w-40"
          aria-label={t("chat.operationProposal.planEdit.dateAria")}
          value={item.scheduled_date}
          onChange={(event) => onChange({ scheduled_date: event.target.value })}
        />
        <Input
          disabled={inherited}
          type="number"
          min={1}
          max={600}
          className="w-24"
          aria-label={t("chat.operationProposal.planEdit.minutesAria")}
          value={item.estimated_minutes}
          onChange={(event) => {
            const minutes = Number(event.target.value);
            if (minutes > 0) onChange({ estimated_minutes: minutes });
          }}
        />
        <Select
          disabled={inherited}
          value={item.action_type}
          onValueChange={(value) => {
            if (value && isPlanItemType(value))
              onChange({
                action_type: value,
                record_id: null,
                concept_id: null,
              });
          }}
        >
          <SelectTrigger aria-label={t("chat.planDraft.actionType")}>
            <SelectValue>
              {t(PLAN_ITEM_TYPE_KEYS[item.action_type])}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {Object.entries(PLAN_ITEM_TYPE_KEYS).map(([value, key]) => (
                <SelectItem key={value} value={value}>
                  {t(key)}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <label className="text-label flex items-center gap-2">
          <Checkbox
            disabled={inherited}
            checked={item.user_locked ?? false}
            onCheckedChange={(checked) => onChange({ user_locked: checked })}
          />
          {t("chat.planDraft.preserve")}
        </label>
      </div>
      {item.action_type === "STUDY_RECORD" ||
      item.action_type === "REVIEW_CONCEPT" ? (
        <Select
          disabled={inherited}
          value={linked ?? "none"}
          onValueChange={(value) =>
            onChange(
              item.action_type === "REVIEW_CONCEPT"
                ? { concept_id: value === "none" ? null : value }
                : { record_id: value === "none" ? null : value },
            )
          }
        >
          <SelectTrigger
            className="max-w-full"
            aria-label={t(
              item.action_type === "REVIEW_CONCEPT"
                ? "chat.planDraft.concept"
                : "chat.planDraft.record",
            )}
          >
            <SelectValue>
              {options?.find((option) => option.id === linked)?.title ??
                linked ??
                t("chat.planDraft.noReference")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="none">
                {t("chat.planDraft.noReference")}
              </SelectItem>
              {options?.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.title}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      ) : null}
    </>
  );
}
