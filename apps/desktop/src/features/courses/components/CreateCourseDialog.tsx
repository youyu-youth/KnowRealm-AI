import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { courseApi } from "@/features/courses/api/courses";
import { courseKeys } from "@/features/courses/api/keys";
import {
  type CourseFormValues,
  courseFormPayloadFromValues,
  emptyCourseFormValues,
  invalidCourseFormField,
  presetLearningContext,
} from "@/features/courses/courseFormValues";
import { CourseFormFields } from "@/features/courses/components/CourseFormFields";
import { settingsKeys } from "@/features/settings/api/keys";
import { profileApi } from "@/features/settings/api/profile";
import type { LearningContext } from "@/features/courses/api/types";

type CreateCourseDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialLearningContext?: LearningContext;
};

export function CreateCourseDialog({
  open,
  onOpenChange,
  initialLearningContext,
}: CreateCourseDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<CourseFormValues>(emptyCourseFormValues);
  const profile = useQuery({
    queryKey: settingsKeys.profile,
    queryFn: () => profileApi.get(),
  });
  const createCourse = useMutation({
    mutationFn: courseApi.create,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: courseKeys.lists() });
      resetForm();
      onOpenChange(false);
    },
  });

  // 学习场景初值随档案派生（可改）：用户未选定（空）且对话框打开时取角色预选；
  // 用户一旦选定即以用户值为准——档案晚到不覆盖选择，也不抹掉其它已输入字段。
  const presetContext =
    initialLearningContext ??
    presetLearningContext(profile.data?.primary_role ?? null);
  const formValues: CourseFormValues =
    open && values.learningContext === ""
      ? { ...values, learningContext: presetContext }
      : values;

  const canSubmit = invalidCourseFormField(formValues) === null;

  function resetForm() {
    setValues(emptyCourseFormValues);
    createCourse.reset();
  }

  function handleOpenChange(nextOpen: boolean) {
    if (createCourse.isPending) return;
    if (!nextOpen) resetForm();
    onOpenChange(nextOpen);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    createCourse.mutate(courseFormPayloadFromValues(formValues));
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="flex max-h-[90dvh] flex-col overflow-hidden p-0 sm:max-w-xl"
        showCloseButton={!createCourse.isPending}
      >
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0 px-4 pt-4 pb-3 sm:px-6 sm:pt-6">
            <DialogTitle className="text-section font-section pr-8">
              {t("spaces.form.title")}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t("spaces.form.description")}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 overflow-y-auto px-4 pt-2 pb-5 sm:px-6">
            <CourseFormFields
              values={formValues}
              onChange={(patch) => setValues((prev) => ({ ...prev, ...patch }))}
              showInitialStatus
            />

            {createCourse.isError ? (
              <Alert variant="destructive" className="mt-4">
                <AlertDescription>
                  {createCourse.error.message}
                </AlertDescription>
              </Alert>
            ) : null}
          </div>

          <DialogFooter className="m-0 shrink-0 flex-row justify-end bg-transparent sm:px-6">
            <DialogClose
              render={<Button variant="outline" type="button" />}
              disabled={createCourse.isPending}
            >
              {t("spaces.form.cancel")}
            </DialogClose>
            <Button
              type="submit"
              disabled={!canSubmit || createCourse.isPending}
            >
              {createCourse.isPending ? (
                <Spinner
                  data-icon="inline-start"
                  aria-label={t("spaces.form.saving")}
                />
              ) : null}
              {t("spaces.form.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
