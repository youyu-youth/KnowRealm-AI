import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogFooter,
} from "@/components/ui/dialog";
import { useBoundInputStore } from "@/features/chat/boundInputStore";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import type {
  PlanDraft,
  PlanDraftContent,
} from "@/features/workbench/planDraftApi";

export function DraftQuestionActions({
  draft,
  payload,
  title,
}: {
  draft: PlanDraft;
  payload: PlanDraftContent;
  title?: string;
}) {
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const set = useBoundInputStore((state) => state.set);
  if (!workbench?.sessionId) return null;
  const sessionId = workbench.sessionId;
  const bind = (itemIds: string[]) => {
    const previous = useBoundInputStore.getState().sessions[sessionId];
    set(sessionId, {
      input: {
        documents: previous?.input.documents,
        materials: previous?.input.materials ?? [],
        target: {
          object_type: "PLAN_DRAFT",
          object_id: draft.id,
          revision: draft.revision,
          item_ids: itemIds,
        },
      },
      proposalId: draft.proposal_id,
      targetTitle: title ?? payload.phases[0]?.title,
      persistent: false,
      materialTitles: previous?.materialTitles,
    });
    setOpen(false);
  };
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => bind([])}>
          {t("chat.bound.askObject")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setSelected([]);
            setOpen(true);
          }}
        >
          {t("chat.bound.askSelection")}
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-surface-overlay [&_[data-slot=dialog-close]]:bg-secondary [&_button]:border-0 [&_button]:disabled:opacity-100">
          <DialogHeader>
            <DialogTitle>{t("chat.bound.askSelection")}</DialogTitle>
          </DialogHeader>
          <div className="flex max-h-80 flex-col gap-3 overflow-y-auto">
            {payload.phases
              .flatMap((phase) => phase.items)
              .map((item, index) => (
                <label
                  key={item.draft_item_id ?? index}
                  className="text-body flex items-start gap-2 break-words"
                >
                  <Checkbox
                    disabled={!item.draft_item_id}
                    checked={selected.includes(item.draft_item_id ?? "")}
                    onCheckedChange={(checked) => {
                      const id = item.draft_item_id;
                      if (id)
                        setSelected((items) =>
                          checked
                            ? [...items, id]
                            : items.filter((value) => value !== id),
                        );
                    }}
                  />
                  {item.title || item.content}
                </label>
              ))}
          </div>
          <DialogFooter className="m-0 border-0 bg-transparent p-0 pt-2">
            <Button disabled={!selected.length} onClick={() => bind(selected)}>
              {t("chat.bound.bindSelection")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
