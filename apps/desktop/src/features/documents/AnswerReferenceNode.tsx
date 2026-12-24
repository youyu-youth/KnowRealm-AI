import { useReferencePosition } from "@/features/documents/useReferencePosition";
import { useContext, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ArrowUp, ArrowDown, Trash2 } from "lucide-react";
import {
  PlateElement,
  useEditorRef,
  useReadOnly,
  type PlateElementProps,
} from "platejs/react";
import { Button } from "@/components/ui/button";
import { AppTooltip } from "@/components/common/AppTooltip";
import { useOpenCitation } from "@/features/chat/useOpenCitation";
import {
  answerExcerptApi,
  type AnswerExcerpt,
} from "@/features/documents/answerExcerpts";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import { DocumentIdContext } from "@/features/documents/DocumentIdContext";

export function AnswerReferenceNode(props: PlateElementProps) {
  // answer_reference 的固定属性由保存边界校验；未知节点仍沿 PlateDocument 的只读路径保留。
  const excerpt = props.element.excerpt as AnswerExcerpt;
  const { t } = useTranslation();
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const workspace = useWorkbench();
  const documentId = useContext(DocumentIdContext);
  const openCitation = useOpenCitation();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { path, up, down } = useReferencePosition(props.element);
  const source = async (index?: number) => {
    setBusy(true);
    setError("");
    try {
      const original = await answerExcerptApi.source(excerpt.id);
      if (index !== undefined) {
        const item = original.citations.find(
          (item) => item.citation.index === index,
        );
        if (!item?.available) {
          setError(t("documents.excerpts.unavailable"));
          return;
        }
        openCitation(item.citation);
      } else if (original.available) {
        if (documentId) workspace?.rememberPosition?.(`document:${documentId}`);
        await navigate({
          to: "/chat/$sessionId",
          params: { sessionId: original.session_id },
          search: {
            message: original.message_id,
            returnDocument: documentId,
            returnSession: workspace?.sessionId,
          },
        });
      } else setError(t("documents.excerpts.unavailable"));
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PlateElement
      {...props}
      attributes={{
        ...props.attributes,
        role: "group",
        "aria-label": t("documents.excerpts.reference"),
      }}
      className="document-reference @container min-w-0"
    >
      <div
        contentEditable={false}
        className="text-label text-muted-foreground mb-2 flex flex-wrap items-center gap-x-3 gap-y-1"
        onMouseDown={(event) => {
          if ((event.target as Element).closest("button"))
            event.preventDefault();
        }}
      >
        <Button
          variant="ghost"
          className="text-workbench-accent hover:text-workbench-accent -mx-1 cursor-pointer px-1"
          size="xs"
          disabled={busy}
          onClick={() => void source()}
        >
          {t("documents.excerpts.original")}
        </Button>
        {!readOnly && path ? (
          <div className="document-reference-tools">
            <AppTooltip label={t("documents.excerpts.up")}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("documents.excerpts.up")}
                disabled={up < 0}
                onClick={() => editor.tf.moveNodes({ at: path, to: [up] })}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
            </AppTooltip>
            <AppTooltip label={t("documents.excerpts.down")}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("documents.excerpts.down")}
                disabled={down >= editor.children.length}
                onClick={() => editor.tf.moveNodes({ at: path, to: [down] })}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
            </AppTooltip>
            <AppTooltip label={t("documents.excerpts.remove")}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="hover:text-destructive"
                aria-label={t("documents.excerpts.remove")}
                onClick={() => editor.tf.removeNodes({ at: path })}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </AppTooltip>
          </div>
        ) : null}
      </div>
      {props.children}
      <div contentEditable={false}>
        {excerpt.citations.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {excerpt.citations.map((citation) => (
              <Button
                key={citation.index}
                className="text-workbench-accent h-auto max-w-full cursor-pointer text-left wrap-anywhere whitespace-normal"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void source(citation.index)}
              >
                [{citation.index}]{" "}
                {citation.title ??
                  citation.record_title ??
                  t("documents.excerpts.material")}
              </Button>
            ))}
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive text-label mt-2">
            {error}
          </p>
        ) : null}
      </div>
    </PlateElement>
  );
}
