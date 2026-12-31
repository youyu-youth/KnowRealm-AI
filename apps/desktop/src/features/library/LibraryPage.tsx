import { useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  Clock3,
  ChevronDown,
  ArrowDown,
  ArrowUp,
  ArrowLeft,
  ArrowUpRight,
  Inbox,
  LibraryBig,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  SlidersHorizontal,
  X,
  ExternalLink,
  FileText,
  FolderSearch,
  Globe,
  Mic,
  LayoutGrid,
  List as ListIcon,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  RefreshCw,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { WorkbenchResizeHandle } from "@/features/workbench/WorkbenchResizeHandle";
import {
  LibraryCard,
  type LibraryCardEntry,
} from "@/features/library/components/LibraryCard";
import "@/features/library/library.css";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { formatSize } from "@/lib/utils";
import {
  AddLibraryItemDialog,
  type AddLibraryItemInitial,
} from "@/features/library/components/AddLibraryItemDialog";
import { DeleteItemDialog } from "@/features/library/components/DeleteItemDialog";
import { EditItemDialog } from "@/features/library/components/EditItemDialog";
import { OrganizeDialog } from "@/features/library/components/OrganizeDialog";
import { useCreateChatSession } from "@/features/chat/useCreateChatSession";
import { revealLibrarySnapshot } from "@/services/tauri/libraryFiles";
import { openWebUrl } from "@/services/tauri/webLinks";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetBody,
  SheetClose,
} from "@/components/ui/sheet";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/common/Pagination";
import { pageSizes } from "@/lib/pagination";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MarkdownContent } from "@/components/common/MarkdownContent";
import { libraryCardFormat } from "./libraryCardFormat";
import { StatusTag, type StatusTagTone } from "@/components/common/StatusTag";
import { ToggleChip } from "@/components/common/ToggleChip";
import { useActiveCourses } from "@/features/courses/api/queries";
import {
  useLibraryAssets,
  useLibraryItemAction,
  type LibraryItemsParams,
  useLibraryItemContent,
  useLibraryItemDetail,
  useLibraryItems,
  useLibraryRecords,
  type LibraryAssetOut,
  type LibraryItemOut,
  type LibraryRecordOut,
} from "@/features/library/api/library";
import { isLibraryDomain } from "@/features/library/librarySearch";
import type {
  LibraryLayout,
  LibraryDomain,
  LibrarySearch,
  LibrarySelType,
  LibrarySourceTypeFilter,
  LibraryView,
} from "@/features/library/librarySearch";

const VISIBLE_COURSE_LIMIT = 6;

const domainValues: LibraryDomain[] = ["all", "sources", "records", "assets"];
const viewValues: Exclude<LibraryView, "all">[] = [
  "recent",
  "favorites",
  "needsReview",
  "archived",
  "trash",
];

const sourceTypeIcon: Record<string, LucideIcon> = {
  AUDIO: Mic,
  DOCUMENT: FileText,
  WEB: Globe,
  BOOK: BookOpen,
  TEXT: StickyNote,
};

const availabilityTone: Record<string, StatusTagTone> = {
  PROCESSING: "warning",
  RETRIEVABLE: "success",
  FAILED: "danger",
  EMPTY: "neutral",
};

const sourceTypeFilters: LibrarySourceTypeFilter[] = [
  "AUDIO",
  "DOCUMENT",
  "WEB",
  "TEXT",
  "BOOK",
];

const availabilityFilters = [
  "RETRIEVABLE",
  "PROCESSING",
  "FAILED",
  "EMPTY",
] as const;

function captureSourceType(
  captureType: LibraryRecordOut["capture_type"],
): LibraryItemOut["source_type"] {
  return captureType === "RECORDING" || captureType === "AUDIO_IMPORT"
    ? "AUDIO"
    : captureType === "PASTE" || captureType === "QUICK_NOTE"
      ? "TEXT"
      : captureType === "CLIP"
        ? "WEB"
        : "DOCUMENT";
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SourceTypeIcon({ sourceType }: { sourceType: string }) {
  const Icon = sourceTypeIcon[sourceType] ?? FileText;
  return <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />;
}

// ---------------------------------------------------------------------------
// 课程筛选：保留选中课程，其余超量课程收进菜单。

function SidebarNav({
  onCollapse,
  search,
  onSearchChange,
}: {
  onCollapse: () => void;
  search: LibrarySearch;
  onSearchChange: (next: LibrarySearch) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { courses } = useActiveCourses();
  const selectedCourse = courses.find(
    (course) => course.id === search.courseId,
  );
  const firstCourses = courses.slice(0, VISIBLE_COURSE_LIMIT);
  const visibleCourses =
    selectedCourse && !firstCourses.includes(selectedCourse)
      ? [...firstCourses.slice(0, VISIBLE_COURSE_LIMIT - 1), selectedCourse]
      : firstCourses;
  const hiddenCourses = courses.filter(
    (course) => !visibleCourses.includes(course),
  );
  const setPatch = (patch: LibrarySearch) =>
    onSearchChange({ ...search, ...patch });
  const selectCourse = (courseId: string) =>
    setPatch({
      courseId,
      view: search.view === "needsReview" ? undefined : search.view,
    });

  return (
    <nav
      aria-label={t("library.groups.courses")}
      className="library-course-nav"
    >
      <div className="library-brand">
        <LibraryBig aria-hidden />
        <h1>{t("library.title")}</h1>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto"
          aria-label={t("library.workspace.collapse")}
          onClick={onCollapse}
        >
          <PanelLeftClose aria-hidden />
        </Button>
      </div>
      <div className="library-nav-items">
        <Button
          variant="ghost"
          aria-current={!search.courseId && !search.view ? "true" : undefined}
          onClick={() => setPatch({ courseId: undefined, view: undefined })}
        >
          <LayoutGrid aria-hidden />
          {t("library.workspace.allCourses")}
        </Button>
        <h2>{t("library.domains.sources")}</h2>
        {viewValues.map((value) => {
          const Icon = {
            recent: Clock3,
            favorites: Star,
            needsReview: Inbox,
            archived: Archive,
            trash: Trash2,
          }[value];
          const active =
            search.view === value &&
            (!search.domain || search.domain === "sources");
          return (
            <Button
              key={value}
              variant="ghost"
              aria-pressed={active}
              onClick={() =>
                setPatch({
                  domain: "sources",
                  view: active ? undefined : value,
                  courseId:
                    value === "needsReview" ? undefined : search.courseId,
                })
              }
            >
              <Icon aria-hidden />
              {t(`library.views.${value}`)}
            </Button>
          );
        })}
        <div className="mt-4 flex items-center justify-between pl-3">
          <h2>{t("library.groups.courses")}</h2>
          <Button
            variant="ghost"
            size="icon"
            title={t("library.groups.viewAllCourses")}
            aria-label={t("library.groups.viewAllCourses")}
            onClick={() => void navigate({ to: "/spaces" })}
          >
            <ArrowUpRight aria-hidden />
          </Button>
        </div>
        {visibleCourses.map((course) => (
          <Button
            variant="ghost"
            key={course.id}
            aria-current={search.courseId === course.id ? "true" : undefined}
            title={course.name}
            onClick={() => selectCourse(course.id)}
          >
            <BookOpen aria-hidden />
            <span className="truncate">{course.name}</span>
          </Button>
        ))}
        {hiddenCourses.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" className="library-more-courses" />
              }
            >
              {t("library.groups.moreCourses", { count: hiddenCourses.length })}
              <ChevronDown aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-h-64 max-w-72 overflow-y-auto">
              <DropdownMenuGroup>
                {hiddenCourses.map((course) => (
                  <DropdownMenuItem
                    key={course.id}
                    title={course.name}
                    onClick={() => selectCourse(course.id)}
                  >
                    <BookOpen aria-hidden />
                    <span className="truncate">{course.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {courses.length === 0 ? (
          <p className="text-muted-foreground px-2 py-3 text-sm">
            {t("library.groups.noCourses")}
          </p>
        ) : null}
      </div>
      <div className="shrink-0 border-t pt-3">
        <Button
          variant="ghost"
          className="library-classify-link"
          title={t("library.workspace.classifyHint")}
          onClick={() => void navigate({ to: "/inbox" })}
        >
          <Inbox aria-hidden />
          {t("library.workspace.classify")}
          <ArrowUpRight className="ml-auto" aria-hidden />
        </Button>
      </div>
    </nav>
  );
}

function LibraryToolbar({
  search,
  count,
  courseName,
  onChange,
  onLayout,
}: {
  search: LibrarySearch;
  count: number;
  courseName?: string;
  onChange: (next: LibrarySearch) => void;
  onLayout: (layout: LibraryLayout) => void;
}) {
  const { t } = useTranslation();
  const layout = search.layout ?? "list";
  const domain = search.domain ?? "all";
  const sources = domain === "sources" || domain === "all";
  return (
    <>
      <div className="library-viewbar">
        <Tabs
          value={domain}
          onValueChange={(value) => {
            if (isLibraryDomain(value) && value !== domain)
              onChange({
                ...search,
                domain: value === "all" ? undefined : value,
                view: undefined,
                sourceType: undefined,
                availability: undefined,
              });
          }}
        >
          <TabsList
            variant="line"
            className="library-domain-tabs"
            aria-label={t("library.groups.domain")}
          >
            {domainValues.map((value) => (
              <TabsTrigger key={value} value={value}>
                {t(`library.domains.${value}`)}
                {domain === value && (
                  <span
                    aria-hidden
                    title={t("library.workspace.visibleCount", { count })}
                  >
                    {count}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div
          className="ml-auto flex items-center gap-1"
          role="group"
          aria-label={t("library.workspace.layout")}
        >
          {sources && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    aria-label={t("library.workspace.filters")}
                  />
                }
              >
                <SlidersHorizontal aria-hidden />
                <span>{t("library.workspace.filters")}</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>
                    {t("library.workspace.types")}
                  </DropdownMenuLabel>
                  {sourceTypeFilters.map((type) => (
                    <DropdownMenuCheckboxItem
                      key={type}
                      checked={search.sourceType === type}
                      onCheckedChange={(checked) =>
                        onChange({
                          ...search,
                          domain: "sources",
                          sourceType: checked ? type : undefined,
                        })
                      }
                    >
                      {t(`library.sourceTypes.${type}`)}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuGroup>
                <DropdownMenuGroup>
                  <DropdownMenuLabel>
                    {t("library.workspace.availability")}
                  </DropdownMenuLabel>
                  {availabilityFilters.map((state) => (
                    <DropdownMenuCheckboxItem
                      key={state}
                      checked={search.availability === state}
                      onCheckedChange={(checked) =>
                        onChange({
                          ...search,
                          domain: "sources",
                          availability: checked ? state : undefined,
                        })
                      }
                    >
                      {t(`library.availability.${state}`)}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            variant="ghost"
            size="icon"
            title={t("library.layout.list")}
            aria-label={t("library.layout.list")}
            aria-pressed={layout === "list"}
            onClick={() => onLayout("list")}
          >
            <ListIcon aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            title={t("library.layout.grid")}
            aria-label={t("library.layout.grid")}
            aria-pressed={layout === "grid"}
            onClick={() => onLayout("grid")}
          >
            <LayoutGrid aria-hidden />
          </Button>
        </div>
      </div>
      <div className="library-criteria">
        {search.courseId && (
          <ToggleChip
            active
            onClick={() => onChange({ ...search, courseId: undefined })}
          >
            <span className="truncate">
              {courseName ?? t("library.filters.courseFilterActive")}
            </span>
            <X aria-hidden />
          </ToggleChip>
        )}
        {sources && search.view && (
          <ToggleChip
            active
            onClick={() => onChange({ ...search, view: undefined })}
          >
            {t(`library.views.${search.view}`)}
            <X aria-hidden />
          </ToggleChip>
        )}
        {sources && search.sourceType && (
          <ToggleChip
            active
            onClick={() => onChange({ ...search, sourceType: undefined })}
          >
            {t(`library.sourceTypes.${search.sourceType}`)}
            <X aria-hidden />
          </ToggleChip>
        )}
        {sources && search.availability && (
          <ToggleChip
            active
            onClick={() => onChange({ ...search, availability: undefined })}
          >
            {t(`library.availability.${search.availability}`)}
            <X aria-hidden />
          </ToggleChip>
        )}
      </div>
    </>
  );
}

// 检查器

function MetaRow({ label, value }: { label: string; value: string | null }) {
  if (value === null || value === "") return null;
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-muted-foreground text-label shrink-0">{label}</dt>
      <dd className="text-label text-right break-all">{value}</dd>
    </div>
  );
}

function ItemInspector({
  itemId,
  detailTab,
  onTabChange,
  onEdit,
  onManualPaste,
  onReingest,
}: {
  itemId: string;
  detailTab: LibrarySearch["detailTab"];
  onTabChange: (tab: LibrarySearch["detailTab"]) => void;
  onEdit: (item: LibraryItemOut) => void;
  onManualPaste: (item: { origin_uri: string | null; title: string }) => void;
  onReingest: (item: { origin_uri: string | null; title: string }) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const detail = useLibraryItemDetail(itemId);
  const content = useLibraryItemContent(itemId);
  const item = detail.data;
  // 「AI 解读」（工单 04）：对该资料创建 LIBRARY_ITEM 会话并跳转对话页。
  const createChatSession = useCreateChatSession();
  const interpret = () =>
    createChatSession.mutate({
      mode: "ASK",
      scope: "LIBRARY_ITEM",
      library_item_id: itemId,
    });
  // 生命周期动作（工单 05）：编辑/归档切换/删除/重试/重抓/重建索引/回收站恢复。
  const lifecycle = useLibraryItemAction();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const runLifecycle = (
    action: Parameters<typeof lifecycle.mutate>[0]["action"],
  ) => {
    setActionError(null);
    setActionNotice(null);
    lifecycle.mutate(
      { action, itemId },
      {
        onError: (error) => setActionError(error.message),
        onSuccess: () => {
          if (action === "refetch") {
            setActionNotice(t("library.inspector.refetchDone"));
          }
        },
      },
    );
  };
  if (detail.isPending) {
    return (
      <div className="text-muted-foreground flex items-center gap-2 py-6 text-sm">
        <Spinner className="size-4" /> {t("library.inspector.loading")}
      </div>
    );
  }
  if (detail.isError || item === undefined) {
    return (
      <p className="text-muted-foreground py-6 text-sm">
        {t("library.inspector.itemError")}
      </p>
    );
  }
  // 宽松判空：历史 mock/载荷无该字段时视为未删除。
  const inTrash = item.deleted_at != null;
  return (
    <div className="space-y-4">
      <div>
        <h3>{item.title}</h3>
        <div className="text-body-dense text-ink-muted flex flex-wrap items-center gap-2">
          <SourceTypeIcon sourceType={item.source_type} />
          <span>{t(`library.sourceTypes.${item.source_type}`)}</span>
          <span>{item.course_name ?? t("library.filters.unclassified")}</span>
          <StatusTag tone={availabilityTone[item.availability] ?? "neutral"}>
            {t(`library.availability.${item.availability}`)}
          </StatusTag>
          {item.deleted_at &&
            t("library.inspector.deletedAt", {
              time: formatDateTime(item.deleted_at),
            })}
        </div>
      </div>

      <div className="library-item-actions @container">
        {inTrash ? (
          <>
            <Button
              variant="outline"
              onClick={() => runLifecycle("restore")}
              disabled={lifecycle.isPending}
            >
              <ArchiveRestore aria-hidden />
              {t("library.inspector.restore")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => setDeleteOpen(true)}
              disabled={lifecycle.isPending}
            >
              <Trash2 aria-hidden />
              {t("library.inspector.purge")}
            </Button>
          </>
        ) : (
          <>
            <Button
              className="library-interpret"
              onClick={interpret}
              disabled={
                createChatSession.isPending || item.status === "ARCHIVED"
              }
              title={
                item.status === "ARCHIVED"
                  ? t("library.inspector.aiInterpretUnavailable")
                  : undefined
              }
            >
              <Sparkles aria-hidden />
              {createChatSession.isPending
                ? t("library.inspector.aiInterpretPending")
                : t("library.inspector.aiInterpret")}
            </Button>
            <Button
              variant="outline"
              onClick={() => onEdit(item)}
              title={t("library.inspector.edit")}
              aria-label={t("library.inspector.edit")}
            >
              <Pencil aria-hidden />
              <span className="hidden @min-[23rem]:inline">
                {t("library.inspector.edit")}
              </span>
            </Button>
          </>
        )}
        <div className="ml-auto flex items-center gap-1">
          {item.origin_uri && (
            <Button
              size="icon"
              variant="ghost"
              title={t("library.inspector.openOrigin")}
              aria-label={t("library.inspector.openOrigin")}
              onClick={() => void openWebUrl(item.origin_uri ?? "")}
            >
              <ExternalLink aria-hidden />
            </Button>
          )}
          {item.local_path && (
            <Button
              size="icon"
              variant="ghost"
              title={t("library.inspector.revealFile")}
              aria-label={t("library.inspector.revealFile")}
              onClick={() => void revealLibrarySnapshot(item.local_path ?? "")}
            >
              <FolderSearch aria-hidden />
            </Button>
          )}
          {!inTrash && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon" />}
                title={t("library.inspector.more")}
                aria-label={t("library.inspector.more")}
              >
                <MoreHorizontal aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() =>
                    runLifecycle(
                      item.status === "ARCHIVED" ? "unarchive" : "archive",
                    )
                  }
                  disabled={lifecycle.isPending}
                >
                  {item.status === "ARCHIVED" ? (
                    <ArchiveRestore aria-hidden />
                  ) : (
                    <Archive aria-hidden />
                  )}
                  {item.status === "ARCHIVED"
                    ? t("library.inspector.unarchive")
                    : t("library.inspector.archive")}
                </DropdownMenuItem>
                {item.source_type === "WEB" && (
                  <DropdownMenuItem
                    onClick={() => runLifecycle("refetch")}
                    disabled={lifecycle.isPending}
                    title={t("library.inspector.refetchHint")}
                  >
                    <RefreshCw aria-hidden />
                    {t("library.inspector.refetch")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onClick={() => runLifecycle("rebuild-index")}
                  disabled={lifecycle.isPending}
                >
                  <Wrench aria-hidden />
                  {t("library.inspector.rebuildIndex")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setDeleteOpen(true)}
                  disabled={lifecycle.isPending}
                >
                  <Trash2 aria-hidden />
                  {t("library.inspector.delete")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {inTrash && (
        <p className="text-muted-foreground text-label">
          {t("library.inspector.trashHint")}
        </p>
      )}
      {createChatSession.isError && (
        <p role="alert" className="text-destructive text-label">
          {createChatSession.error.message}
        </p>
      )}

      {actionNotice ? (
        <p className="text-label text-muted-foreground" role="status">
          {actionNotice}
        </p>
      ) : null}
      {actionError || lifecycle.isError ? (
        <p role="alert" className="text-destructive text-label">
          {actionError ?? lifecycle.error?.message}
        </p>
      ) : null}

      {item.availability === "FAILED" ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            {/* 只有抓取域专属错误码有面向任务的文案；INTERNAL_ERROR 等通用码
                复用 HTTP 500 文案（含请求编号插值）会误导为请求失败 */}
            {item.failed_error_code?.startsWith("WEB_FETCH_")
              ? t(`errors.${item.failed_error_code}`)
              : t("library.inspector.failedHint")}
          </AlertDescription>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => runLifecycle("retry")}
              disabled={lifecycle.isPending}
            >
              <RotateCcw className="size-4" aria-hidden />
              {t("library.inspector.retry")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onReingest(item)}
              disabled={item.source_type !== "WEB"}
            >
              {t("library.inspector.reingest")}
            </Button>
            {item.source_type === "WEB" ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onManualPaste(item)}
              >
                {t("library.inspector.manualPaste")}
              </Button>
            ) : null}
          </div>
        </Alert>
      ) : null}

      {deleteOpen ? (
        <DeleteItemDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          item={item}
          permanent={inTrash}
        />
      ) : null}

      <Tabs
        value={detailTab ?? "preview"}
        onValueChange={(next) =>
          onTabChange(next === "raw" || next === "info" ? next : undefined)
        }
        className="library-reading"
      >
        <TabsList
          variant="line"
          className="library-domain-tabs"
          aria-label={t("library.inspector.title")}
        >
          <TabsTrigger value="preview">
            {t("library.inspector.preview")}
          </TabsTrigger>
          <TabsTrigger value="raw">{t("library.inspector.raw")}</TabsTrigger>
          <TabsTrigger value="info">
            {t("library.inspector.sourceMeta")}
          </TabsTrigger>
        </TabsList>
        <TabsContent
          value={detailTab ?? "preview"}
          key={detailTab ?? "preview"}
        >
          {detailTab === "info" ? (
            <div className="space-y-4">
              <dl className="divide-y">
                <MetaRow
                  label={t("library.inspector.originUri")}
                  value={item.origin_uri}
                />
                <MetaRow
                  label={t("library.inspector.localPath")}
                  value={item.local_path}
                />
                <MetaRow
                  label={t("library.inspector.mime")}
                  value={item.mime_type}
                />
                <MetaRow
                  label={t("library.inspector.size")}
                  value={formatSize(item.file_size)}
                />
                <MetaRow
                  label={t("library.inspector.segmentCount")}
                  value={String(item.segment_count)}
                />
                <MetaRow
                  label={t("library.inspector.updated")}
                  value={formatDateTime(item.updated_at)}
                />
              </dl>

              {item.derived_records.length > 0 ? (
                <section>
                  <h4 className="text-label text-muted-foreground font-label mb-1">
                    {t("library.inspector.derivedRecords")}
                  </h4>
                  <ul className="space-y-1">
                    {item.derived_records.map((record) => (
                      <li key={record.record_id}>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-full justify-start truncate"
                          onClick={() =>
                            void navigate({
                              to: "/records/$recordId",
                              params: { recordId: record.record_id },
                            })
                          }
                        >
                          {record.title}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          ) : content.isPending ? (
            <Spinner className="size-4" />
          ) : content.isError || !content.data?.content ? (
            <p className="text-muted-foreground text-sm">
              {t("library.inspector.previewEmpty")}
            </p>
          ) : (
            <>
              {detailTab === "raw" ? (
                <pre className="library-raw">{content.data.content}</pre>
              ) : ["audio", "pdf", "docx", "txt"].includes(
                  libraryCardFormat(item.source_type, item),
                ) ? (
                <p className="leading-7 whitespace-pre-wrap">
                  {content.data.content}
                </p>
              ) : (
                <MarkdownContent
                  markdown={content.data.content}
                  documentPreview
                />
              )}
              {content.data.truncated && (
                <p className="text-muted-foreground text-label mt-3">
                  {t("library.inspector.previewTruncated")}
                </p>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

type PreviewLink = (kind: LibrarySelType, id: string) => void;

function RecordSource({
  id,
  item,
  onPreview,
}: {
  id: string;
  item?: LibraryItemOut;
  onPreview: PreviewLink;
}) {
  const { t } = useTranslation();
  // 关联资料可能不在当前筛选结果或首屏返回的资料中。
  const detail = useLibraryItemDetail(item ? null : id);
  const source = item ?? detail.data;
  return (
    <li>
      <Button
        variant="ghost"
        className="max-w-full"
        onClick={() => onPreview("item", id)}
      >
        {source ? (
          <SourceTypeIcon sourceType={source.source_type} />
        ) : (
          <FileText aria-hidden />
        )}
        <span className="truncate">
          {source?.title ??
            t(
              detail.isPending
                ? "library.inspector.loading"
                : "library.inspector.itemError",
            )}
        </span>
      </Button>
    </li>
  );
}

function RecordInspector({
  onPreview,
  record,
  items,
}: {
  onPreview: PreviewLink;
  record: LibraryRecordOut;
  items: LibraryItemOut[];
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <div>
        <h3>{record.title}</h3>
        <p className="text-muted-foreground text-label">
          {record.course_name ?? t("library.filters.unclassified")} /{" "}
          {t(`spaces.records.status.${record.status}`)}
        </p>
      </div>
      <section>
        <h4 className="text-label text-muted-foreground font-label mb-1">
          {t("library.inspector.recordSources")}
        </h4>
        {record.library_item_ids.length > 0 ? (
          <ul className="space-y-1">
            {record.library_item_ids.map((id) => (
              <RecordSource
                key={id}
                id={id}
                item={items.find((item) => item.id === id)}
                onPreview={onPreview}
              />
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">
            {t("library.inspector.noSources")}
          </p>
        )}
      </section>
      <section>
        <h4 className="text-label text-muted-foreground font-label mb-1">
          {t("library.inspector.recordAssets")}
        </h4>
        <p className="text-muted-foreground mb-2 text-sm">
          {t("library.inspector.recordAssetsHint")}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            void navigate({
              to: "/records/$recordId",
              params: { recordId: record.id },
            })
          }
        >
          {t("library.inspector.openRecord")}
        </Button>
      </section>
    </div>
  );
}

function AssetInspector({
  asset,
  onPreview,
}: {
  asset: LibraryAssetOut;
  onPreview: PreviewLink;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <div>
        <h3>{asset.name}</h3>
        <dl>
          <MetaRow
            label={t("library.groups.courses")}
            value={asset.course_name ?? t("library.filters.unclassified")}
          />
          <MetaRow
            label={t("library.inspector.updated")}
            value={formatDateTime(asset.updated_at)}
          />
          <MetaRow
            label={t("library.inspector.importance")}
            value={asset.importance.toFixed(1)}
          />
        </dl>
      </div>
      {asset.detail ? (
        <p className="text-base leading-relaxed break-words whitespace-pre-wrap">
          {asset.detail}
        </p>
      ) : null}
      <section>
        <h4 className="text-label text-muted-foreground font-label mb-1">
          {t("library.inspector.assetRecord")}
        </h4>
        {asset.record_title ? (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              className="min-w-0 flex-1 justify-start"
              onClick={() => onPreview("record", asset.record_id)}
            >
              <BookOpen aria-hidden />
              <span className="truncate">{asset.record_title}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t("library.inspector.openRecord")}
              title={t("library.inspector.openRecord")}
              onClick={() =>
                void navigate({
                  to: "/records/$recordId",
                  params: { recordId: asset.record_id },
                })
              }
            >
              <ArrowUpRight aria-hidden />
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function Inspector({
  onPreview,
  onTabChange,
  onEdit,
  search,
  items,
  records,
  assets,
  onManualPaste,
  onReingest,
}: {
  onPreview: PreviewLink;
  onTabChange: (tab: LibrarySearch["detailTab"]) => void;
  onEdit: (item: LibraryItemOut) => void;
  search: LibrarySearch;
  items: LibraryItemOut[];
  records: LibraryRecordOut[];
  assets: LibraryAssetOut[];
  onManualPaste: (item: { origin_uri: string | null; title: string }) => void;
  onReingest: (item: { origin_uri: string | null; title: string }) => void;
}) {
  const { t } = useTranslation();
  if (!search.sel || !search.selType) {
    return (
      <p className="text-muted-foreground py-6 text-sm">
        {t("library.inspector.noneSelected")}
      </p>
    );
  }
  if (search.selType === "item") {
    return (
      <ItemInspector
        key={search.sel}
        itemId={search.sel}
        detailTab={search.detailTab}
        onTabChange={onTabChange}
        onEdit={onEdit}
        onManualPaste={onManualPaste}
        onReingest={onReingest}
      />
    );
  }
  if (search.selType === "record") {
    const record = records.find((row) => row.id === search.sel);
    if (record === undefined) {
      return (
        <p className="text-muted-foreground py-6 text-sm">
          {t("library.inspector.notFound")}
        </p>
      );
    }
    return (
      <RecordInspector onPreview={onPreview} record={record} items={items} />
    );
  }
  const asset = assets.find((row) => row.id === search.sel);
  if (asset === undefined) {
    return (
      <p className="text-muted-foreground py-6 text-sm">
        {t("library.inspector.notFound")}
      </p>
    );
  }
  return <AssetInspector onPreview={onPreview} asset={asset} />;
}

// ---------------------------------------------------------------------------
// 主页面

export function LibraryPage({
  search,
  onSearchChange,
}: {
  search: LibrarySearch;
  onSearchChange: (next: LibrarySearch) => void;
}) {
  const { t } = useTranslation();
  const root = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const detailPane = useRef<HTMLDivElement>(null);
  const detailPanel = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [detailWidth, setDetailWidth] = useState<number>();
  // 编辑表单独立于预览，调整窗口大小时保留未提交的输入。
  const [editing, setEditing] = useState<LibraryItemOut | null>(null);
  const [trail, setTrail] = useState<Pick<LibrarySearch, "sel" | "selType">[]>(
    [],
  );
  const inspectorOpen = Boolean(search.sel && search.selType);
  const compact = width > 0 && width < 55;
  const showNav = !compact && !collapsed;
  const inline = width >= (showNav ? 73 : 59);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () =>
      setWidth(
        (element.clientWidth || window.innerWidth) /
          (parseFloat(getComputedStyle(document.documentElement).fontSize) ||
            16),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  const [ingestOpen, setIngestOpen] = useState(false);
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [ingestInitial, setIngestInitial] = useState<
    AddLibraryItemInitial | undefined
  >(undefined);
  const domain = search.domain ?? "all";
  const view = search.view ?? "all";
  const layout = search.layout ?? "list";
  const { courses } = useActiveCourses();

  const itemsParams = useMemo<LibraryItemsParams>(
    () => ({
      view,
      sourceType: search.sourceType,
      availability: search.availability,
      courseId: search.courseId,
      q: search.q?.trim() || undefined,
      limit: 500,
    }),
    [view, search.sourceType, search.availability, search.courseId, search.q],
  );
  // 「解析中」条目存在时轮询可用性派生，终态即停（无无限 spinner）。
  const itemsQuery = useLibraryItems(
    domain === "all" || domain === "sources" ? itemsParams : { limit: 1 },
    {
      allPages: domain === "all" || domain === "sources",
      refetchIntervalMs: (data) =>
        (data?.items ?? []).some((item) => item.availability === "PROCESSING")
          ? 2000
          : false,
    },
  );
  const recordsQuery = useLibraryRecords();
  const assetsQuery = useLibraryAssets();

  const allItems = useMemo(
    () => itemsQuery.data?.items ?? [],
    [itemsQuery.data],
  );

  const allRecords = useMemo(
    () => recordsQuery.data ?? [],
    [recordsQuery.data],
  );
  const allAssets = useMemo(() => assetsQuery.data ?? [], [assetsQuery.data]);

  // 联邦「全部」：三类对象按更新时间合并；单一域时只取该域。
  const filteredRecords = useMemo(() => {
    if (domain === "sources" || domain === "assets") return [];
    return allRecords.filter(
      (record) =>
        (search.courseId ? record.course_id === search.courseId : true) &&
        (search.q?.trim() ? record.title.includes(search.q.trim()) : true),
    );
  }, [domain, allRecords, search.courseId, search.q]);
  const filteredAssets = useMemo(() => {
    if (domain === "sources" || domain === "records") return [];
    return allAssets.filter(
      (asset) =>
        (search.courseId ? asset.course_id === search.courseId : true) &&
        (search.q?.trim() ? asset.name.includes(search.q.trim()) : true),
    );
  }, [domain, allAssets, search.courseId, search.q]);

  const entries: LibraryCardEntry[] = [
    ...(domain === "all" || domain === "sources"
      ? allItems.map((item): LibraryCardEntry => ({
          id: item.id,
          kind: "item",
          sourceType: item.source_type,
          title: item.title,
          updatedAt: item.updated_at,
          courseName: item.course_name,
          status: t(`library.availability.${item.availability}`),
          statusCode: item.availability,
          item,
        }))
      : []),
    ...filteredRecords.map((record): LibraryCardEntry => ({
      id: record.id,
      kind: "record",
      sourceType: captureSourceType(record.capture_type),
      title: record.title,
      updatedAt: record.updated_at,
      courseName: record.course_name,
      durationMs: record.duration_ms,
      detail:
        layout === "grid"
          ? record.library_item_ids
              .map((id) => allItems.find((item) => item.id === id)?.title)
              .filter((title) => title && title !== record.title)
              .join(" / ")
          : undefined,
      status: t(`spaces.records.status.${record.status}`),
      statusCode: record.status,
    })),
    ...filteredAssets.map((asset): LibraryCardEntry => ({
      id: asset.id,
      kind: "asset",
      sourceType: "ASSET",
      title: asset.name,
      updatedAt: asset.updated_at,
      courseName: asset.course_name,
      detail: asset.detail,
      recordTitle: asset.record_title,
      status: t("library.workspace.confirmed"),
      statusCode: "CONFIRMED",
    })),
  ];
  if (domain === "all" || search.ascending)
    entries.sort(
      (a, b) =>
        (Date.parse(a.updatedAt) - Date.parse(b.updatedAt)) *
        (search.ascending ? 1 : -1),
    );

  const pageSize = search.pageSize ?? pageSizes[0];
  const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
  const page = Math.min(search.page ?? 1, pageCount);
  const pageEntries = entries.slice((page - 1) * pageSize, page * pageSize);
  const browser = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (browser.current) browser.current.scrollTop = 0;
  }, [page, pageSize]);

  const select = (selType: LibrarySelType, id: string) => {
    setTrail([]);
    onSearchChange({ ...search, sel: id, selType, detailTab: undefined });
  };
  const changeScope = (next: LibrarySearch) => {
    setExpanded(false);
    setNavOpen(false);
    setTrail([]);
    onSearchChange({
      ...next,
      page: undefined,
      sel: undefined,
      selType: undefined,
    });
  };
  const closePreview = () => {
    setExpanded(false);
    setTrail([]);
    onSearchChange({ ...search, sel: undefined, selType: undefined });
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        document.querySelector('[role="dialog"][data-open], [role="menu"]')
      )
        return;
      if (event.ctrlKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
      if (event.key === "Escape" && inline && inspectorOpen) closePreview();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });

  const backfill = itemsQuery.data?.backfill;
  const backfillActive =
    backfill !== null &&
    backfill !== undefined &&
    (backfill.status === "PENDING" || backfill.status === "RUNNING");
  const backfillFailed =
    backfill !== null && backfill !== undefined && backfill.status === "FAILED";

  const isListPending =
    ((domain === "sources" || domain === "all") && itemsQuery.isPending) ||
    ((domain === "records" || domain === "all") && recordsQuery.isPending) ||
    ((domain === "assets" || domain === "all") && assetsQuery.isPending);
  const failedQueries = [
    ...(domain === "sources" || domain === "all" ? [itemsQuery] : []),
    ...(domain === "records" || domain === "all" ? [recordsQuery] : []),
    ...(domain === "assets" || domain === "all" ? [assetsQuery] : []),
  ].filter((query) => query.isError);
  const isEmptyList = entries.length === 0;
  const openIngestDialog = (initial?: AddLibraryItemInitial) => {
    setIngestInitial(initial);
    setIngestOpen(true);
  };
  const openExistingItem = (itemId: string) => {
    select("item", itemId);
  };
  const inspectorBody = (
    <Inspector
      onEdit={setEditing}
      onTabChange={(detailTab) => {
        if (detailPane.current) detailPane.current.scrollTop = 0;
        onSearchChange({ ...search, detailTab });
      }}
      onPreview={(selType, sel) => {
        setTrail([...trail, { sel: search.sel, selType: search.selType }]);
        onSearchChange({ ...search, selType, sel });
      }}
      search={search}
      items={allItems}
      records={allRecords}
      assets={allAssets}
      onManualPaste={(item) =>
        openIngestDialog({
          tab: "text",
          originUri: item.origin_uri ?? undefined,
          title: item.title,
        })
      }
      onReingest={(item) =>
        openIngestDialog({
          tab: "web",
          url: item.origin_uri ?? undefined,
        })
      }
    />
  );

  // 并排时扣除课程栏，至少为列表留下 28rem。
  const available = inline && showNav ? width - 14 : width;
  const maxWidth = Math.max(1, available - (inline ? 28 : 1));
  const minWidth = Math.min(20, maxWidth);
  const defaultWidth = inline
    ? Math.min(30, Math.max(23, available * 0.35))
    : Math.min(30, available * 0.9);
  const panelWidth = Math.min(detailWidth ?? defaultWidth, maxWidth);
  const panelStyle =
    detailWidth === undefined ? undefined : { width: `${panelWidth}rem` };
  const resizeHandle = (
    <WorkbenchResizeHandle
      label={t("library.inspector.resize")}
      edge="left"
      min={minWidth}
      max={maxWidth}
      value={panelWidth}
      defaultValue={defaultWidth}
      onPreview={(next) => {
        // 拖动时只调整容器，避免每次移动都重新渲染长文。
        detailPanel.current?.style.setProperty("width", `${next}rem`);
      }}
      onCommit={setDetailWidth}
    />
  );
  const back = trail[trail.length - 1];
  const backButton = back && (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t("library.workspace.back")}
      onClick={() => {
        setTrail(trail.slice(0, -1));
        onSearchChange({ ...search, ...back });
      }}
    >
      <ArrowLeft aria-hidden />
    </Button>
  );
  const sidebar = (
    <SidebarNav
      search={search}
      onSearchChange={changeScope}
      onCollapse={() => (compact ? setNavOpen(false) : setCollapsed(true))}
    />
  );
  const previewTitle = t(
    search.selType === "asset"
      ? "library.domains.assets"
      : search.selType === "record"
        ? "library.domains.records"
        : "library.domains.sources",
  );
  const filtered = Boolean(
    search.q?.trim() ||
    search.courseId ||
    search.sourceType ||
    search.availability ||
    search.view,
  );
  return (
    <section
      className="library-workspace"
      ref={root}
      aria-label={t("library.title")}
    >
      {showNav && <aside className="library-course-sidebar">{sidebar}</aside>}
      {compact && (
        <Sheet open={navOpen} onOpenChange={setNavOpen}>
          <SheetContent showCloseButton={false} className="library-nav-sheet">
            <SheetTitle className="sr-only">{t("library.title")}</SheetTitle>
            <SheetDescription className="sr-only">
              {t("library.groups.courses")}
            </SheetDescription>
            {sidebar}
          </SheetContent>
        </Sheet>
      )}
      <div className="library-main">
        <header className="library-header">
          {!showNav && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("library.workspace.expandNav")}
              onClick={() => (compact ? setNavOpen(true) : setCollapsed(false))}
            >
              <PanelLeftOpen aria-hidden />
            </Button>
          )}
          <div className="library-search">
            <Search className="size-4 shrink-0" aria-hidden />
            <Input
              ref={input}
              type="search"
              value={search.q ?? ""}
              onChange={(event) =>
                changeScope({ ...search, q: event.target.value || undefined })
              }
              placeholder={t("library.filters.searchLabel")}
              aria-label={t("library.filters.searchLabel")}
            />
            <kbd>Ctrl F</kbd>
          </div>
          <Button
            className="ml-auto"
            variant="outline"
            size="lg"
            onClick={() => setOrganizeOpen(true)}
          >
            <Sparkles aria-hidden />
            {t("library.organize.open")}
          </Button>
          <Button
            className="library-add"
            size="lg"
            onClick={() => openIngestDialog()}
          >
            <Plus aria-hidden />
            {t("library.ingest.open")}
          </Button>
        </header>
        <div className="library-body">
          <div
            ref={browser}
            className="library-browser"
            inert={inline && expanded && inspectorOpen}
          >
            <LibraryToolbar
              search={search}
              count={entries.length}
              onChange={changeScope}
              onLayout={(layout) => onSearchChange({ ...search, layout })}
              courseName={courses.find((c) => c.id === search.courseId)?.name}
            />
            {backfillFailed ? (
              <div
                className="border-danger text-muted-foreground bg-surface-raised flex items-center gap-2 rounded-lg border border-solid px-3 py-1.5 text-sm"
                role="alert"
              >
                {t("library.backfill.failed")}
              </div>
            ) : null}
            {backfillActive && backfill ? (
              <div
                className="bg-surface-raised flex items-center gap-2 rounded-lg border border-solid px-3 py-1.5 text-sm"
                role="status"
              >
                <Loader2
                  className="text-muted-foreground size-4 animate-spin"
                  aria-hidden
                />
                {t("library.backfill.running", {
                  percent: Math.round(backfill.progress * 100),
                })}
              </div>
            ) : null}

            {failedQueries.length ? (
              <Alert variant="destructive" className="mb-3">
                <AlertDescription>
                  {t("library.workspace.loadError")}
                </AlertDescription>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    failedQueries.forEach((query) => void query.refetch())
                  }
                >
                  {t("library.workspace.retry")}
                </Button>
              </Alert>
            ) : null}
            <div className="library-results">
              <div className="min-w-0">
                {view === "trash" ? (
                  <Alert className="mb-3">
                    <AlertDescription>
                      {t("library.trash.banner")}
                    </AlertDescription>
                  </Alert>
                ) : null}
                {isListPending ? (
                  <div className="text-muted-foreground flex items-center gap-2 py-8 text-sm">
                    <Spinner className="size-4" /> {t("library.loading")}
                  </div>
                ) : isEmptyList && failedQueries.length === 0 ? (
                  <Empty className="border-t border-solid bg-transparent px-0 py-8">
                    <EmptyHeader className="max-w-reading text-left">
                      <EmptyMedia className="text-muted-foreground">
                        <Star className="size-5" aria-hidden />
                      </EmptyMedia>
                      <EmptyTitle className="text-section font-section text-ink">
                        {filtered
                          ? t("library.list.noResults")
                          : t("library.list.emptyTitle")}
                      </EmptyTitle>
                      <EmptyDescription className="max-w-reading text-body">
                        {filtered
                          ? t("library.list.noResultsDescription")
                          : t("library.list.emptyDescription")}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <>
                    {layout === "list" && (
                      <div className="library-columns">
                        <span>{t("library.workspace.name")}</span>
                        <span>{t("library.workspace.status")}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            onSearchChange({
                              ...search,
                              page: undefined,
                              ascending: search.ascending ? undefined : true,
                            })
                          }
                        >
                          {t("library.inspector.updated")}
                          {search.ascending ? (
                            <ArrowUp aria-hidden />
                          ) : (
                            <ArrowDown aria-hidden />
                          )}
                        </Button>
                      </div>
                    )}
                    <ul
                      className={
                        layout === "grid" ? "library-grid" : "library-list"
                      }
                      aria-label={t(`library.layout.${layout}`)}
                      onKeyDown={(event) => {
                        if (
                          !(event.target instanceof HTMLButtonElement) ||
                          !event.target.classList.contains("library-card-body")
                        )
                          return;
                        if (
                          event.key !== "ArrowDown" &&
                          event.key !== "ArrowUp"
                        )
                          return;
                        const current = event.target.closest("li");
                        const next =
                          event.key === "ArrowDown"
                            ? current?.nextElementSibling
                            : current?.previousElementSibling;
                        const target =
                          next?.querySelector<HTMLButtonElement>(
                            ".library-card-body",
                          );
                        if (target) {
                          event.preventDefault();
                          target.focus();
                          if (inline) target.click();
                        }
                      }}
                    >
                      {pageEntries.map((entry) => (
                        <li key={entry.kind + ":" + entry.id}>
                          <LibraryCard
                            entry={entry}
                            layout={layout}
                            selected={
                              search.selType === entry.kind &&
                              search.sel === entry.id
                            }
                            onSelect={() => select(entry.kind, entry.id)}
                          />
                        </li>
                      ))}
                    </ul>
                    {entries.length > 0 && (
                      <Pagination
                        page={page}
                        pageCount={pageCount}
                        pageSize={pageSize}
                        label={t("library.paginationLabel")}
                        onChange={(next, size) => {
                          setExpanded(false);
                          setTrail([]);
                          onSearchChange({
                            ...search,
                            page: next === 1 ? undefined : next,
                            pageSize: size,
                            sel: undefined,
                            selType: undefined,
                          });
                        }}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
          {inline && inspectorOpen && (
            <aside
              ref={detailPanel}
              className="library-inspector"
              aria-label={t("library.inspector.title")}
              data-expanded={expanded}
              style={expanded ? undefined : panelStyle}
            >
              <div className="library-inspector-bar">
                {backButton}
                <span className="mr-auto">{previewTitle}</span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t(
                    expanded
                      ? "library.workspace.restore"
                      : "library.workspace.expand",
                  )}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? (
                    <Minimize2 aria-hidden />
                  ) : (
                    <Maximize2 aria-hidden />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("library.workspace.close")}
                  onClick={closePreview}
                >
                  <X aria-hidden />
                </Button>
              </div>
              <div
                ref={detailPane}
                className="library-detail"
                key={search.selType + ":" + search.sel}
              >
                {inspectorBody}
              </div>
              {!expanded && resizeHandle}
            </aside>
          )}
        </div>
      </div>
      {!inline && !editing && (
        <Sheet
          open={inspectorOpen}
          onOpenChange={(open) => {
            if (!open) closePreview();
          }}
        >
          <SheetContent
            ref={(panel) => {
              detailPanel.current = panel;
            }}
            className="library-preview-sheet"
            style={panelStyle}
            showCloseButton={false}
          >
            <SheetHeader className="flex-row items-center gap-2 border-b">
              {backButton}
              <SheetTitle className="mr-auto">
                {t("library.inspector.title")}
              </SheetTitle>
              <SheetDescription className="sr-only">
                {t("library.description")}
              </SheetDescription>
              <SheetClose
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("library.workspace.close")}
                  />
                }
              >
                <X aria-hidden />
              </SheetClose>
            </SheetHeader>
            <SheetBody
              ref={detailPane}
              key={search.selType + ":" + search.sel}
              className="library-detail"
            >
              {inspectorBody}
            </SheetBody>
            {resizeHandle}
          </SheetContent>
        </Sheet>
      )}
      {editing && (
        <EditItemDialog
          open
          item={editing}
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
        />
      )}
      <AddLibraryItemDialog
        open={ingestOpen}
        onOpenChange={setIngestOpen}
        initial={ingestInitial}
        onOpenItem={openExistingItem}
      />

      <OrganizeDialog open={organizeOpen} onOpenChange={setOrganizeOpen} />
    </section>
  );
}
