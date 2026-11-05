import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Value } from "platejs";
import { Plate, PlateContent, usePlateEditor } from "platejs/react";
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
];

export function PlateDocument({
  content,
  preview,
  onChange,
  onUseNodes,
}: {
  content: DocumentContent;
  preview: boolean;
  onChange: (content: DocumentContent) => void;
  onUseNodes?: (nodeIds: string[]) => void;
}) {
  const { t } = useTranslation();
  const current = useRef({ content, preview, onChange });
  const replacing = useRef(false);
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
    ],
    components: Object.fromEntries(
      supported.map((type) => [type, DocumentNode]),
    ),
    nodeId: {
      idCreator: () => crypto.randomUUID(),
      filterInline: false,
      reuseId: true,
    },
    // 正文已由 sidecar 校验 Slate 结构；JSON 契约不携带编辑器专用类型。
    value: unsupported ? undefined : (content.body as Value),
  });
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
      {!preview ? <DocumentToolbar onUseNodes={onUseNodes} /> : null}
      <PlateContent
        aria-label={t("documents.body")}
        className="text-body text-ink caret-primary selection:bg-learning-soft min-h-64 min-w-0 overflow-x-auto px-5 py-6 leading-relaxed outline-offset-[-2px] focus-visible:outline-2"
      />
    </Plate>
  );
}
