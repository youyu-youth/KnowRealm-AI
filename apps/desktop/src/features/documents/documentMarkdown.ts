import {
  defaultRules,
  getMergedOptionsDeserialize,
  markdownToAstProcessor,
  mdastToSlate,
  serializeMd,
  type MdDefinition,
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
  "linkReference",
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

function supportedMarkdown(
  node: MdRootContent,
  definitions: Map<string, MdDefinition>,
  required: Set<MdDefinition>,
  nested = false,
): boolean {
  if (!markdownTypes.has(node.type)) return false;
  if (node.type === "link" && !allowedMarkdownLink(node.url)) return false;
  if (node.type === "linkReference") {
    const definition = definitions.get(node.identifier);
    if (!definition || !allowedMarkdownLink(definition.url)) return false;
    required.add(definition);
  }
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
    node.children.every((child) =>
      supportedMarkdown(child, definitions, required, true),
    )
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

function prepareNode(
  editor: SlateEditor,
  node: Descendant,
  createId: () => string,
): Descendant {
  if (!ElementApi.isElement(node)) return node;
  const children: Descendant[] = [];
  for (const child of node.children) {
    // Slate pads adjacent or edge inline nodes. Include the padding in the size check.
    const previous = children[children.length - 1];
    if (
      editor.api.isInline(child) &&
      (!previous || editor.api.isInline(previous))
    )
      children.push({ text: "" });
    children.push(prepareNode(editor, child, createId));
  }
  const last = children[children.length - 1];
  if (last && editor.api.isInline(last)) children.push({ text: "" });
  return { ...node, id: createId(), children };
}

function opaqueMarkdown(raw: string): TElement {
  return { type: opaqueMarkdownType, raw, children: [{ text: "" }] };
}

export function importDocumentMarkdown(
  editor: SlateEditor,
  source: string,
  createId: () => string = () => crypto.randomUUID(),
) {
  // Parse as Markdown only. Unsupported blocks keep their exact source, including nested syntax.
  const ast = markdownToAstProcessor(editor, source, {
    remarkPlugins,
    withoutMdx: true,
  });
  const definitions = new Map<string, MdDefinition>();
  for (const node of ast.children)
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, node);
  const usedDefinitions = new Set<MdDefinition>();
  const options = getMergedOptionsDeserialize(editor, { rules: exchangeRules });
  const raw = (node: MdRootContent) =>
    opaqueMarkdown(
      source.slice(node.position?.start.offset, node.position?.end.offset),
    );
  let hasOpaqueBlocks = false;
  const blocks = ast.children.map((node) => {
    if (node.type === "definition") return [];
    const required = new Set<MdDefinition>();
    // Plate resolves reference-style links from definitions present in the same tree.
    const children = supportedMarkdown(node, definitions, required)
      ? mdastToSlate({ type: "root", children: [node, ...required] }, options)
      : [];
    if (children.length) {
      for (const definition of required) usedDefinitions.add(definition);
      return children;
    }
    hasOpaqueBlocks = true;
    return [raw(node)];
  });
  // An opaque block may still refer to a definition that editable links also use.
  return ast.children
    .flatMap((node, index) =>
      node.type === "definition" &&
      (hasOpaqueBlocks || !usedDefinitions.has(node))
        ? [raw(node)]
        : blocks[index],
    )
    .map((node) => prepareNode(editor, node, createId)) as TElement[];
}

const markdownProperties: Readonly<Record<string, readonly string[]>> = {
  a: ["url", "title", "target"],
  code_block: ["lang", "meta"],
  equation: ["texExpression"],
  inline_equation: ["texExpression"],
  ol: ["start"],
  table: ["align"],
};

function plainMarkdownNode(node: Descendant): boolean {
  if (!ElementApi.isElement(node))
    return Object.keys(node).every((key) =>
      ["text", "bold", "italic", "strikethrough", "code"].includes(key),
    );
  return (
    documentElementTypes.has(node.type) &&
    Object.keys(node).every(
      (key) =>
        ["type", "id", "children"].includes(key) ||
        markdownProperties[node.type]?.includes(key),
    ) &&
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

export function answerReferenceChildren(
  editor: SlateEditor,
  excerpt: AnswerExcerpt,
  referenceId: string,
): TElement[] {
  let index = 0;
  // Stable child IDs preserve the caret when opening a saved legacy excerpt again.
  const createId = () => `${referenceId}:excerpt:${index++}`;
  const plain = (text: string) =>
    text.split(/\r?\n/).map((line) => ({ ...paragraph(line), id: createId() }));
  if (excerpt.is_selection) return plain(excerpt.content);
  const blocks = importDocumentMarkdown(editor, excerpt.content, createId);
  return blocks.length
    ? blocks.flatMap((block) =>
        block.type === opaqueMarkdownType ? plain(String(block.raw)) : [block],
      )
    : plain(excerpt.content);
}
const link = (url: string, text: string): TElement => ({
  type: "a",
  url,
  children: [{ text }],
});

function staticReference(node: TElement, labels: ExportLabels) {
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
        children: ElementApi.isElement(node.children[0])
          ? node.children.flatMap((child) =>
              ElementApi.isElement(child) ? exportBlocks(child, labels) : [],
            )
          : excerpt.content.split(/\r?\n/).map(paragraph),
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
}

function opaqueJson(
  body: TElement | TElement[],
  labels: ExportLabels,
  knownVersion: boolean,
) {
  return opaqueMarkdown(
    JSON.stringify(
      body,
      (_key, value: unknown) => {
        if (!ElementApi.isElement(value)) return value;
        if (
          value.type !== "answer_reference" &&
          value.type !== "object_reference"
        )
          return value;
        // Unknown containers never bypass the static projection of embedded references.
        return knownVersion
          ? staticReference(value, labels)
          : { type: value.type };
      },
      2,
    ),
  );
}

function exportBlocks(node: TElement, labels: ExportLabels): TElement[] {
  if (node.type === opaqueMarkdownType && typeof node.raw === "string")
    return [node];
  return (
    staticReference(node, labels) ?? [
      plainMarkdownNode(node) ? node : opaqueJson(node, labels, true),
    ]
  );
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
      : [opaqueJson(body, labels, false)];
  return serializeMd(editor, {
    value,
    remarkPlugins,
    rules: exchangeRules,
    remarkStringifyOptions: { resourceLink: true },
    preserveEmptyParagraphs: false,
  });
}
