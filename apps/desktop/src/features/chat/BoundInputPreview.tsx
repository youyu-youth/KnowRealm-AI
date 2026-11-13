import { useTranslation } from "react-i18next";
import type { components } from "@knowrealm/api-types";
import { PlanPhasesPreview } from "@/features/chat/PlanPhasesPreview";

export function BoundInputPreview({
  input,
}: {
  input: components["schemas"]["BoundInputSnapshot"] | null | undefined;
}) {
  const { t, i18n } = useTranslation();
  if (!input) return null;
  return (
    <section
      className="mb-4 flex min-w-0 flex-col gap-2"
      aria-label={t("chat.bound.snapshot")}
    >
      <h2 className="text-section">{t("chat.bound.snapshot")}</h2>
      {input.digest ? (
        <details>
          <summary className="text-body cursor-pointer">
            {t("chat.digest.selected", { count: input.digest.messages.length })}
          </summary>
          <ul className="mt-2 grid gap-1">
            {input.digest.messages.map((message) => (
              <li
                key={message.message_id}
                className="text-label text-muted-foreground"
              >
                {t(`chat.digest.role.${message.role}`)}{" "}
                {new Intl.DateTimeFormat(i18n.language, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(message.created_at))}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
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
      {input.document_target ? (
        <details>
          <summary className="text-body cursor-pointer break-words">
            {input.document_target.title} / r{input.document_target.revision}
          </summary>
          {input.document_target.fragments.map((fragment) => (
            <p
              key={`${fragment.node_id}:${fragment.child_index}`}
              className="text-body break-words whitespace-pre-wrap"
            >
              {fragment.text}
            </p>
          ))}
          {input.document_target.reference_context ? (
            <p className="text-body break-words whitespace-pre-wrap">
              {input.document_target.reference_context}
            </p>
          ) : null}
        </details>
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
