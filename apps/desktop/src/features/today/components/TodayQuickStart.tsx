import { useContext } from "react";
import { Link } from "@tanstack/react-router";
import { MessagesSquare, PencilLine, Mic, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "@/components/ui/button";
import { QuickNoteContext } from "@/features/text-capture/QuickNoteContext";
import { CaptureActionsContext } from "@/components/layout/captureActionsContext";

export function TodayQuickStart() {
  const { t } = useTranslation();
  const openQuickNote = useContext(QuickNoteContext);
  const openCapture = useContext(CaptureActionsContext);
  return (
    <section aria-labelledby="today-quick-title">
      <h2 id="today-quick-title" className="today-heading">
        {t("today.workspace.quickStart")}
      </h2>
      <div className="today-quick-actions mt-3 grid gap-2">
        <Button
          variant="ghost"
          onClick={() => openQuickNote?.()}
          disabled={!openQuickNote}
        >
          <PencilLine aria-hidden="true" />
          {t("capture.note")}
        </Button>
        <Button
          variant="ghost"
          onClick={() => openCapture?.("capture.import")}
          disabled={!openCapture}
        >
          <Upload aria-hidden="true" />
          {t("capture.import")}
        </Button>
        <Button
          variant="ghost"
          onClick={() => openCapture?.("capture.record")}
          disabled={!openCapture}
        >
          <Mic aria-hidden="true" />
          {t("capture.record")}
        </Button>
        <Link to="/chat" className={buttonVariants({ variant: "ghost" })}>
          <MessagesSquare aria-hidden="true" />
          {t("today.workspace.startChat")}
        </Link>
      </div>
    </section>
  );
}
