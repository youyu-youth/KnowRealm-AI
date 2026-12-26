import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "@/components/ui/button";
import type { DocumentSummary } from "@/features/documents/api";

export function DocumentLibraryRow({
  document,
  deleted,
  disabled,
  onRestore,
  onOpen,
  onNavigate,
}: {
  document: DocumentSummary;
  deleted: boolean;
  disabled: boolean;
  onRestore: () => void;
  onOpen?: () => void;
  onNavigate: () => void;
}) {
  const { t } = useTranslation();
  return (
    <li className="hover:bg-surface-subtle flex min-w-0 items-center gap-3 rounded-md px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-body truncate" title={document.title}>
          {document.title}
        </p>
        <span className="text-label text-muted-foreground tabular-nums">
          r{document.revision}
        </span>
      </div>
      {deleted ? (
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={onRestore}
        >
          {t("documents.restoreDocument")}
        </Button>
      ) : onOpen ? (
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={onOpen}
        >
          {t("documents.open")}
        </Button>
      ) : (
        <Link
          className={buttonVariants({ variant: "secondary", size: "sm" })}
          to="/documents/$documentId"
          params={{ documentId: document.id }}
          onClick={onNavigate}
        >
          {t("documents.open")}
        </Link>
      )}
    </li>
  );
}
