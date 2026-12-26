import { useEffect, useRef, useState } from "react";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import {
  draggable,
  dropTargetForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { ArrowUp, ArrowDown, GripVertical, Trash2 } from "lucide-react";
import type { TFunction } from "i18next";
import type { components } from "@knowrealm/api-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DraftItem, FlatEntry } from "@/features/chat/planDraftItems";
import { PlanDraftItemFields } from "@/features/workbench/PlanDraftItemFields";
import { cn } from "@/lib/utils";

export function PlanDraftItemEditor({
  entry,
  index,
  canMoveUp,
  canMoveDown,
  canSeparate,
  goalId,
  inherited,
  phaseLocked,
  showPhase,
  references,
  onChange,
  onMove,
  onDrop,
  onRemove,
  onPhase,
  onNewPhase,
  t,
}: {
  entry: FlatEntry;
  index: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canSeparate: boolean;
  goalId: string;
  inherited: boolean;
  phaseLocked: boolean;
  showPhase: boolean;
  references?: components["schemas"]["PlanDraftReferences"];
  onChange: (patch: Partial<DraftItem>) => void;
  onMove: (index: number) => void;
  onDrop: (id: string) => void;
  onRemove: () => void;
  onPhase: (title: string) => void;
  onNewPhase: () => void;
  t: TFunction;
}) {
  const { item, phaseTitle } = entry;
  const element = useRef<HTMLLIElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const [over, setOver] = useState(false);
  const [phaseInput, setPhaseInput] = useState<string | null>(null);
  const id = item.draft_item_id;
  useEffect(() => {
    if (!element.current || !handle.current || !id) return;
    return combine(
      draggable({
        element: element.current,
        dragHandle: handle.current,
        getInitialData: () => ({ type: "plan-draft-item", goalId, id }),
      }),
      dropTargetForElements({
        element: element.current,
        canDrop: ({ source }) =>
          source.data.type === "plan-draft-item" &&
          source.data.goalId === goalId &&
          source.data.id !== id,
        onDragEnter: () => setOver(true),
        onDragLeave: () => setOver(false),
        onDrop: ({ source }) => {
          setOver(false);
          if (typeof source.data.id === "string") onDrop(source.data.id);
        },
      }),
    );
  }, [id, goalId, onDrop]);
  return (
    <li
      ref={element}
      className={cn(
        "border-border-subtle flex min-w-0 flex-col gap-2.5 border-t px-1 pt-3 pb-1",
        over && "ring-ring ring-2",
      )}
    >
      {showPhase ? (
        <label className="text-label text-muted-foreground flex flex-wrap items-center gap-2 py-1 font-medium">
          {t("chat.planDraft.phase")}
          <Input
            disabled={phaseLocked}
            className="font-course-display text-ink-strong hover:border-border-subtle min-w-0 flex-1 basis-40 rounded-sm border-transparent font-semibold md:text-lg dark:bg-transparent"
            maxLength={60}
            aria-label={t("chat.planDraft.phase")}
            value={phaseInput ?? phaseTitle}
            onChange={(event) => {
              setPhaseInput(event.target.value);
              onPhase(event.target.value);
            }}
            onBlur={() => setPhaseInput(null)}
          />
        </label>
      ) : null}
      <div className="flex flex-wrap items-center gap-1">
        <Button
          ref={handle}
          size="icon-xs"
          variant="ghost"
          className="text-muted-foreground cursor-grab active:cursor-grabbing"
          aria-label={t("chat.planDraft.dragItem")}
        >
          <GripVertical className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={inherited || !canSeparate}
          className="mr-auto"
          onClick={onNewPhase}
        >
          {t("chat.planDraft.separatePhase")}
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t("chat.operationProposal.planEdit.moveUp")}
          disabled={!canMoveUp}
          onClick={() => onMove(index - 1)}
        >
          <ArrowUp className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t("chat.operationProposal.planEdit.moveDown")}
          disabled={!canMoveDown}
          onClick={() => onMove(index + 1)}
        >
          <ArrowDown className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t("chat.operationProposal.planEdit.remove")}
          disabled={inherited}
          onClick={onRemove}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      <PlanDraftItemFields
        item={item}
        inherited={inherited}
        references={references}
        onChange={onChange}
        t={t}
      />
    </li>
  );
}
