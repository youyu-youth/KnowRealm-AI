import { learningPlanKeys } from "@/features/learningPlan/api/keys";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogFooter } from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { courseApi } from "@/features/courses/api/courses";
import { courseKeys } from "@/features/courses/api/keys";
import type { CourseDetail, CourseUpdate } from "@/features/courses/api/types";
import {
  type CourseFormValues,
  type CourseRequiredField,
  courseFieldId,
  courseFormPayloadFromValues,
  courseFormValuesFromCourse,
  invalidCourseFormField,
} from "@/features/courses/courseFormValues";
import { CourseFormFields } from "@/features/courses/components/CourseFormFields";

type EditCourseFormProps = {
  course: CourseDetail;
  onSaved: () => void | Promise<void>;
};

function parseHotWords(value: string): string[] {
  if (!value.trim()) return [];
  return value.split("\n").map((word) => word.trim());
}

export function EditCourseForm({ course, onSaved }: EditCourseFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<CourseFormValues>(() =>
    courseFormValuesFromCourse(course),
  );
  const [fieldError, setFieldError] = useState<{
    field: CourseRequiredField;
    message: string;
  } | null>(null);
  const [hotWordsText, setHotWordsText] = useState(() =>
    (course.hot_words ?? []).join("\n"),
  );
  const [hotWordsError, setHotWordsError] = useState<string | null>(null);
  const updateCourse = useMutation({
    mutationFn: (payload: CourseUpdate) => courseApi.update(course.id, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: courseKeys.detail(course.id),
      });
      await queryClient.invalidateQueries({ queryKey: learningPlanKeys.all });
      await queryClient.invalidateQueries({ queryKey: courseKeys.lists() });
      await onSaved();
    },
  });

  function handleChange(patch: Partial<CourseFormValues>) {
    setValues((prev) => ({ ...prev, ...patch }));
    setFieldError(null);
  }

  const fieldErrorMessages: Record<CourseRequiredField, string> = {
    name: t("spaces.editForm.nameRequired"),
    learningContext: t("spaces.editForm.contextRequired"),
    educationStage: t("spaces.editForm.stageRequired"),
    depth: t("spaces.editForm.depthRequired"),
  };

  function rejectInvalid(field: CourseRequiredField, message: string) {
    setFieldError({ field, message });
    document.getElementById(courseFieldId(field))?.focus();
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalidField = invalidCourseFormField(values);
    if (invalidField !== null) {
      rejectInvalid(invalidField, fieldErrorMessages[invalidField]);
      return;
    }
    const hotWords = parseHotWords(hotWordsText);
    if (hotWords.some((word) => !word)) {
      setHotWordsError(t("spaces.editForm.hotWordsBlank"));
      document.getElementById("course-hot-words")?.focus();
      return;
    }
    if (hotWords.length > 100) {
      setHotWordsError(t("spaces.editForm.hotWordsTooMany"));
      document.getElementById("course-hot-words")?.focus();
      return;
    }
    updateCourse.mutate({
      ...courseFormPayloadFromValues(values),
      hot_words: hotWords,
    });
  }

  const errors: Partial<Record<keyof CourseFormValues, string>> = fieldError
    ? { [fieldError.field]: fieldError.message }
    : {};

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 space-y-5 overflow-y-auto px-4 pt-2 pb-5 sm:px-6">
        <CourseFormFields
          values={values}
          onChange={handleChange}
          errors={errors}
        />

        <Field data-invalid={hotWordsError ? "true" : undefined}>
          <FieldLabel htmlFor="course-hot-words">
            {t("spaces.editForm.hotWords")}
          </FieldLabel>
          <Textarea
            id="course-hot-words"
            value={hotWordsText}
            onChange={(event) => {
              setHotWordsText(event.target.value);
              setHotWordsError(null);
            }}
            aria-invalid={hotWordsError ? true : undefined}
            aria-describedby="course-hot-words-description"
            className="min-h-28 resize-y"
          />
          <FieldDescription id="course-hot-words-description">
            {t("spaces.editForm.hotWordsDescription", {
              count: parseHotWords(hotWordsText).length,
            })}
          </FieldDescription>
          <FieldError>{hotWordsError}</FieldError>
        </Field>

        {updateCourse.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{updateCourse.error.message}</AlertDescription>
          </Alert>
        ) : null}
      </div>
      <DialogFooter className="m-0 shrink-0 flex-row justify-end bg-transparent sm:px-6">
        <DialogClose
          render={<Button type="button" variant="outline" />}
          disabled={updateCourse.isPending}
        >
          {t("spaces.editForm.cancel")}
        </DialogClose>
        <Button type="submit" disabled={updateCourse.isPending}>
          {updateCourse.isPending ? (
            <Spinner
              data-icon="inline-start"
              aria-label={t("spaces.editForm.saving")}
            />
          ) : null}
          {t("spaces.editForm.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}
