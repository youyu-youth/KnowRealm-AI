import { useTranslation } from "react-i18next";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/features/chat/api/types";
import { OpenDocumentButton } from "@/features/documents/OpenDocumentButton";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";

export function ConversationDigestTask({
  turn,
  sessionId,
}: {
  turn: NonNullable<ChatMessage["turn"]>;
  sessionId: string;
}) {
  const { t } = useTranslation();
  const workspace = useWorkbench();
  const result = turn.digest_result;
  const proposal = workspace?.items.find(
    (item) => item.id === result?.proposal_id,
  );
  const status =
    proposal?.status === "FAILED"
      ? "conflict"
      : proposal?.status === "REJECTED"
        ? "rejected"
        : proposal?.status === "PENDING"
          ? "review"
          : turn.status;
  return (
    <section className="bg-surface-subtle flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
      <span className="text-label font-medium">{t("chat.digest.action")}</span>
      <span role="status" className="text-label text-muted-foreground">
        {turn.digest_error_code
          ? t(`errors.${turn.digest_error_code}`, t("chat.digest.FAILED"))
          : t(`chat.digest.${status}`)}
      </span>
      {result?.document_id ? (
        <OpenDocumentButton documentId={result.document_id} />
      ) : null}
      <Link
        to="/chat-context/$sessionId"
        params={{ sessionId }}
        search={{ turn: turn.id }}
        className="text-label text-muted-foreground underline underline-offset-2"
      >
        {t("chat.bound.inspect")}
      </Link>
      {workspace && proposal ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => workspace.openItem(`proposal:${proposal.id}`)}
        >
          {t("documents.aiEdit.suggestion")}
        </Button>
      ) : null}
    </section>
  );
}
