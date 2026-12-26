import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { courseApi } from "@/features/courses/api/courses";
import { courseKeys } from "@/features/courses/api/keys";
import { EditCourseForm } from "@/features/courses/components/EditCourseForm";

export function EditCourseDialog({
  courseId,
  open,
  onOpenChange,
}: {
  courseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const course = useQuery({
    queryKey: courseKeys.detail(courseId),
    queryFn: () => courseApi.get(courseId),
    enabled: open,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 px-4 pt-4 pb-3 sm:px-6 sm:pt-6">
          <DialogTitle className="text-section font-section pr-8">
            {t("spaces.editForm.title")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("spaces.editForm.description")}
          </DialogDescription>
        </DialogHeader>
        {course.data ? (
          <EditCourseForm
            key={courseId}
            course={course.data}
            onSaved={() => onOpenChange(false)}
          />
        ) : course.isError ? (
          <div className="space-y-3 px-4 pb-5 sm:px-6">
            <p role="alert" className="text-body text-muted-foreground">
              {t("spaces.detail.errorDescription")}
            </p>
            <Button variant="outline" onClick={() => void course.refetch()}>
              {t("spaces.detail.retry")}
            </Button>
          </div>
        ) : (
          <p
            role="status"
            className="text-body text-muted-foreground flex items-center gap-2 px-4 pb-5 sm:px-6"
          >
            <Spinner aria-hidden="true" />
            {t("spaces.detail.loading")}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
