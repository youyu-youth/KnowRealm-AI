import { useTranslation } from "react-i18next";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import {
  useDeletePlan,
  type PlanVersion,
} from "@/features/learningPlan/api/learningPlan";

export function DeletePlanDialog({
  courseId,
  goalTitle,
  plan,
  onClose,
}: {
  courseId: string;
  goalTitle: string;
  plan: PlanVersion;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const deletion = useDeletePlan(courseId);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !deletion.isPending) onClose();
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {t("learningPlan.delete.title", { version: plan.plan_version })}
          </DialogTitle>
          <DialogDescription>
            {t("learningPlan.delete.description", {
              title: goalTitle,
              count: plan.item_count,
            })}
          </DialogDescription>
        </DialogHeader>
        {deletion.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{deletion.error.message}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={deletion.isPending}
            onClick={onClose}
          >
            {t("learningPlan.delete.cancel")}
          </Button>
          <Button
            variant="destructive"
            disabled={deletion.isPending}
            onClick={() => deletion.mutate(plan.id, { onSuccess: onClose })}
          >
            {deletion.isPending ? (
              <Spinner data-icon="inline-start" aria-hidden="true" />
            ) : null}
            {t(
              deletion.isPending
                ? "learningPlan.delete.deleting"
                : "learningPlan.delete.confirm",
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
