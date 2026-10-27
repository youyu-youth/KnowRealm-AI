import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { libraryApi } from "@/features/library/api/library";
import { libraryKeys } from "@/features/library/api/keys";
import { learningPlanApi } from "@/features/learningPlan/api/learningPlan";
import { learningPlanKeys } from "@/features/learningPlan/api/keys";

export function BatchTargetPicker({
  kind,
  value,
  label,
  title,
  courseNames,
  onChange,
}: {
  kind: "item" | "course" | "goal";
  value: string;
  label: string;
  title?: string;
  courseNames: Map<string, string>;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [courseId, setCourseId] = useState("");
  const items = useQuery({
    queryKey: libraryKeys.items({ q: search, limit: 50 }),
    queryFn: () => libraryApi.listItems({ q: search, limit: 50 }),
    enabled: kind === "item",
  });
  const current = useQuery({
    queryKey: libraryKeys.itemDetail(value),
    queryFn: () => libraryApi.getItem(value),
    enabled: kind === "item" && Boolean(value),
  });
  const goals = useQuery({
    queryKey: learningPlanKeys.goals(courseId),
    queryFn: () => learningPlanApi.listGoals(courseId),
    enabled: kind === "goal" && Boolean(courseId),
  });
  const courses = [...courseNames].map(([id, name]) => ({
    value: id,
    label: name,
  }));
  const options =
    kind === "course"
      ? courses
      : kind === "goal"
        ? (goals.data ?? [])
            .filter((goal) => goal.status === "ACTIVE")
            .map((goal) => ({ value: goal.id, label: goal.title }))
        : (items.data?.items ?? []).map((item) => ({
            value: item.id,
            label: item.title,
          }));
  if (value && !options.some((option) => option.value === value))
    options.unshift({ value, label: current.data?.title ?? title ?? value });
  const error = kind === "item" ? (items.error ?? current.error) : goals.error;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {kind === "item" ? (
        <Input
          aria-label={t("chat.batchDraft.searchTargets")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      ) : null}
      {kind === "goal" ? (
        <Select
          value={courseId}
          items={courses}
          onValueChange={(id) => setCourseId(id ?? "")}
        >
          <SelectTrigger aria-label={t("chat.batchDraft.chooseCourse")}>
            <SelectValue placeholder={t("chat.batchDraft.chooseCourse")} />
          </SelectTrigger>
          <SelectContent>
            {courses.map((course) => (
              <SelectItem key={course.value} value={course.value}>
                {course.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <Select
        value={value}
        items={options}
        onValueChange={(id) => {
          if (id) onChange(id);
        }}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error ? (
        <p role="alert" className="text-destructive text-label">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}
