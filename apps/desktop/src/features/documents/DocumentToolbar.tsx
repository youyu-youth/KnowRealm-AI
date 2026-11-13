import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ElementApi, NodeApi, RangeApi, TextApi } from "platejs";
import { useEditorRef, useEditorSelector } from "platejs/react";
import { TablePlugin } from "@platejs/table/react";
import { ListPlugin } from "@platejs/list-classic/react";
import { CodeBlockPlugin } from "@platejs/code-block/react";
import { Button } from "@/components/ui/button";
import { appToast } from "@/components/common/appToastManager";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ObjectReferencePicker } from "@/features/documents/ObjectReferencePicker";
import type { ObjectReference } from "@/features/documents/objectReferences";
import { opaqueMarkdownType } from "@/features/documents/documentNodes";
import type { DocumentTextRange } from "@/features/documents/api";

export function DocumentToolbar({
  onUseNodes,
  onEditRanges,
  onInsertReference,
}: {
  onUseNodes?: (nodeIds: string[]) => void;
  onEditRanges?: (ranges: DocumentTextRange[]) => void;
  onInsertReference: (reference: ObjectReference) => Promise<void>;
}) {
  const { t } = useTranslation();
  const editor = useEditorRef();
  const hasSelection = useEditorSelector((editor) => !!editor.selection, []);
  const hasExpandedSelection = useEditorSelector(
    (editor) => RangeApi.isExpanded(editor.selection),
    [],
  );
  const protectedSelection = useEditorSelector((editor) => {
    if (!editor.selection) return false;
    const { anchor, focus } = editor.selection;
    const start = Math.min(anchor.path[0], focus.path[0]);
    const end = Math.max(anchor.path[0], focus.path[0]);
    return editor.children
      .slice(start, end + 1)
      .some(
        (node) =>
          node.type === "object_reference" || node.type === opaqueMarkdownType,
      );
  }, []);
  const [link, setLink] = useState<string | null>(null);
  const [referencesOpen, setReferencesOpen] = useState(false);
  const editRanges = (wholeBlock: boolean) => {
    if (!editor.selection || editor.api.isComposing()) return;
    const [start, end] = RangeApi.edges(editor.selection);
    const at = wholeBlock ? [start.path[0]] : editor.selection;
    const ranges: DocumentTextRange[] = [];
    for (const [leaf, path] of editor.api.nodes({
      at,
      match: TextApi.isText,
    })) {
      if (!TextApi.isText(leaf) || !leaf.text) continue;
      const parent = editor.api.parent(path)?.[0];
      if (!ElementApi.isElement(parent) || typeof parent.id !== "string")
        continue;
      if (
        [...NodeApi.ancestors(editor, path)].some(
          ([node]) =>
            ElementApi.isElement(node) &&
            [
              "answer_reference",
              "object_reference",
              opaqueMarkdownType,
              "equation",
              "inline_equation",
            ].includes(node.type),
        )
      )
        continue;
      const from =
        !wholeBlock && start.path.join() === path.join() ? start.offset : 0;
      const to =
        !wholeBlock && end.path.join() === path.join()
          ? end.offset
          : leaf.text.length;
      if (from < to)
        ranges.push({
          node_id: parent.id,
          child_index: path[path.length - 1],
          start: Array.from(leaf.text.slice(0, from)).length,
          end: Array.from(leaf.text.slice(0, to)).length,
        });
    }
    if (!ranges.length) {
      appToast.add({
        description: t("documents.aiEdit.noText"),
        type: "error",
      });
      return;
    }
    if (ranges.length > 100) {
      appToast.add({
        description: t("documents.aiEdit.selectionTooLarge"),
        type: "error",
      });
      return;
    }
    onEditRanges?.(ranges);
  };
  return (
    <div
      className="flex min-w-0 flex-1 basis-48 flex-wrap gap-1"
      role="group"
      aria-label={t("documents.formatting")}
    >
      {(
        [
          ["undo", () => editor.undo()],
          ["redo", () => editor.redo()],
          [
            "heading",
            () =>
              editor.tf.setNodes(
                { type: "h2" },
                {
                  match: (node) =>
                    editor.api.isBlock(node) &&
                    !(
                      "type" in node &&
                      [
                        "answer_reference",
                        "object_reference",
                        opaqueMarkdownType,
                      ].includes(String(node.type))
                    ),
                },
              ),
          ],
          [
            "paragraph",
            () =>
              editor.tf.setNodes(
                { type: "p" },
                {
                  match: (node) =>
                    editor.api.isBlock(node) &&
                    !(
                      "type" in node &&
                      [
                        "answer_reference",
                        "object_reference",
                        opaqueMarkdownType,
                      ].includes(String(node.type))
                    ),
                },
              ),
          ],
          ["bold", () => editor.tf.toggleMark("bold")],
          ["italic", () => editor.tf.toggleMark("italic")],
          [
            "bullets",
            () => editor.getTransforms(ListPlugin).toggle.bulletedList(),
          ],
          [
            "numbered",
            () => editor.getTransforms(ListPlugin).toggle.numberedList(),
          ],
          [
            "table",
            () =>
              editor
                .getTransforms(TablePlugin)
                .insert.table({ rowCount: 2, colCount: 2 }),
          ],
          [
            "code",
            () => editor.getTransforms(CodeBlockPlugin).code_block.toggle(),
          ],
          [
            "formula",
            () =>
              editor.tf.insertNodes({
                type: "equation",
                texExpression: "x^2",
                children: [{ text: "" }],
              }),
          ],
        ] as const
      ).map(([name, action]) => (
        <Button
          key={name}
          variant="ghost"
          size="sm"
          disabled={
            protectedSelection &&
            [
              "heading",
              "paragraph",
              "bullets",
              "numbered",
              "code",
              "table",
            ].includes(name)
          }
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            action();
            editor.tf.focus();
          }}
        >
          {t(`documents.${name}`)}
        </Button>
      ))}
      <Button
        variant="ghost"
        size="sm"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setLink(link === null ? "https://" : null)}
      >
        {t("documents.link")}
      </Button>
      {onUseNodes ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={!hasSelection}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            const ids = Array.from(
              editor.api.nodes({
                match: (node) => editor.api.isBlock(node),
                mode: "highest",
              }),
            )
              .map(([node]) => node.id)
              .filter((id): id is string => typeof id === "string");
            if (ids.length) onUseNodes(ids);
          }}
        >
          {t("documents.useSelection")}
        </Button>
      ) : null}
      {onEditRanges ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="sm"
                variant="ghost"
                onMouseDown={(event) => event.preventDefault()}
              />
            }
          >
            {t("documents.aiEdit.label")}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem
              disabled={!hasExpandedSelection}
              onClick={() => editRanges(false)}
            >
              {t("documents.aiEdit.selection")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!hasSelection || protectedSelection}
              onClick={() => editRanges(true)}
            >
              {t("documents.aiEdit.block")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => !editor.api.isComposing() && onEditRanges([])}
            >
              {t("documents.aiEdit.whole")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {link !== null ? (
        <form
          className="flex w-full gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!/^(https?:\/\/|mailto:)/i.test(link)) return;
            editor.tf.insertNodes({
              type: "a",
              url: link,
              children: [{ text: link }],
            });
            setLink(null);
            editor.tf.focus();
          }}
        >
          <Input
            type="url"
            aria-label={t("documents.link")}
            value={link}
            onChange={(event) => setLink(event.target.value)}
          />
          <Button variant="outline" size="sm" type="submit">
            {t("documents.insert")}
          </Button>
        </form>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={referencesOpen}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setReferencesOpen(!referencesOpen)}
      >
        {t("documents.references.insert")}
      </Button>
      {referencesOpen ? (
        <ObjectReferencePicker
          onInsert={(reference) => void onInsertReference(reference)}
        />
      ) : null}
    </div>
  );
}
