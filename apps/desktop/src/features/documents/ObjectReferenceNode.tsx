import { useReferencePosition } from "@/features/documents/useReferencePosition";
import { useContext, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  GripVertical,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { draggable } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import {
  PlateElement,
  useEditorRef,
  useReadOnly,
  type PlateElementProps,
} from "platejs/react";
import { Button } from "@/components/ui/button";
import { AppTooltip } from "@/components/common/AppTooltip";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import {
  objectReferenceApi,
  objectReferenceKey,
  referenceBlockSources,
  objectReferenceSources,
  ObjectReferenceAnnouncement,
  type ObjectReference,
} from "@/features/documents/objectReferences";

export function ObjectReferenceNode(props: PlateElementProps) {
  // 固定属性在保存边界校验；预览永远重验领域对象，不从正文恢复题目答案。
  const reference = props.element.reference as ObjectReference;
  const { t } = useTranslation();
  const announce = useContext(ObjectReferenceAnnouncement);
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const workspace = useWorkbench();
  const navigate = useNavigate();
  const handle = useRef<HTMLButtonElement>(null);
  const preview = useQuery({
    queryKey: objectReferenceKey(reference, workspace?.sessionId),
    queryFn: () => objectReferenceApi.preview(reference, workspace?.sessionId),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
  });
  const { path, up, down } = useReferencePosition(props.element);
  useEffect(() => {
    const element = handle.current;
    if (!element || readOnly || path?.length !== 1) return;
    referenceBlockSources.set(element, { editor, element: props.element });
    objectReferenceSources.set(element, reference);
    const cleanup = draggable({
      element,
      getInitialData: () => ({ type: "document-object-reference" }),
    });
    return () => {
      cleanup();
      referenceBlockSources.delete(element);
      objectReferenceSources.delete(element);
    };
  }, [editor, props.element, reference, readOnly, path?.length]);
  const data =
    !preview.isError && !preview.isFetching ? preview.data : undefined;
  const open = async () => {
    const result = await preview.refetch();
    if (!result.data || result.isError) return;
    await navigate({
      to: "/records/$recordId",
      params: { recordId: result.data.reference.record_id },
      search: {
        tab: reference.kind === "quiz" ? "quiz" : "knowledge-points",
        assetId: reference.object_id,
      },
    });
  };
  return (
    <PlateElement {...props} className="document-reference">
      <div
        contentEditable={false}
        role="group"
        aria-label={t(`documents.references.${reference.kind}Block`)}
        className="@container min-w-0"
      >
        <h2 className="font-course-display text-ink-strong text-xl font-semibold wrap-anywhere">
          {data?.reference.title ?? reference.title}
        </h2>
        <div className="text-label text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{t(`documents.references.${reference.kind}`)}</span>
          {data && (
            <>
              <span
                className="border-border max-w-full truncate border-l pl-3"
                title={data.record_title}
              >
                {data.record_title}
              </span>
              <span>
                {t(
                  data.generation_status === "DRAFT"
                    ? "documents.references.draft"
                    : "documents.references.active",
                )}
              </span>
              {reference.kind === "quiz" ? (
                <span>
                  {t(
                    data.answered
                      ? "documents.references.answered"
                      : "documents.references.unanswered",
                  )}
                </span>
              ) : null}
              {data.reference.updated_at !== reference.updated_at ? (
                <span role="status" className="text-warning-foreground">
                  {t("documents.references.changed")}
                </span>
              ) : null}
            </>
          )}
          <Button
            variant="ghost"
            size="xs"
            className="text-workbench-accent hover:text-workbench-accent -mx-1 cursor-pointer px-1"
            disabled={!data}
            onClick={() => void open()}
          >
            {t(
              data?.generation_status === "DRAFT"
                ? "documents.references.review"
                : reference.kind === "quiz"
                  ? "documents.references.practice"
                  : "documents.references.open",
            )}
            <ArrowUpRight aria-hidden="true" />
          </Button>
          <div className="document-reference-tools">
            <AppTooltip label={t("documents.references.refresh")}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("documents.references.refresh")}
                disabled={preview.isFetching}
                onClick={() => void preview.refetch()}
              >
                <RefreshCw
                  aria-hidden="true"
                  className={
                    preview.isFetching ? "motion-safe:animate-spin" : undefined
                  }
                />
              </Button>
            </AppTooltip>
            {!readOnly && path?.length === 1 ? (
              <>
                <AppTooltip label={t("documents.references.dragBlock")}>
                  <Button
                    ref={handle}
                    variant="ghost"
                    size="icon-sm"
                    className="cursor-grab active:cursor-grabbing"
                    aria-label={t("documents.references.dragBlock")}
                  >
                    <GripVertical aria-hidden="true" />
                  </Button>
                </AppTooltip>
                {(
                  [
                    ["up", up, ArrowUp],
                    ["down", down, ArrowDown],
                  ] as const
                ).map(([name, to, Icon]) => (
                  <AppTooltip
                    key={name}
                    label={t(`documents.references.${name}`)}
                  >
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t(`documents.references.${name}`)}
                      disabled={to < 0 || to >= editor.children.length}
                      onClick={() => {
                        editor.tf.moveNodes({ at: path, to: [to] });
                        editor.tf.focus();
                        announce(t("documents.references.moved"));
                      }}
                    >
                      <Icon aria-hidden="true" />
                    </Button>
                  </AppTooltip>
                ))}
                <AppTooltip label={t("documents.references.remove")}>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="hover:text-destructive"
                    aria-label={t("documents.references.remove")}
                    onClick={() => {
                      editor.tf.removeNodes({ at: path });
                      editor.tf.focus();
                      announce(t("documents.references.removed"));
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </AppTooltip>
              </>
            ) : null}
          </div>
        </div>
        {preview.isError ? (
          <p role="alert" className="text-label text-destructive mt-2">
            {t("documents.references.unavailable")}
          </p>
        ) : preview.isFetching ? (
          <p role="status" className="text-label text-muted-foreground">
            {t("documents.loading")}
          </p>
        ) : null}
        {data ? (
          <>
            {data.detail ? (
              <p className="mt-2 wrap-anywhere whitespace-pre-wrap">
                {data.detail}
              </p>
            ) : null}
            {data.options.length ? (
              <ol className="marker:text-muted-foreground mt-2 list-[upper-alpha] space-y-1 pl-6">
                {data.options.map((option, index) => (
                  <li key={index} className="pl-1 wrap-anywhere">
                    {option}
                  </li>
                ))}
              </ol>
            ) : null}
          </>
        ) : null}
      </div>
      {props.children}
    </PlateElement>
  );
}
