import { useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Value } from "platejs";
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
import type { DocumentContent } from "@/features/documents/api";
import { AnswerReferenceNode } from "@/features/documents/AnswerReferenceNode";
import {
  DocumentIdContext,
  documentSelections,
} from "@/features/documents/DocumentIdContext";
import { useAnswerExcerptInsertion } from "@/features/documents/useAnswerExcerptInsertion";
import { ObjectReferenceNode } from "@/features/documents/ObjectReferenceNode";
import { useObjectReferenceInsertion } from "@/features/documents/useObjectReferenceInsertion";
import { ObjectReferenceAnnouncement } from "@/features/documents/objectReferences";

const ObjectReferencePlugin = createPlatePlugin({
  key: "object_reference",
  node: { isElement: true, isVoid: true, component: ObjectReferenceNode },
});

const AnswerReferencePlugin = createPlatePlugin({
  key: "answer_reference",
  node: { isElement: true, isVoid: true, component: AnswerReferenceNode },
});

const supported = [
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "ul",
  "ol",
  "li",
  "lic",
  "code_block",
  "code_line",
  "a",
  "table",
  "tr",
  "td",
  "th",
  "equation",
  "inline_equation",
  "answer_reference",
  "object_reference",
];

export function PlateDocument({
  content,
  preview,
  onChange,
  onUseNodes,
  documentId,
  onEdit,
}: {
  content: DocumentContent;
  preview: boolean;
  onChange: (content: DocumentContent) => void;
  onUseNodes?: (nodeIds: string[]) => void;
  documentId?: string;
  onEdit?: () => void;
}) {
  const { t } = useTranslation();
  const current = useRef({ content, preview, onChange });
  const replacing = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    current.current = { content, preview, onChange };
  }, [content, preview, onChange]);
  // 未知节点整稿只读，不让当前插件的规范化静默删除未来数据。
  const nodes: unknown[] = [...content.body];
  let unsupported = content.format_version !== 1;
  while (nodes.length) {
    const node = nodes.pop();
    if (typeof node !== "object" || node === null) {
      unsupported = true;
      break;
    }
    if ("type" in node && !supported.includes(String(node.type))) {
      unsupported = true;
      break;
    }
    if ("children" in node && Array.isArray(node.children))
      nodes.push(...node.children);
  }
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
    ],
    components: Object.fromEntries(
      supported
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
    // 正文已由 sidecar 校验 Slate 结构；JSON 契约不携带编辑器专用类型。
    value: unsupported ? undefined : (content.body as Value),
  });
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
  const dropFeedback = references.feedback ?? feedback;
  const captureDrop = (event: React.DragEvent) =>
    references.onDropCapture(event) || onDropCapture(event);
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
      JSON.stringify(editor.children) !== JSON.stringify(content.body)
    ) {
      replacing.current = true;
      editor.tf.setValue(content.body as Value);
    }
  }, [editor, content.body, unsupported]);
  if (unsupported)
    return (
      <div className="p-4">
        <p role="status" className="text-label text-muted-foreground">
          {t("documents.unsupported")}
        </p>
        <pre className="bg-surface-subtle mt-3 overflow-auto p-3 text-sm whitespace-pre-wrap">
          {JSON.stringify(content.body, null, 2)}
        </pre>
      </div>
    );
  return (
    <DocumentIdContext.Provider value={documentId}>
      <div
        ref={root}
        role="group"
        aria-label={t("documents.excerpts.dropTarget")}
        className="relative min-w-0"
        onDropCapture={captureDrop}
        onDragOverCapture={captureDrop}
      >
        <ObjectReferenceAnnouncement.Provider value={references.announce}>
          <Plate
            editor={editor}
            readOnly={preview}
            onValueChange={({ value }) => {
              if (replacing.current) {
                replacing.current = false;
                return;
              }
              // 外部恢复的 setValue 回调可能仍引用上一帧，不能将旧标题或正文再写回。
              const latest = current.current;
              if (
                !latest.preview &&
                JSON.stringify(value) !== JSON.stringify(latest.content.body)
              )
                latest.onChange({ ...latest.content, body: value });
            }}
          >
            {!preview ? (
              <DocumentToolbar
                onUseNodes={onUseNodes}
                onInsertReference={references.insert}
              />
            ) : null}
            <PlateContent
              onDrop={captureDrop}
              onDragOver={captureDrop}
              aria-label={t("documents.body")}
              className="text-body text-ink caret-primary selection:bg-learning-soft min-h-64 min-w-0 overflow-x-auto px-5 py-6 leading-relaxed outline-offset-[-2px] focus-visible:outline-2"
            />
          </Plate>
        </ObjectReferenceAnnouncement.Provider>
        {dropFeedback === "rejected" ? (
          <p
            role="status"
            className="bg-surface-raised text-destructive absolute inset-x-2 top-2 p-2 text-sm"
          >
            {t("documents.excerpts.rejected")}
          </p>
        ) : dropFeedback ? (
          <div
            className="border-learning pointer-events-none absolute inset-x-5 border-t-2"
            style={{ top: dropFeedback.top }}
          >
            <span className="bg-surface-raised text-learning-foreground text-label px-2">
              {t("documents.excerpts.insertAt", {
                position: dropFeedback.index + 1,
              })}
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
