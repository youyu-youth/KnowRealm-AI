import {
  defaultRules,
  getMergedOptionsDeserialize,
  markdownToAstProcessor,
  mdastToSlate,
  serializeMd,
  type MdRootContent,
  type MdRules,
} from "@platejs/markdown";
import {
  ElementApi,
  type Descendant,
  type SlateEditor,
  type TElement,
} from "platejs";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { DocumentContent } from "@/features/documents/api";
import type { AnswerExcerpt } from "@/features/documents/answerExcerpts";
import type { ObjectReference } from "@/features/documents/objectReferences";

import {
  documentElementTypes,
  opaqueMarkdownType,
} from "@/features/documents/documentNodes";

const markdownTypes = new Set([
  "paragraph",
  "heading",
  "blockquote",
  "list",
  "listItem",
  "code",
  "link",
  "table",
  "tableRow",
  "tableCell",
  "math",
  "inlineMath",
  "text",
  "emphasis",
  "strong",
  "delete",
  "inlineCode",
  "break",
]);
const remarkPlugins = [remarkGfm, remarkMath];
const allowedMarkdownLink = (url: string) =>
  /^(https?:|mailto:)/i.test(url) || !/^\s|^[^/?#]*:|^[/\\]{2}/u.test(url);

function supportedMarkdown(node: MdRootContent, nested = false): boolean {
  if (!markdownTypes.has(node.type)) return false;
  if (node.type === "link" && !allowedMarkdownLink(node.url)) return false;
  // The classic serializer does not carry a custom starting number on nested lists.
  if (nested && node.type === "list" && node.start != null && node.start !== 1)
    return false;
  // The classic Plate list schema only accepts one content node and nested lists.
  if (
    node.type === "listItem" &&
    (node.checked != null ||
      node.children.some(
        (child, index) => child.type !== (index === 0 ? "paragraph" : "list"),
      ))
  )
    return false;
  return (
    !("children" in node) ||
    node.children.every((child) => supportedMarkdown(child, true))
  );
}

const exchangeRules: MdRules = {
  a: {
    deserialize: (node, decoration, options) => ({
      // Extend the concrete rules in the pinned Plate Markdown release.
      ...defaultRules.a!.deserialize!(node, decoration, options),
      title: node.title ?? null,
    }),
    serialize: (node, options) => ({
      ...defaultRules.a!.serialize!(node, options),
      ...(typeof node.title === "string" ? { title: node.title } : {}),
    }),
  },
  table: {
    deserialize: (node, decoration, options) => ({
      ...defaultRules.table!.deserialize!(node, decoration, options),
      align: node.align ?? null,
    }),
    serialize: (node, options) => ({
      ...defaultRules.table!.serialize!(node, options),
      align: Array.isArray(node.align) ? node.align : null,
    }),
  },
  list: {
    deserialize: (node, decoration, options) => {
      const list = defaultRules.list!.deserialize!(node, decoration, options);
      return node.start == null ? list : { ...list, start: node.start };
    },
    serialize: (node, options) => ({
      ...defaultRules.list!.serialize!(node, options),
      start: node.start,
    }),
  },
  code_block: {
    deserialize: (node, decoration, options) => ({
      ...defaultRules.code_block!.deserialize!(node, decoration, options),
      meta: node.meta ?? null,
    }),
    serialize: (node, options) => ({
      ...defaultRules.code_block!.serialize!(node, options),
      meta: typeof node.meta === "string" ? node.meta : null,
    }),
  },
  [opaqueMarkdownType]: {
    serialize: (node: TElement) => ({
      type: "code",
      lang: "text",
      value: node.raw,
    }),
  },
};

function withNodeIds(node: Descendant): Descendant {
  return ElementApi.isElement(node)
    ? {
        ...node,
        id: crypto.randomUUID(),
        children: node.children.map(withNodeIds),
      }
    : node;
}

export function importDocumentMarkdown(editor: SlateEditor, source: string) {
  // Parse as Markdown only. Unsupported blocks keep their exact source, including nested syntax.
  const ast = markdownToAstProcessor(editor, source, {
    remarkPlugins,
    withoutMdx: true,
  });
  const options = getMergedOptionsDeserialize(editor, { rules: exchangeRules });
  return ast.children.flatMap((node) => {
    const children = supportedMarkdown(node)
      ? mdastToSlate({ type: "root", children: [node] }, options)
      : [];
    return (
      children.length
        ? children
        : [
            {
              type: opaqueMarkdownType,
              raw: source.slice(
                node.position?.start.offset,
                node.position?.end.offset,
              ),
              children: [{ text: "" }],
            },
          ]
    ).map(withNodeIds);
  }) as TElement[];
}

function plainMarkdownNode(node: Descendant): boolean {
  if (!ElementApi.isElement(node))
    return Object.keys(node).every((key) =>
      ["text", "bold", "italic", "strikethrough", "code"].includes(key),
    );
  return (
    documentElementTypes.has(node.type) &&
    (node.type !== "a" ||
      (typeof node.url === "string" && allowedMarkdownLink(node.url))) &&
    !["answer_reference", "object_reference", opaqueMarkdownType].includes(
      node.type,
    ) &&
    node.children.every(plainMarkdownNode)
  );
}

type ExportLabels = { answer: string } & Record<
  ObjectReference["kind"],
  string
>;

const paragraph = (text: string): TElement => ({
  type: "p",
  children: [{ text }],
});
const link = (url: string, text: string): TElement => ({
  type: "a",
  url,
  children: [{ text }],
});

function exportBlocks(node: TElement, labels: ExportLabels): TElement[] {
  if (node.type === opaqueMarkdownType && typeof node.raw === "string")
    return [node];
  if (node.type === "answer_reference") {
    // The saved excerpt belongs to the draft. Export only citation labels, never reload source text.
    const excerpt = node.excerpt as AnswerExcerpt;
    return [
      {
        type: "p",
        children: [
          link(
            `/chat/${encodeURIComponent(excerpt.session_id)}?message=${encodeURIComponent(excerpt.message_id)}`,
            labels.answer,
          ),
        ],
      },
      {
        type: "blockquote",
        children: excerpt.content.split(/\r?\n/).map(paragraph),
      },
      ...excerpt.citations.map((citation) =>
        paragraph(
          `[${citation.index}] ${citation.title ?? citation.record_title ?? citation.record_id ?? citation.library_item_id ?? ""}`,
        ),
      ),
    ];
  }
  if (node.type === "object_reference") {
    const reference = node.reference as ObjectReference;
    const query = new URLSearchParams({
      tab: reference.kind === "quiz" ? "quiz" : "knowledge-points",
      assetId: reference.object_id,
    });
    return [
      {
        type: "p",
        children: [
          link(
            `/records/${encodeURIComponent(reference.record_id)}?${query}`,
            `${labels[reference.kind]}: ${reference.title}`,
          ),
        ],
      },
    ];
  }
  return plainMarkdownNode(node)
    ? [node]
    : [
        {
          type: opaqueMarkdownType,
          raw: JSON.stringify(node, null, 2),
          children: [{ text: "" }],
        },
      ];
}

export function exportDocumentMarkdown(
  editor: SlateEditor,
  content: DocumentContent,
  labels: ExportLabels,
) {
  // The API validates the structure of every saved draft, including unknown nodes.
  const body = content.body as TElement[];
  const value =
    content.format_version === 1
      ? body.flatMap((node) => exportBlocks(node, labels))
      : [
          {
            type: opaqueMarkdownType,
            raw: JSON.stringify(body, null, 2),
            children: [{ text: "" }],
          },
        ];
  return serializeMd(editor, { value, remarkPlugins, rules: exchangeRules });
}
