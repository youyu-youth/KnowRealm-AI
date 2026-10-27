import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BatchTargetPicker } from "@/features/workbench/BatchTargetPicker";
import type {
  BatchContent,
  BatchItem,
} from "@/features/workbench/batchDraftApi";

type FieldName = Exclude<keyof BatchItem, "action" | "depends_on">;
const fields: Record<BatchItem["action"], readonly FieldName[]> = {
  update_library_item: ["item_id", "title", "course_id"],
  archive_library_item: ["item_id"],
  create_course: [
    "name",
    "learning_context",
    "education_stage",
    "depth",
    "description",
  ],
  ingest_library_item: ["url", "title", "course_id"],
  ingest_local_document: ["path", "title", "course_id"],
  add_text_record_to_course: ["course_id", "content"],
  add_shared_ref: ["library_item_id", "course_id"],
  create_goal: [
    "course_id",
    "goal_type",
    "title",
    "target_date",
    "daily_minutes",
    "target_score",
  ],
  generate_plan_draft: ["goal_id", "daily_limit_minutes"],
};
const choices: Partial<Record<FieldName, readonly string[]>> = {
  learning_context: ["SCHOOL", "CAREER", "INTEREST"],
  education_stage: [
    "MIDDLE_SCHOOL",
    "HIGH_SCHOOL",
    "UNDERGRADUATE",
    "GRADUATE",
    "DOCTORAL",
  ],
  depth: ["BEGINNER", "INTERMEDIATE", "ADVANCED"],
  goal_type: ["SKILL", "EXAM", "PROJECT", "READING", "CUSTOM"],
};
const numericFields = new Set<FieldName>([
  "daily_minutes",
  "target_score",
  "daily_limit_minutes",
]);

export function BatchDraftEditor({
  payload,
  courseNames,
  titles,
  onChange,
  readOnly = false,
}: {
  payload: BatchContent;
  courseNames: Map<string, string>;
  titles: (string | undefined)[];
  onChange: (payload: BatchContent) => void;
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const change = (
    index: number,
    field: FieldName,
    value: string | number | undefined,
  ) => {
    const items = payload.items.map((item, position) =>
      position === index ? { ...item, [field]: value } : item,
    );
    if (field === "learning_context") {
      if (value === "SCHOOL") delete items[index].depth;
      else delete items[index].education_stage;
    }
    onChange({ ...payload, items });
  };
  return (
    <ol className="flex min-w-0 flex-col gap-6">
      {payload.items.map((item, index) => (
        <li key={index} className="flex min-w-0 flex-col gap-3">
          <h3 className="text-body font-semibold">
            {t("chat.batchDraft.step", {
              index: index + 1,
              action: t(`settings.operationHistory.action.${item.action}`),
            })}
          </h3>
          {item.depends_on?.length ? (
            <p className="text-label text-muted-foreground">
              {t("chat.batchPlan.dependsOn", {
                indexes: item.depends_on.map((step) => String(step + 1)),
              })}
            </p>
          ) : null}
          <div className="flex min-w-0 flex-wrap gap-3">
            {fields[item.action]
              .filter(
                (field) =>
                  !(
                    field === "education_stage" &&
                    item.learning_context !== "SCHOOL"
                  ) &&
                  !(field === "depth" && item.learning_context === "SCHOOL"),
              )
              .map((field) => {
                const value = item[field];
                const label = t(`chat.batchDraft.fields.${field}`);
                const options = choices[field]?.map((value) => ({
                  value,
                  label: t(
                    field === "goal_type"
                      ? `chat.operationProposal.goalFields.goalType.${value}`
                      : `spaces.${field === "learning_context" ? "learningContext" : field === "education_stage" ? "educationStage" : "depth"}.${value}`,
                    value,
                  ),
                }));
                return (
                  <div
                    key={field}
                    className="flex min-w-0 flex-1 basis-56 flex-col gap-1"
                  >
                    <label
                      htmlFor={`${id}-${index}-${field}`}
                      className="text-label text-muted-foreground"
                    >
                      {label}
                    </label>
                    {value && typeof value === "object" ? (
                      <p className="text-body wrap-anywhere">
                        {t("chat.batchDraft.output", {
                          index: value.step + 1,
                          field: t(`chat.batchDraft.fields.${value.field}`),
                        })}
                      </p>
                    ) : readOnly ? (
                      <p className="text-body wrap-anywhere whitespace-pre-wrap">
                        {options?.find((option) => option.value === value)
                          ?.label ??
                          (field === "course_id" && typeof value === "string"
                            ? (courseNames.get(value) ?? value)
                            : [
                                  "item_id",
                                  "library_item_id",
                                  "goal_id",
                                ].includes(field)
                              ? (titles[index] ?? String(value ?? ""))
                              : String(value ?? ""))}
                      </p>
                    ) : [
                        "item_id",
                        "library_item_id",
                        "course_id",
                        "goal_id",
                      ].includes(field) ? (
                      <BatchTargetPicker
                        kind={
                          field === "course_id"
                            ? "course"
                            : field === "goal_id"
                              ? "goal"
                              : "item"
                        }
                        label={label}
                        value={typeof value === "string" ? value : ""}
                        title={titles[index]}
                        courseNames={courseNames}
                        onChange={(value) => change(index, field, value)}
                      />
                    ) : options ? (
                      <Select
                        value={typeof value === "string" ? value : ""}
                        items={options}
                        onValueChange={(value) =>
                          change(index, field, value ?? undefined)
                        }
                      >
                        <SelectTrigger
                          id={`${id}-${index}-${field}`}
                          aria-label={label}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {options.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : field === "content" || field === "description" ? (
                      <Textarea
                        id={`${id}-${index}-${field}`}
                        value={typeof value === "string" ? value : ""}
                        onChange={(event) =>
                          change(index, field, event.target.value || undefined)
                        }
                      />
                    ) : (
                      <Input
                        id={`${id}-${index}-${field}`}
                        type={
                          numericFields.has(field)
                            ? "number"
                            : field === "target_date"
                              ? "date"
                              : field === "url"
                                ? "url"
                                : "text"
                        }
                        value={
                          typeof value === "string" || typeof value === "number"
                            ? value
                            : ""
                        }
                        onChange={(event) =>
                          change(
                            index,
                            field,
                            event.target.value === ""
                              ? undefined
                              : numericFields.has(field)
                                ? Number(event.target.value)
                                : event.target.value,
                          )
                        }
                      />
                    )}
                  </div>
                );
              })}
          </div>
        </li>
      ))}
    </ol>
  );
}
