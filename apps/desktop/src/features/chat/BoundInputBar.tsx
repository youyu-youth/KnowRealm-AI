import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useBoundInputStore } from "@/features/chat/boundInputStore";
import { BoundMaterialPicker } from "@/features/chat/BoundMaterialPicker";

export function BoundInputBar({
  sessionId,
  disabled,
}: {
  sessionId: string;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const binding = useBoundInputStore((state) => state.sessions[sessionId]);
  const set = useBoundInputStore((state) => state.set);
  const documentTarget = binding?.input.document_target;
  return (
    <div
      className="text-label flex flex-col gap-2 pt-2"
      aria-label={t("chat.bound.title")}
    >
      <div className="flex flex-wrap items-center gap-2">
        {binding && (binding.input.target || documentTarget) ? (
          <>
            <span role="status" className="min-w-0 break-all">
              {documentTarget
                ? t(
                    documentTarget.ranges?.length
                      ? "documents.aiEdit.targetSelection"
                      : "documents.aiEdit.targetWhole",
                    {
                      title: binding.targetTitle,
                      revision: documentTarget.revision,
                    },
                  )
                : t(
                    binding.input.target?.item_ids?.length
                      ? "chat.bound.target"
                      : "chat.bound.targetAll",
                    {
                      id: binding.targetTitle ?? t("chat.bound.draft"),
                      revision: binding.input.target?.revision,
                      count: binding.input.target?.item_ids?.length ?? 0,
                    },
                  )}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() =>
                set(sessionId, {
                  ...binding,
                  proposalId: undefined,
                  documentBody: undefined,
                  input: {
                    ...binding.input,
                    target: null,
                    document_target: null,
                  },
                })
              }
            >
              {t("chat.bound.removeTarget")}
            </Button>
          </>
        ) : null}
        <BoundMaterialPicker sessionId={sessionId} disabled={disabled} />
        {binding ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => set(sessionId, undefined)}
          >
            {t("chat.bound.clear")}
          </Button>
        ) : null}
      </div>
      {(binding?.input.materials ?? []).map((material, index) => (
        <div
          key={material.source_id}
          className="flex min-w-0 items-center gap-2"
        >
          <span className="min-w-0 flex-1 truncate">
            {binding?.materialTitles?.[material.source_id] ??
              material.source_id}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            aria-label={t("chat.bound.removeMaterial", { index: index + 1 })}
            onClick={() =>
              binding &&
              set(sessionId, {
                ...binding,
                input: {
                  ...binding.input,
                  materials: (binding.input.materials ?? []).filter(
                    (_, i) => index !== i,
                  ),
                },
              })
            }
          >
            {t("chat.bound.remove")}
          </Button>
        </div>
      ))}
      {(binding?.input.documents ?? []).map((doc) => (
        <div key={doc.document_id} className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate">
            {binding?.materialTitles?.[doc.document_id] ?? doc.document_id} / r
            {doc.revision}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() =>
              binding &&
              set(sessionId, {
                ...binding,
                input: {
                  ...binding.input,
                  documents: binding.input.documents?.filter(
                    (item) => item.document_id !== doc.document_id,
                  ),
                },
              })
            }
          >
            {t("chat.bound.remove")}
          </Button>
        </div>
      ))}
      {binding && !documentTarget ? (
        <label className="flex items-center gap-2">
          <Checkbox
            disabled={disabled}
            checked={binding.persistent}
            onCheckedChange={(persistent) =>
              set(sessionId, { ...binding, persistent })
            }
          />
          {t("chat.bound.keep")}
        </label>
      ) : null}
    </div>
  );
}
