import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/features/chat/api/types";
import { AnswerExcerptDialog } from "@/features/documents/AnswerExcerptDialog";
import { selectedAnswerText } from "@/features/documents/answerExcerpts";

export function AnswerExcerptButton({
  message,
  sessionId,
}: {
  message: ChatMessage;
  sessionId: string;
}) {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const captureSelection = () =>
    setSelection(
      selectedAnswerText(
        trigger.current
          ?.closest("[data-answer-message-id]")
          ?.querySelector("[data-answer-body]") ?? null,
      ),
    );
  return (
    <>
      <Button
        ref={trigger}
        variant="ghost"
        size="sm"
        className="text-muted-foreground hover:text-ink h-auto w-fit gap-1.5 px-2 py-1"
        onMouseDown={(event) => {
          captureSelection();
          event.preventDefault();
        }}
        onClick={(event) => {
          if (event.detail === 0) captureSelection();
          setOpen(true);
        }}
      >
        <FilePlus2 aria-hidden="true" className="size-3.5" />
        {t("documents.excerpts.add")}
      </Button>
      {open ? (
        <AnswerExcerptDialog
          message={message}
          sessionId={sessionId}
          selection={selection}
          onClose={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}
