import { ElementApi, type Descendant } from "platejs";

export const opaqueMarkdownType = "markdown_opaque";
export const documentElementTypes = new Set([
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
  opaqueMarkdownType,
]);

export function knownDocumentNode(node: Descendant): boolean {
  return (
    !ElementApi.isElement(node) ||
    (documentElementTypes.has(node.type) &&
      node.children.every(knownDocumentNode))
  );
}
