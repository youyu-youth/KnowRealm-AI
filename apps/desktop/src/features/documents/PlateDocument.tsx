import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  ElementApi,
  NodeApi,
  TextApi,
  TrailingBlockPlugin,
  type SlateEditor,
  type Value,
} from "platejs";
import {
  createPlatePlugin,
  Plate,
  PlateContent,
  usePlateEditor,
} from "platejs/react";
import {
  BasicBlocksPlugin,
  BasicMarksPlugin,
} from "@platejs/basic-nodes/react";
import { CodeBlockPlugin } from "@platejs/code-block/react";
import { LinkPlugin } from "@platejs/link/react";
import { ListPlugin } from "@platejs/list-classic/react";
import { EquationPlugin, InlineEquationPlugin } from "@platejs/math/react";
import { TablePlugin } from "@platejs/table/react";
import { DocumentNode } from "@/features/documents/DocumentNode";
import { DocumentToolbar } from "@/features/documents/DocumentToolbar";
import type {
  DocumentContent,
  DocumentTextRange,
} from "@/features/documents/api";
import { AnswerReferenceNode } from "@/features/documents/AnswerReferenceNode";
import type { AnswerExcerpt } from "@/features/documents/answerExcerpts";
import { answerReferenceChildren } from "@/features/documents/documentMarkdown";
import {
  DocumentIdContext,
  documentSelections,
} from "@/features/documents/DocumentIdContext";
import { useAnswerExcerptInsertion } from "@/features/documents/useAnswerExcerptInsertion";
import { ObjectReferenceNode } from "@/features/documents/ObjectReferenceNode";
import { useObjectReferenceInsertion } from "@/features/documents/useObjectReferenceInsertion";
import { ObjectReferenceAnnouncement } from "@/features/documents/objectReferences";
import { DocumentFileMenu } from "@/features/documents/DocumentFileMenu";
import { useDocumentFiles } from "@/features/documents/useDocumentFiles";
import {
  documentElementTypes,
  knownDocumentNode,
  opaqueMarkdownType,
} from "@/features/documents/documentNodes";

const ObjectReferencePlugin = createPlatePlugin({
  key: "object_reference",
  node: { isElement: true, isVoid: true, component: ObjectReferenceNode },
});

const AnswerReferencePlugin = createPlatePlugin({
  key: "answer_reference",
  node: { isElement: true, isContainer: true, component: AnswerReferenceNode },
});

function editableBody(editor: SlateEditor, body: Value): Value {
  return body.map((node) =>
    node.type === "answer_reference" && !ElementApi.isElement(node.children[0])
      ? {
          ...node,
          // Stored answer references carry an authenticated excerpt snapshot.
          children: answerReferenceChildren(
            editor,
            node.excerpt as AnswerExcerpt,
            String(node.id),
          ),
        }
      : node,
  );
}

const OpaqueMarkdownPlugin = createPlatePlugin({
  key: opaqueMarkdownType,
  node: { isElement: true, isVoid: true },
});

export function PlateDocument({
  content,
  titleField,
  preview,
  onChange,
  onUseNodes,
  onEditRanges,
  undoableUpdate,
  documentId,
  courseId,
  onEdit,
}: {
  content: DocumentContent;
  titleField?: React.ReactNode;
  preview: boolean;
  onChange: (content: DocumentContent) => void;
  onUseNodes?: (nodeIds: string[]) => void;
  onEditRanges?: (ranges: DocumentTextRange[]) => void;
  undoableUpdate?: boolean;
  documentId?: string;
  courseId?: string | null;
  onEdit?: () => void;
}) {
  const { t } = useTranslation();
  const replacing = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  // 未知节点整稿只读，不让当前插件的规范化静默删除未来数据。
  // 正文已由 sidecar 校验 Slate 结构；JSON 契约不携带编辑器专用类型。
  const body = content.body as Value;
  const unsupported =
    content.format_version !== 1 || !body.every(knownDocumentNode);
  const bodyWithTrailingParagraph = useMemo<Value>(
    () =>
      !unsupported && body[body.length - 1]?.type === "code_block"
        ? [
            ...body,
            { id: crypto.randomUUID(), type: "p", children: [{ text: "" }] },
          ]
        : body,
    [body, unsupported],
  );
  const editor = usePlateEditor({
    plugins: [
      BasicBlocksPlugin,
      BasicMarksPlugin,
      ListPlugin,
      TablePlugin,
      CodeBlockPlugin,
      LinkPlugin,
      EquationPlugin,
      InlineEquationPlugin,
      AnswerReferencePlugin,
      ObjectReferencePlugin,
      OpaqueMarkdownPlugin,
      TrailingBlockPlugin.configure({ options: { allow: ["code_block"] } }),
    ],
    components: Object.fromEntries(
      Array.from(documentElementTypes)
        .filter(
          (type) => !["answer_reference", "object_reference"].includes(type),
        )
        .map((type) => [type, DocumentNode]),
    ),
    nodeId: {
      idCreator: () => crypto.randomUUID(),
      filterInline: false,
      reuseId: true,
    },
    value: unsupported
      ? undefined
      : (editor) => editableBody(editor, bodyWithTrailingParagraph),
  });
  const editable = useMemo(
    () =>
      unsupported
        ? bodyWithTrailingParagraph
        : editableBody(editor, bodyWithTrailingParagraph),
    [bodyWithTrailingParagraph, editor, unsupported],
  );
  const current = useRef({ content, editable, preview, onChange });
  useLayoutEffect(() => {
    current.current = { content, editable, preview, onChange };
  }, [content, editable, preview, onChange]);
  const { feedback, announcement, onDropCapture } = useAnswerExcerptInsertion(
    editor,
    root,
    documentId,
    unsupported,
    preview,
    onEdit,
  );
  const references = useObjectReferenceInsertion(
    editor,
    root,
    unsupported || preview,
  );
  const files = useDocumentFiles(
    editor,
    root,
    unsupported || preview,
    !!documentId,
  );
  const dropFeedback = files.feedback ?? references.feedback ?? feedback;
  const captureDrop = (event: React.DragEvent) => {
    if (documentId && event.dataTransfer?.types?.includes("Files")) {
      event.preventDefault();
      return true;
    }
    return references.onDropCapture(event) || onDropCapture(event);
  };
  useEffect(() => {
    if (!documentId || unsupported) return;
    const selection = documentSelections.get(documentId);
    if (
      selection &&
      editor.api.hasPath(selection.anchor.path) &&
      editor.api.hasPath(selection.focus.path)
    ) {
      editor.tf.select({
        anchor: {
          ...selection.anchor,
          offset: Math.min(
            selection.anchor.offset,
            editor.api.string(selection.anchor.path).length,
          ),
        },
        focus: {
          ...selection.focus,
          offset: Math.min(
            selection.focus.offset,
            editor.api.string(selection.focus.path).length,
          ),
        },
      });
    }
    return () => {
      if (editor.selection)
        documentSelections.set(documentId, editor.selection);
    };
  }, [documentId, editor, unsupported]);
  useLayoutEffect(() => {
    if (
      !unsupported &&
      JSON.stringify(editor.children) !== JSON.stringify(editable)
    ) {
      replacing.current = true;
      if (undoableUpdate) {
        // AI edits preserve the tree. Verify shape before creating an undo batch.
        const next = editable;
        const withoutText = (value: Value) =>
          JSON.stringify(value, (key, entry: unknown) =>
            key === "text" && typeof entry === "string" ? "" : entry,
          );
        if (withoutText(editor.children) === withoutText(next)) {
          const root = { type: "document", children: next };
          editor.tf.withNewBatch(() =>
            editor.tf.withoutNormalizing(() => {
              for (const [target, path] of NodeApi.texts(root)) {
                const updated = NodeApi.get(editor, path);
                if (!TextApi.isText(updated) || updated.text === target.text)
                  continue;
                if (updated.text)
                  editor.tf.apply({
                    type: "remove_text",
                    path,
                    offset: 0,
                    text: updated.text,
                  });
                if (target.text)
                  editor.tf.apply({
                    type: "insert_text",
                    path,
                    offset: 0,
                    text: target.text,
                  });
              }
            }),
          );
          return;
        }
      }
      editor.tf.setValue(editable);
    }
  }, [editor, editable, unsupported, undoableUpdate]);
  return (
    <DocumentIdContext.Provider value={documentId}>
      <div
        ref={root}
        role="group"
        aria-label={t("documents.excerpts.dropTarget")}
        className="relative min-w-0 in-[.workbench-sheet]:clear-both"
        onDropCapture={captureDrop}
        onDragOverCapture={captureDrop}
      >
        <ObjectReferenceAnnouncement.Provider value={references.announce}>
          <Plate
            editor={editor}
            readOnly={preview || unsupported}
            onValueChange={({ value }) => {
              if (replacing.current) {
                replacing.current = false;
                return;
              }
              // 外部恢复的 setValue 回调可能仍引用上一帧，不能将旧标题或正文再写回。
              const latest = current.current;
              if (
                !latest.preview &&
                JSON.stringify(value) !== JSON.stringify(latest.editable)
              )
                latest.onChange({ ...latest.content, body: value });
            }}
          >
            {documentId || (!preview && !unsupported) ? (
              <div className="border-border-subtle bg-paper in-[.workbench-sheet]:bg-surface-raised flex flex-wrap items-start gap-1 border-b p-2 in-[.workbench-sheet]:px-4 in-[.workbench-sheet]:py-1.5">
                {documentId ? (
                  <DocumentFileMenu
                    content={content}
                    editor={editor}
                    files={files}
                    readOnly={preview || unsupported}
                    courseId={courseId}
                  />
                ) : null}
                {!preview && !unsupported ? (
                  <DocumentToolbar
                    onUseNodes={onUseNodes}
                    onEditRanges={onEditRanges}
                    onInsertReference={references.insert}
                  />
                ) : null}
              </div>
            ) : null}
            {titleField && (
              <div className="workbench-title-row">{titleField}</div>
            )}
            {unsupported ? (
              <div className="p-4">
                <p role="status" className="text-label text-muted-foreground">
                  {t("documents.unsupported")}
                </p>
                <pre className="bg-surface-subtle mt-3 overflow-auto p-3 text-sm whitespace-pre-wrap">
                  {JSON.stringify(content.body, null, 2)}
                </pre>
              </div>
            ) : (
              <PlateContent
                onDrop={captureDrop}
                onDragOver={captureDrop}
                aria-label={t("documents.body")}
                className="workbench-prose text-body text-ink caret-primary selection:bg-learning-soft in-[.workbench-sheet]:caret-workbench-accent in-[.workbench-sheet]:selection:bg-workbench-accent-soft in-[.workbench-sheet]:focus-visible:outline-workbench-accent min-h-64 min-w-0 overflow-x-auto px-5 py-6 leading-relaxed outline-offset-[-2px] focus-visible:outline-2"
              />
            )}
          </Plate>
        </ObjectReferenceAnnouncement.Provider>
        {dropFeedback === "rejected" ? (
          <p
            role="status"
            className="bg-surface-raised text-destructive pointer-events-none absolute inset-x-2 top-2 p-2 text-sm"
          >
            {t(
              files.feedback
                ? "documents.files.rejected"
                : "documents.excerpts.rejected",
            )}
          </p>
        ) : dropFeedback ? (
          <div
            className="border-learning pointer-events-none absolute inset-x-5 border-t-2"
            style={{ top: dropFeedback.top }}
          >
            <span className="bg-surface-raised text-learning-foreground text-label px-2">
              {t(
                files.feedback
                  ? "documents.files.insertAt"
                  : "documents.excerpts.insertAt",
                {
                  position: dropFeedback.index + 1,
                },
              )}
            </span>
          </div>
        ) : null}
        <p
          role="status"
          className="text-label text-muted-foreground px-5"
          aria-live="polite"
        >
          {announcement}
          {references.announcement}
        </p>
      </div>
    </DocumentIdContext.Provider>
  );
}
