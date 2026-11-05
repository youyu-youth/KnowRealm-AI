import { useTranslation } from "react-i18next";
import type { components } from "@knowrealm/api-types";
import { PlanPhasesPreview } from "@/features/chat/PlanPhasesPreview";

export function BoundInputPreview({
  input,
}: {
  input: components["schemas"]["BoundInputSnapshot"] | null | undefined;
}) {
  const { t } = useTranslation();
  if (!input) return null;
  return (
    <section
      className="mb-4 flex min-w-0 flex-col gap-2"
      aria-label={t("chat.bound.snapshot")}
    >
      <h2 className="text-section">{t("chat.bound.snapshot")}</h2>
      {input.target ? (
        <p className="text-label break-all">
          {t(
            input.target.item_ids?.length
              ? "chat.bound.target"
              : "chat.bound.targetAll",
            {
              id: input.target_title ?? t("chat.bound.draft"),
              revision: input.target.revision,
              count: input.target.item_ids?.length ?? 0,
            },
          )}
        </p>
      ) : null}
      {input.target_content ? (
        <PlanPhasesPreview
          payload={input.target_content}
          snapshot={{ title: input.target_title ?? t("chat.bound.draft") }}
          t={t}
        />
      ) : null}
      {(input.materials ?? []).map((material, index) => (
        <details key={`${material.source_id}:${index}`}>
          <summary className="text-body cursor-pointer break-words">
            {material.title}
          </summary>
          <p className="text-label text-muted-foreground break-all">
            {material.source_id} / {material.source_version}
          </p>
          <p className="text-body break-words whitespace-pre-wrap">
            {material.content}
          </p>
        </details>
      ))}
      {(input.documents ?? []).map((doc) => (
        <details key={`${doc.document_id}:${doc.revision}`}>
          <summary className="text-body cursor-pointer break-words">
            {doc.title} / r{doc.revision}
          </summary>
          <p className="text-body break-words whitespace-pre-wrap">
            {doc.content}
          </p>
        </details>
      ))}
    </section>
  );
}
