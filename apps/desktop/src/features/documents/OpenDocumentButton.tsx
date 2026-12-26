import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "@/components/ui/button";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";

export function OpenDocumentButton({ documentId }: { documentId: string }) {
  const { t } = useTranslation();
  const workspace = useWorkbench();
  if (workspace)
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={
          !workspace.items.some(
            (item) => item.kind === "document" && item.id === documentId,
          )
        }
        onClick={() => workspace.openItem(`document:${documentId}`)}
      >
        {t("documents.open")}
      </Button>
    );
  return (
    <Link
      to="/documents/$documentId"
      params={{ documentId }}
      className={buttonVariants({ variant: "ghost", size: "sm" })}
    >
      {t("documents.open")}
    </Link>
  );
}
