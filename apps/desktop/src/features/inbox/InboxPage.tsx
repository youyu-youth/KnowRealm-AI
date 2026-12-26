import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  ClipboardPaste,
  FileText,
  FolderOpen,
  Inbox,
  Layers3,
  Mic2,
  PencilLine,
  Rocket,
  Trash2,
  X,
} from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { appToast } from "@/components/common/appToastManager";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@/components/ui/empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { ActiveCourseSelect } from "@/features/courses/components/ActiveCourseSelect";
import { InboxCard } from "@/features/inbox/InboxCard";
import { InboxCourseTray } from "@/features/inbox/InboxCourseTray";
import { InboxToolbar } from "@/features/inbox/InboxToolbar";
import { InboxRowActions } from "@/features/inbox/InboxRowActions";
import {
  inboxPageSizes,
  type InboxSearch,
  type InboxStatusFilter,
  type InboxTypeFilter,
} from "@/features/inbox/inboxSearch";
import { recordKeys } from "@/features/records/api/keys";
import { recordApi } from "@/features/records/api/records";
import type {
  CaptureType,
  InboxRecordOut,
  RecordOut,
} from "@/features/records/api/types";
import {
  captureTypeLabelKeys,
  recordDateFormatter,
  statusLabelKeys,
} from "@/features/records/recordPresentation";

import {
  ORGANIZABLE_STATUSES,
  PROCESSING_STATUSES,
  inboxStatusClassNames,
  inboxMetaText,
  formatInboxListDate,
} from "@/features/inbox/inboxPresentation";

function matchesType(record: RecordOut, filter: InboxTypeFilter) {
  if (filter === "all") return true;
  if (filter === "quick-note") return record.capture_type === "QUICK_NOTE";
  if (filter === "paste") return record.capture_type === "PASTE";
  if (filter === "audio")
    return ["RECORDING", "AUDIO_IMPORT"].includes(record.capture_type);
  if (filter === "document") return record.capture_type === "DOCUMENT_IMPORT";
  return ["MULTI_SOURCE", "CLIP"].includes(record.capture_type);
}

function matchesStatus(record: RecordOut, filter: InboxStatusFilter) {
  if (filter === "unfiled") return true;
  if (filter === "upgradable") return ORGANIZABLE_STATUSES.has(record.status);
  if (filter === "processing") return PROCESSING_STATUSES.has(record.status);
  return record.status === "FAILED";
}

function CaptureIcon({ type }: { type: CaptureType }) {
  const Icon =
    type === "QUICK_NOTE"
      ? PencilLine
      : type === "PASTE"
        ? ClipboardPaste
        : type === "RECORDING"
          ? Mic2
          : type === "AUDIO_IMPORT"
            ? AudioLines
            : type === "DOCUMENT_IMPORT"
              ? FileText
              : Layers3;
  return <Icon aria-hidden="true" className="size-4" />;
}

type InboxPageProps = {
  search: InboxSearch;
  onSearchChange: (search: InboxSearch) => void;
};

export function InboxPage({ search, onSearchChange }: InboxPageProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewOpen, setPreviewOpen] = useState(
    Boolean(search.record) &&
      (search.view !== "list" || window.innerWidth < 1280),
  );
  const [draggedIds, setDraggedIds] = useState<string[]>([]);
  const dragPreview = useRef<HTMLDivElement>(null);
  const bulkPendingRef = useRef(false);
  const view = search.view ?? "desk";
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bulkAction, setBulkAction] = useState<
    "classify" | "upgrade" | "delete" | null
  >(null);
  const [bulkCourseId, setBulkCourseId] = useState<string | null>(null);
  const [bulkPending, setBulkPending] = useState(false);
  const records = useQuery({
    queryKey: recordKeys.inbox(),
    queryFn: () => recordApi.listInbox(),
    refetchInterval: (query) =>
      query.state.data?.some((record) => record.status === "CONTENT_PROCESSING")
        ? 2_000
        : false,
  });

  const allRecords = records.data ?? [];
  const typeFilter = search.type ?? "all";
  const statusFilter = search.status ?? "unfiled";
  const normalizedQuery = search.q?.trim().toLocaleLowerCase() ?? "";
  const filteredRecords = allRecords.filter((record) => {
    if (
      !matchesType(record, typeFilter) ||
      !matchesStatus(record, statusFilter)
    )
      return false;
    if (!normalizedQuery) return true;
    return [
      record.title,
      t(captureTypeLabelKeys[record.capture_type]),
      t(statusLabelKeys[record.status]),
    ]
      .join(" ")
      .toLocaleLowerCase()
      .includes(normalizedQuery);
  });
  filteredRecords.sort((a, b) => {
    if (search.sort === "title") return a.title.localeCompare(b.title);
    const order =
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime() ||
      b.id.localeCompare(a.id);
    return search.sort === "oldest" ? -order : order;
  });
  const pageSize = search.pageSize ?? inboxPageSizes[0];
  const pageCount = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const page = Math.min(search.page ?? 1, pageCount);
  const pageRecords = filteredRecords.slice(
    (page - 1) * pageSize,
    page * pageSize,
  );
  const selectedRecord = search.record
    ? (allRecords.find((record) => record.id === search.record) ?? null)
    : null;
  const selectedOnPage = pageRecords.filter((record) =>
    selectedIds.has(record.id),
  );
  const selectedRecords = allRecords.filter((record) =>
    selectedIds.has(record.id),
  );
  const allPageSelected =
    pageRecords.length > 0 && selectedOnPage.length === pageRecords.length;
  const allSelectedOrganizable =
    selectedRecords.length > 0 &&
    selectedRecords.every((record) => ORGANIZABLE_STATUSES.has(record.status));
  function updateSearch(next: Partial<InboxSearch>) {
    onSearchChange({ ...search, ...next });
  }

  function changeFilter(next: Partial<InboxSearch>) {
    setSelectedIds(new Set());
    updateSearch({ ...next, page: undefined, record: undefined });
  }

  function toggleRecord(recordId: string, checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(recordId);
      else next.delete(recordId);
      return next;
    });
  }

  function openPreview(recordId: string) {
    updateSearch({ record: recordId });
    if (view === "desk" || window.innerWidth < 1280) setPreviewOpen(true);
  }

  function closeBulkDialog() {
    if (bulkPending) return;
    setBulkAction(null);
    setBulkCourseId(null);
  }

  async function executeBulkAction() {
    if (bulkPendingRef.current) return;
    if (!bulkAction || !selectedRecords.length) return;
    if (bulkAction !== "delete" && !bulkCourseId) return;
    bulkPendingRef.current = true;
    setBulkPending(true);
    const courseId = bulkCourseId;
    const results = await Promise.allSettled(
      selectedRecords.map((record) => {
        if (bulkAction === "delete") return recordApi.delete(record.id);
        if (bulkAction === "classify")
          return recordApi.classify(record.id, courseId ?? "");
        return recordApi.upgrade(record.id, courseId ?? "");
      }),
    );
    const failedIds = new Set(
      results.flatMap((result, index) =>
        result.status === "rejected" ? [selectedRecords[index].id] : [],
      ),
    );
    const succeeded = selectedRecords.filter(
      (record) => !failedIds.has(record.id),
    );

    for (const record of succeeded) {
      if (bulkAction === "delete") {
        queryClient.removeQueries({
          queryKey: recordKeys.detail(record.id),
          exact: true,
        });
        queryClient.removeQueries({
          queryKey: recordKeys.transcript(record.id),
          exact: true,
        });
      } else if (bulkAction === "upgrade") {
        void queryClient.invalidateQueries({
          queryKey: recordKeys.detail(record.id),
        });
        void queryClient.invalidateQueries({
          queryKey: recordKeys.summary(record.id),
        });
      }
    }
    if (courseId) {
      await queryClient.invalidateQueries({
        queryKey: recordKeys.courseList(courseId),
      });
    }
    await queryClient.invalidateQueries({ queryKey: recordKeys.inbox() });
    setSelectedIds(failedIds);
    if (bulkAction === "classify" && !failedIds.size) {
      setFeedback(null);
      appToast.add({
        description: t("inbox.classifiedCount", { count: succeeded.length }),
      });
    } else {
      setFeedback(
        t("inbox.bulk.result", {
          success: succeeded.length,
          failed: failedIds.size,
        }),
      );
    }
    bulkPendingRef.current = false;
    setBulkPending(false);
    setBulkAction(null);
    setBulkCourseId(null);
  }

  function showClassified(course: string) {
    setFeedback(null);
    appToast.add({ description: t("inbox.classifiedFeedback", { course }) });
  }

  function startDrag(event: DragEvent<HTMLElement>, record: InboxRecordOut) {
    const items = selectedIds.has(record.id) ? selectedRecords : [record];
    if (
      bulkPending ||
      items.some((item) => !ORGANIZABLE_STATUSES.has(item.status))
    ) {
      event.preventDefault();
      return;
    }
    const ids = items.map((item) => item.id);
    event.dataTransfer.setData(
      "application/x-knowrealm-inbox",
      JSON.stringify(ids),
    );
    event.dataTransfer.effectAllowed = "move";
    const preview = dragPreview.current;
    if (preview) {
      const parts = event.currentTarget.querySelectorAll("[data-drag-part]");
      preview.replaceChildren(
        ...Array.from(parts, (part) => part.cloneNode(true)),
      );
      if (ids.length > 1) {
        const count = document.createElement("span");
        count.className =
          "bg-foreground text-background text-label col-start-3 row-start-1 rounded-full px-2 py-0.5";
        count.textContent = t("inbox.selection.count", { count: ids.length });
        preview.append(count);
      }
      event.dataTransfer.setDragImage(preview, -12, preview.offsetHeight - 12);
    }
    setDraggedIds(ids);
  }

  function endDrag() {
    dragPreview.current?.replaceChildren();
    setDraggedIds([]);
  }

  function classifyInto(courseId: string, ids?: string[]) {
    if (bulkPending || bulkAction) return;
    if (ids) setSelectedIds(new Set(ids));
    setBulkCourseId(courseId);
    setBulkAction("classify");
  }

  function dropInto(event: DragEvent<HTMLElement>, courseId: string) {
    event.preventDefault();
    const payload = event.dataTransfer.getData("application/x-knowrealm-inbox");
    const valid =
      draggedIds.length > 0 &&
      payload === JSON.stringify(draggedIds) &&
      draggedIds.every((id) =>
        allRecords.some(
          (record) =>
            record.id === id && ORGANIZABLE_STATUSES.has(record.status),
        ),
      );
    if (valid) classifyInto(courseId, draggedIds);
    else setFeedback(t("inbox.workspace.invalidDrop"));
    endDrag();
  }

  if (records.isPending) {
    return <InboxLoading title={t("inbox.title")} label={t("inbox.loading")} />;
  }

  if (records.isError) {
    return (
      <section role="alert" className="inbox-page px-content mx-auto py-8">
        <h1 className="text-headline font-headline text-ink-strong">
          {t("inbox.title")}
        </h1>
        <h2 className="text-section font-section text-ink mt-6">
          {t("inbox.errorTitle")}
        </h2>
        <p className="max-w-reading text-body text-muted-foreground mt-2">
          {records.error.message}
        </p>
        <Button
          variant="outline"
          className="mt-5"
          onClick={() => void records.refetch()}
        >
          {t("inbox.retry")}
        </Button>
      </section>
    );
  }

  return (
    <section className="inbox-page inbox-workspace px-content mx-auto min-w-0">
      <div
        ref={dragPreview}
        inert
        aria-hidden="true"
        className="inbox-drag-preview bg-surface-raised border-border-strong pointer-events-none fixed top-0 -left-[10000px] grid w-64 grid-cols-[auto_1fr_auto] items-center gap-x-2 rounded-xl border p-3 shadow-md"
      />
      <div
        data-list={view === "list" || undefined}
        className="inbox-scroll-area min-h-0 flex-1 overflow-y-auto pt-6 pb-5"
      >
        <InboxToolbar
          records={allRecords}
          search={search}
          onChange={updateSearch}
          onFilterChange={changeFilter}
        />
        {feedback ? (
          <p role="status" className="text-body text-muted-foreground mt-4">
            {feedback}
          </p>
        ) : null}

        <div
          className={`mt-4 grid gap-4 ${view === "list" ? "inbox-list-layout" : ""}`}
        >
          <div
            className={view === "list" ? "inbox-list-pane min-w-0" : "min-w-0"}
          >
            {view === "list" && pageRecords.length > 0 && (
              <div className="inbox-list-columns text-label text-muted-foreground font-medium">
                <span />
                <div className="inbox-row-content">
                  <span>{t("inbox.columns.content")}</span>
                  <span className="inbox-row-source">
                    {t("inbox.columns.source")}
                  </span>
                  <span>{t("inbox.columns.status")}</span>
                  <span className="inbox-row-time">
                    {t("inbox.columns.createdAt")}
                  </span>
                </div>
                <span className="text-center">
                  {t("inbox.columns.actions")}
                </span>
              </div>
            )}
            {pageRecords.length ? (
              <ul
                aria-label={t("inbox.listLabel")}
                className={
                  view === "desk" ? "inbox-grid" : "inbox-list min-w-0"
                }
              >
                {pageRecords.map((record) =>
                  view === "desk" ? (
                    <InboxCard
                      key={record.id}
                      record={record}
                      selected={record.id === selectedRecord?.id}
                      checked={selectedIds.has(record.id)}
                      dragging={draggedIds.includes(record.id)}
                      disabled={bulkPending}
                      onCheckedChange={(checked) =>
                        toggleRecord(record.id, checked)
                      }
                      onPreview={() => openPreview(record.id)}
                      onClassified={showClassified}
                      onDragStart={(event) => startDrag(event, record)}
                      onDragEnd={endDrag}
                    />
                  ) : (
                    <InboxRow
                      key={record.id}
                      record={record}
                      selected={record.id === selectedRecord?.id}
                      checked={selectedIds.has(record.id)}
                      onCheckedChange={(checked) =>
                        toggleRecord(record.id, checked)
                      }
                      onPreview={() => openPreview(record.id)}
                      onClassified={showClassified}
                      disabled={bulkPending}
                    />
                  ),
                )}
              </ul>
            ) : (
              <Empty className="items-start rounded-none px-2 py-10 text-start">
                <EmptyHeader className="items-start text-start">
                  {records.data.length === 0 ? (
                    <EmptyMedia className="text-muted-foreground">
                      <Inbox aria-hidden="true" className="size-5" />
                    </EmptyMedia>
                  ) : null}
                  <h2 className="text-section font-section text-ink">
                    {t(
                      records.data.length === 0
                        ? "inbox.emptyTitle"
                        : "inbox.noResultsTitle",
                    )}
                  </h2>
                  <EmptyDescription>
                    {t(
                      records.data.length === 0
                        ? "inbox.emptyDescription"
                        : "inbox.noResultsDescription",
                    )}
                  </EmptyDescription>
                </EmptyHeader>
                {records.data.length > 0 ? (
                  <EmptyContent className="items-start">
                    <Button
                      variant="outline"
                      onClick={() =>
                        changeFilter({
                          q: undefined,
                          type: undefined,
                          status: undefined,
                        })
                      }
                    >
                      {t("inbox.filters.clear")}
                    </Button>
                  </EmptyContent>
                ) : null}
              </Empty>
            )}
            {filteredRecords.length > 0 ? (
              <nav
                className="mt-5 flex flex-wrap items-center justify-end gap-2"
                aria-label={t("inbox.pagination.label")}
              >
                <Select
                  value={pageSize}
                  onValueChange={(size) =>
                    updateSearch({
                      pageSize: size ?? undefined,
                      page: undefined,
                      record: undefined,
                    })
                  }
                >
                  <SelectTrigger aria-label={t("inbox.pagination.sizeLabel")}>
                    <SelectValue>
                      {t("inbox.pagination.size", { count: pageSize })}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent
                    className="inbox-menu"
                    alignItemWithTrigger={false}
                  >
                    {inboxPageSizes.map((size) => (
                      <SelectItem key={size} value={size}>
                        {t("inbox.pagination.size", { count: size })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-label text-muted-foreground mr-2 tabular-nums">
                  {t("inbox.pagination.page", { page, count: pageCount })}
                </span>
                <Button
                  variant="outline"
                  size="icon"
                  disabled={page <= 1}
                  aria-label={t("inbox.pagination.previous")}
                  onClick={() =>
                    updateSearch({
                      page: page - 1 || undefined,
                      record: undefined,
                    })
                  }
                >
                  <ArrowLeft aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  disabled={page >= pageCount}
                  aria-label={t("inbox.pagination.next")}
                  onClick={() =>
                    updateSearch({ page: page + 1, record: undefined })
                  }
                >
                  <ArrowRight aria-hidden="true" />
                </Button>
              </nav>
            ) : null}
          </div>

          {view === "list" && selectedRecord ? (
            <aside
              key={selectedRecord.id}
              data-scroll-restoration-id={`inbox-preview-${selectedRecord.id}`}
              className="inbox-preview-pane bg-surface-raised border-border min-w-0 rounded-xl border"
            >
              <InboxPreview
                record={selectedRecord}
                onClose={() => updateSearch({ record: undefined })}
                onClassified={showClassified}
              />
            </aside>
          ) : null}
        </div>
      </div>

      <InboxCourseTray
        dragging={draggedIds.length > 0}
        canClassify={allSelectedOrganizable}
        disabled={bulkPending || bulkAction !== null}
        onClassify={classifyInto}
        onDrop={dropInto}
      >
        <div className="flex min-h-9 flex-wrap items-center gap-3">
          <Checkbox
            checked={allPageSelected}
            indeterminate={!allPageSelected && selectedOnPage.length > 0}
            disabled={bulkPending}
            onCheckedChange={(checked) => {
              const next = new Set(selectedIds);
              pageRecords.forEach((record) => {
                if (checked) next.add(record.id);
                else next.delete(record.id);
              });
              setSelectedIds(next);
            }}
            aria-label={t("inbox.selection.page")}
          />
          {selectedIds.size ? (
            <>
              <span className="text-label text-muted-foreground">
                {t("inbox.selection.count", { count: selectedIds.size })}
              </span>
              <Button
                variant="ghost"
                size="xs"
                className="bg-surface-strong text-ink hover:bg-surface-subtle"
                disabled={bulkPending}
                onClick={() => setSelectedIds(new Set())}
              >
                {t("inbox.selection.clear")}
              </Button>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!allSelectedOrganizable || bulkPending}
                  onClick={() => setBulkAction("classify")}
                >
                  <FolderOpen aria-hidden="true" />
                  {t("inbox.bulk.classify")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!allSelectedOrganizable || bulkPending}
                  onClick={() => setBulkAction("upgrade")}
                >
                  <Rocket aria-hidden="true" />
                  {t("inbox.bulk.upgrade")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={bulkPending}
                  onClick={() => setBulkAction("delete")}
                >
                  <Trash2 aria-hidden="true" />
                  {t("inbox.bulk.delete")}
                </Button>
              </div>{" "}
            </>
          ) : (
            <span className="text-label text-muted-foreground">
              {t("inbox.listCount", { count: filteredRecords.length })}
            </span>
          )}
        </div>
      </InboxCourseTray>

      <Dialog
        open={previewOpen && Boolean(selectedRecord)}
        onOpenChange={(open) => {
          setPreviewOpen(open);
          if (!open) updateSearch({ record: undefined });
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="max-h-[85vh] overflow-y-auto p-0 sm:max-w-xl"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{t("inbox.preview.title")}</DialogTitle>
            <DialogDescription>
              {t("inbox.preview.description")}
            </DialogDescription>
          </DialogHeader>
          {selectedRecord && (
            <InboxPreview
              record={selectedRecord}
              onClose={() => {
                setPreviewOpen(false);
                updateSearch({ record: undefined });
              }}
              onClassified={showClassified}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={bulkAction !== null}
        onOpenChange={(open) => {
          if (!open) closeBulkDialog();
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>
              {bulkAction
                ? t(`inbox.bulk.dialog.${bulkAction}.title`, {
                    count: selectedRecords.length,
                  })
                : ""}
            </DialogTitle>
            <DialogDescription>
              {bulkAction
                ? t(`inbox.bulk.dialog.${bulkAction}.description`, {
                    count: selectedRecords.length,
                  })
                : ""}
            </DialogDescription>
          </DialogHeader>
          {bulkAction === "classify" || bulkAction === "upgrade" ? (
            <ActiveCourseSelect
              id="inbox-bulk-course"
              value={bulkCourseId}
              onValueChange={setBulkCourseId}
              disabled={bulkPending}
            />
          ) : null}
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" disabled={bulkPending} />}
            >
              {t("inbox.bulk.cancel")}
            </DialogClose>
            <Button
              variant={bulkAction === "delete" ? "destructive" : "default"}
              disabled={
                bulkPending || (bulkAction !== "delete" && !bulkCourseId)
              }
              onClick={() => void executeBulkAction()}
            >
              {bulkPending ? (
                <Spinner
                  data-icon="inline-start"
                  aria-label={t("inbox.bulk.submitting")}
                />
              ) : null}
              {bulkAction ? t(`inbox.bulk.dialog.${bulkAction}.confirm`) : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function InboxLoading({ title, label }: { title: string; label: string }) {
  return (
    <section className="inbox-page px-content mx-auto py-8">
      <h1 className="text-headline font-headline text-ink-strong">{title}</h1>
      <p
        role="status"
        className="text-body text-muted-foreground mt-6 flex items-center gap-2"
      >
        <Spinner aria-hidden="true" />
        {label}
      </p>
    </section>
  );
}

function InboxRow({
  record,
  selected,
  checked,
  onCheckedChange,
  onPreview,
  onClassified,
  disabled,
}: {
  disabled: boolean;
  record: InboxRecordOut;
  selected: boolean;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  onPreview: () => void;
  onClassified: (courseName: string) => void;
}) {
  const { t } = useTranslation();
  const title = record.title.trim() || t("spaces.records.untitled");
  const meta = inboxMetaText(record, t);
  return (
    <li
      data-current={selected || undefined}
      data-checked={checked || undefined}
      className="inbox-row border-border-subtle border-b last:border-b-0"
    >
      <Checkbox
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        className="border-muted-foreground/60"
        aria-label={t("inbox.selection.record", { title })}
      />
      <button
        type="button"
        onClick={onPreview}
        className="inbox-row-content focus-visible:ring-ring/40 py-2.5 text-left focus-visible:rounded-lg focus-visible:ring-3 focus-visible:outline-hidden"
        aria-pressed={selected}
        aria-label={t("inbox.preview.action", { title })}
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="text-muted-foreground flex size-8 shrink-0 items-center justify-center">
            <CaptureIcon type={record.capture_type} />
          </span>
          <span className="min-w-0">
            <span
              className="text-body text-foreground block truncate font-semibold"
              title={title}
            >
              {title}
            </span>
            <span className="text-label text-muted-foreground mt-0.5 block truncate">
              {meta || t("inbox.row.unfiledShort")}
            </span>
          </span>
        </span>
        <span className="inbox-row-source text-label text-muted-foreground truncate">
          {t(captureTypeLabelKeys[record.capture_type])}
        </span>
        <span
          className={`${inboxStatusClassNames[record.status]} text-label font-label justify-self-start rounded-md px-2 py-1 wrap-anywhere`}
        >
          {t(statusLabelKeys[record.status])}
        </span>
        <time
          className="inbox-row-time text-label text-muted-foreground tabular-nums"
          dateTime={record.created_at}
        >
          {formatInboxListDate(record.created_at)}
        </time>
      </button>
      <div className="inbox-row-actions text-muted-foreground flex items-center justify-end gap-1">
        <div>
          <InboxRowActions
            record={record}
            onClassified={onClassified}
            compact
            disabled={disabled}
          />
        </div>
        <Link
          to="/records/$recordId"
          params={{ recordId: record.id }}
          search={{ tab: "transcript" }}
          className="hover:bg-surface-subtle focus-visible:ring-ring/40 text-muted-foreground flex size-8 items-center justify-center rounded-sm focus-visible:ring-3"
          aria-label={t("inbox.openRecord", { title })}
        >
          <FolderOpen aria-hidden="true" className="size-4" />
        </Link>
      </div>
    </li>
  );
}

function InboxPreview({
  record,
  onClose,
  onClassified,
}: {
  record: InboxRecordOut;
  onClose: () => void;
  onClassified: (courseName: string) => void;
}) {
  const { t } = useTranslation();
  const transcript = useQuery({
    queryKey: recordKeys.transcript(record.id),
    queryFn: () => recordApi.getTranscript(record.id),
  });

  const title = record.title.trim() || t("spaces.records.untitled");
  const content = transcript.data?.transcript?.content;
  return (
    <div className="bg-surface-raised flex min-h-full min-w-0 flex-col">
      <div className="border-border-subtle bg-surface-raised sticky top-0 z-1 flex items-center justify-between gap-2 border-b px-4 py-2">
        <span className="text-body-dense text-ink font-semibold">
          {t("inbox.preview.title")}
        </span>
        <Button
          nativeButton={false}
          variant="ghost"
          className="text-muted-foreground ml-auto"
          size="sm"
          render={
            <Link
              to="/records/$recordId"
              params={{ recordId: record.id }}
              search={{ tab: "transcript" }}
            />
          }
        >
          {t("inbox.openRecordShort")}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("inbox.preview.close")}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="px-5 pt-4">
        <h2 className="text-ink text-lg leading-7 font-semibold wrap-anywhere">
          {title}
        </h2>
        <div className="text-label text-muted-foreground mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-1.5">
            <CaptureIcon type={record.capture_type} />
            {t(captureTypeLabelKeys[record.capture_type])}
          </span>
          <time className="tabular-nums" dateTime={record.created_at}>
            {recordDateFormatter.format(new Date(record.created_at))}
          </time>
          <span
            className={`${inboxStatusClassNames[record.status]} rounded-md px-2 py-1`}
          >
            {t(statusLabelKeys[record.status])}
          </span>
        </div>
      </div>
      <div className="min-w-0 flex-1 px-5 py-4">
        {transcript.isPending ? (
          <p
            role="status"
            className="text-body text-muted-foreground flex items-center gap-2"
          >
            <Spinner aria-hidden="true" />
            {t("inbox.preview.loading")}
          </p>
        ) : transcript.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{t("inbox.preview.error")}</AlertDescription>
          </Alert>
        ) : content ? (
          <p className="text-body text-ink leading-relaxed wrap-anywhere whitespace-pre-wrap">
            {content}
          </p>
        ) : (
          <p className="text-body text-muted-foreground">
            {t(`inbox.preview.availability.${record.status}`)}
          </p>
        )}
      </div>
      <dl className="text-label text-muted-foreground border-border-subtle mx-5 flex flex-wrap gap-x-5 gap-y-1 border-t py-3">
        <div className="flex gap-2">
          <dt>{t("inbox.preview.characters")}</dt>
          <dd className="text-ink tabular-nums">{record.content_chars ?? 0}</dd>
        </div>
        <div className="flex gap-2">
          <dt>{t("inbox.preview.course")}</dt>
          <dd className="text-ink">{t("inbox.row.unfiledShort")}</dd>
        </div>
      </dl>
      <div className="bg-surface-raised border-border sticky bottom-0 border-t px-4 py-3">
        <InboxRowActions record={record} onClassified={onClassified} />
      </div>
    </div>
  );
}
