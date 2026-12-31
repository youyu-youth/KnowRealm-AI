import { ContextMenu } from "@base-ui/react/context-menu";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  FileText,
  FileCode2,
  FileType2,
  Headphones,
  PanelRightOpen,
  Sparkles,
  Globe,
  BookOpenText,
  Layers,
  MoreHorizontal,
  Star,
  StickyNote,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { LibraryLayout, LibrarySelType } from "../librarySearch";
import { libraryCardFormat } from "../libraryCardFormat";
import { useCreateChatSession } from "@/features/chat/useCreateChatSession";
import {
  libraryApi,
  useToggleFavorite,
  type LibraryItemOut,
  type LibraryRecordOut,
} from "@/features/library/api/library";
import { libraryKeys } from "@/features/library/api/keys";
import { cn, formatSize } from "@/lib/utils";

export type LibraryCardEntry = {
  id: string;
  kind: LibrarySelType;
  sourceType: LibraryItemOut["source_type"] | "ASSET";
  title: string;
  updatedAt: string;
  courseName?: string | null;
  detail?: string;
  durationMs?: number;
  status: string;
  statusCode:
    LibraryItemOut["availability"] | LibraryRecordOut["status"] | "CONFIRMED";
  recordTitle?: string | null;
  item?: LibraryItemOut;
};

const icons = {
  audio: Headphones,
  markdown: FileCode2,
  pdf: FileType2,
  docx: FileText,
  html: Globe,
  txt: StickyNote,
  document: FileText,
  book: BookOpen,
  asset: Layers,
};

function ContentPreview({ item }: { item: LibraryItemOut }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const preview = useQuery({
    queryKey: [...libraryKeys.itemContent(item.id), "preview"],
    queryFn: () => libraryApi.getItemContent(item.id, 800),
    enabled:
      visible && item.availability === "RETRIEVABLE" && item.deleted_at == null,
    staleTime: 60_000,
  });
  return (
    <span ref={ref} className="library-excerpt">
      {preview.isError
        ? t("library.cards.previewError")
        : preview.data?.content}
    </span>
  );
}

export function LibraryCard({
  entry,
  layout,
  selected,
  onSelect,
}: {
  entry: LibraryCardEntry;
  layout: LibraryLayout;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t, i18n } = useTranslation();
  const favorite = useToggleFavorite();
  const createChat = useCreateChatSession();
  const item = entry.item;
  const format = libraryCardFormat(entry.sourceType, item);
  const Icon = entry.kind === "record" ? BookOpenText : icons[format];
  const formatLabel = t(`library.cards.formats.${format}`);
  const web = entry.sourceType === "WEB";
  const grid = layout === "grid";
  let host: string | undefined;
  if (web && item?.origin_uri) {
    try {
      host = new URL(item.origin_uri).hostname;
    } catch {
      /* 历史来源可能不是有效 URL。 */
    }
  }
  const date = new Date(entry.updatedAt);
  const meta = [
    item
      ? formatLabel
      : t(
          entry.kind === "record"
            ? "library.domains.records"
            : "library.domains.assets",
        ),
    entry.courseName ?? t("library.filters.unclassified"),
    item?.file_size != null ? formatSize(item.file_size) : null,
    entry.durationMs
      ? `${Math.floor(entry.durationMs / 60000)}:${String(Math.floor(entry.durationMs / 1000) % 60).padStart(2, "0")}`
      : null,
    host,
    item?.deleted_at
      ? t("library.inspector.deletedAt", {
          time: new Date(item.deleted_at).toLocaleString(i18n.language),
        })
      : null,
    !grid && entry.recordTitle,
  ]
    .filter(Boolean)
    .join(" / ");
  const toggleFavorite = () => {
    if (item) favorite.mutate({ itemId: item.id, favorite: !item.favorite });
  };
  const interpret = () => {
    if (item)
      createChat.mutate({
        mode: "ASK",
        scope: "LIBRARY_ITEM",
        library_item_id: item.id,
      });
  };
  const menuItems = (
    <>
      <DropdownMenuItem onClick={onSelect}>
        <PanelRightOpen aria-hidden />
        {t("library.cards.openDetails")}
      </DropdownMenuItem>
      {item && item.deleted_at == null ? (
        <>
          <DropdownMenuItem
            onClick={toggleFavorite}
            disabled={favorite.isPending}
          >
            <Star
              aria-hidden
              className={item.favorite ? "fill-current" : undefined}
            />
            {t(
              item.favorite
                ? "library.cards.unfavorite"
                : "library.favoriteToggle",
            )}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={interpret}
            disabled={createChat.isPending || item.status === "ARCHIVED"}
          >
            <Sparkles aria-hidden />
            {t("library.inspector.aiInterpret")}
          </DropdownMenuItem>
        </>
      ) : null}
    </>
  );
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={<article />}
        className={cn("library-card", selected && "library-card-selected")}
        data-kind={entry.kind}
        data-format={format}
      >
        <button
          type="button"
          className="library-card-body"
          onClick={onSelect}
          aria-pressed={selected}
          aria-label={entry.title}
          title={entry.title}
        >
          <Icon className="library-icon" aria-hidden />
          <span className="library-card-title">{entry.title}</span>
          <span className="library-meta" title={meta}>
            {meta}
          </span>
          {grid &&
            (item?.availability === "FAILED" ? (
              <span className="library-excerpt text-destructive">
                {t("library.inspector.failedHint")}
              </span>
            ) : item &&
              item.deleted_at == null &&
              item.availability === "RETRIEVABLE" ? (
              <ContentPreview item={item} />
            ) : (
              <span className="library-excerpt">
                {entry.detail ||
                  entry.recordTitle ||
                  (entry.kind === "record"
                    ? t(`library.sourceTypes.${entry.sourceType}`)
                    : null)}
              </span>
            ))}
          <span
            className="library-status"
            data-status={entry.statusCode}
            title={entry.status}
          >
            {entry.status}
          </span>
          <time
            dateTime={entry.updatedAt}
            title={date.toLocaleString(i18n.language)}
          >
            {Number.isNaN(date.getTime())
              ? entry.updatedAt
              : date.toLocaleDateString(i18n.language, {
                  year: "numeric",
                  month: "2-digit",
                  day: "2-digit",
                })}
          </time>
        </button>
        <div className="library-card-actions">
          {grid && web && item && item.deleted_at == null ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("library.inspector.aiInterpret")}
              title={t("library.inspector.aiInterpret")}
              disabled={createChat.isPending || item.status === "ARCHIVED"}
              onClick={interpret}
            >
              <Sparkles aria-hidden />
            </Button>
          ) : null}
          {item && item.deleted_at == null ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("library.favoriteToggle")}
              title={t(
                item.favorite
                  ? "library.cards.unfavorite"
                  : "library.favoriteToggle",
              )}
              aria-pressed={item.favorite}
              disabled={favorite.isPending}
              onClick={toggleFavorite}
            >
              <Star
                className={item.favorite ? "fill-current" : undefined}
                aria-hidden
              />
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon" />}
              aria-label={t("library.cards.actions", { title: entry.title })}
            >
              <MoreHorizontal aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {menuItems}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {favorite.isError ? (
          <p role="alert" className="text-destructive text-label px-4 pb-3">
            {favorite.error.message}
          </p>
        ) : null}
        {createChat.isError ? (
          <p role="alert" className="text-destructive text-label px-4 pb-3">
            {createChat.error.message}
          </p>
        ) : null}
      </ContextMenu.Trigger>
      <DropdownMenuContent className="w-52">{menuItems}</DropdownMenuContent>
    </ContextMenu.Root>
  );
}
