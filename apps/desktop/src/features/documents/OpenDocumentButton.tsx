import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "@/components/ui/button";

export function OpenDocumentButton({ documentId }: { documentId: string }) {
  const { t } = useTranslation();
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
