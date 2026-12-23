import { useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { ElementApi, NodeApi, RangeApi, TextApi } from "platejs";
import { useEditorRef, useEditorSelector } from "platejs/react";
import { TablePlugin } from "@platejs/table/react";
import { ListPlugin } from "@platejs/list-classic/react";
import { CodeBlockPlugin } from "@platejs/code-block/react";
import {
  Bold,
  BookOpen,
  Code2,
  Heading2,
  Italic,
  List,
  ListOrdered,
  Link2,
  MessageSquarePlus,
  Pilcrow,
  Redo2,
  Sigma,
  Table,
  Undo2,
} from "lucide-react";
import { AppTooltip } from "@/components/common/AppTooltip";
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
import { useWorkbench } from "@/features/workbench/WorkbenchContext";

const formatIcons = {
  undo: Undo2,
  redo: Redo2,
  heading: Heading2,
  paragraph: Pilcrow,
  bold: Bold,
  italic: Italic,
  bullets: List,
  numbered: ListOrdered,
  table: Table,
  code: Code2,
  formula: Sigma,
};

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
  const workbench = useWorkbench();
  const withWorkbenchTooltip = (label: string, button: ReactElement) =>
    workbench ? (
      <AppTooltip label={label} side="bottom">
        {button}
      </AppTooltip>
    ) : (
      button
    );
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
      className="flex min-w-0 flex-1 basis-48 flex-wrap gap-1 in-[.workbench-sheet]:basis-52 in-[.workbench-sheet]:gap-0.5 in-[.workbench-sheet]:[&_button]:cursor-pointer motion-reduce:in-[.workbench-sheet]:[&_button]:transition-none"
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
      ).map(([name, action]) => {
        const Icon = formatIcons[name];
        const label = t(`documents.${name}`);
        const button = (
          <Button
            key={name}
            variant="ghost"
            size={workbench ? "icon-sm" : "sm"}
            aria-label={workbench ? label : undefined}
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
            {workbench ? <Icon aria-hidden="true" /> : label}
          </Button>
        );
        return workbench ? (
          <AppTooltip key={name} label={label} side="bottom">
            {button}
          </AppTooltip>
        ) : (
          button
        );
      })}
      {withWorkbenchTooltip(
        t("documents.link"),
        <Button
          variant="ghost"
          size={workbench ? "icon-sm" : "sm"}
          className={workbench ? "size-workbench-control" : undefined}
          aria-label={t("documents.link")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setLink(link === null ? "https://" : null)}
        >
          {workbench ? <Link2 aria-hidden="true" /> : t("documents.link")}
        </Button>,
      )}
      {onUseNodes
        ? withWorkbenchTooltip(
            t("documents.useSelection"),
            <Button
              size={workbench ? "icon-sm" : "sm"}
              className={workbench ? "size-workbench-control" : undefined}
              aria-label={t("documents.useSelection")}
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
              {workbench ? (
                <MessageSquarePlus aria-hidden="true" />
              ) : (
                t("documents.useSelection")
              )}
            </Button>,
          )
        : null}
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
      {withWorkbenchTooltip(
        t("documents.references.insert"),
        <Button
          variant="ghost"
          size={workbench ? "icon-sm" : "sm"}
          className={workbench ? "size-workbench-control" : undefined}
          aria-label={t("documents.references.insert")}
          aria-expanded={referencesOpen}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setReferencesOpen(!referencesOpen)}
        >
          {workbench ? (
            <BookOpen aria-hidden="true" />
          ) : (
            t("documents.references.insert")
          )}
        </Button>,
      )}
      {referencesOpen ? (
        <ObjectReferencePicker
          onInsert={(reference) => void onInsertReference(reference)}
        />
      ) : null}
    </div>
  );
}
