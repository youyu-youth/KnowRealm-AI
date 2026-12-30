import { ArrowLeft, ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { pageSizes, type PageSize } from "@/lib/pagination";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function Pagination({
  page,
  pageCount,
  pageSize,
  label,
  menuClassName,
  onChange,
}: {
  page: number;
  pageCount: number;
  pageSize: PageSize;
  label: string;
  menuClassName?: string;
  onChange: (page: number, size: PageSize) => void;
}) {
  const { t } = useTranslation();
  return (
    <nav
      className="mt-5 flex flex-wrap items-center justify-end gap-2"
      aria-label={label}
    >
      <Select
        value={pageSize}
        onValueChange={(size) => size && onChange(1, size)}
      >
        <SelectTrigger aria-label={t("pagination.sizeLabel")}>
          <SelectValue>{t("pagination.size", { count: pageSize })}</SelectValue>
        </SelectTrigger>
        <SelectContent className={menuClassName} alignItemWithTrigger={false}>
          {pageSizes.map((size) => (
            <SelectItem key={size} value={size}>
              {t("pagination.size", { count: size })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-label text-muted-foreground mr-2 tabular-nums">
        {t("pagination.page", { page, count: pageCount })}
      </span>
      <Button
        variant="outline"
        size="icon"
        disabled={page <= 1}
        aria-label={t("pagination.previous")}
        onClick={() => onChange(page - 1, pageSize)}
      >
        <ArrowLeft aria-hidden="true" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        disabled={page >= pageCount}
        aria-label={t("pagination.next")}
        onClick={() => onChange(page + 1, pageSize)}
      >
        <ArrowRight aria-hidden="true" />
      </Button>
    </nav>
  );
}
