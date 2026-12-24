import { useEffect, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { useTranslation } from "react-i18next";
import { ElementApi, NodeApi, RangeApi, TextApi, type RangeRef } from "platejs";
import { useEditorRef, useEditorSelector } from "platejs/react";
import { TablePlugin } from "@platejs/table/react";
import { ListPlugin } from "@platejs/list-classic/react";
import { CodeBlockPlugin } from "@platejs/code-block/react";
import {
  TextSelect,
  FileText,
  ChevronDown,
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
  const [link, setLink] = useState<{ url: string; range: RangeRef } | null>(
    null,
  );
  const linkRange = link?.range;
  useEffect(
    () => () => {
      linkRange?.unref();
    },
    [linkRange],
  );
  const toolbar = useRef<HTMLDivElement>(null);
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
      ref={toolbar}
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
        return (
          <AppTooltip key={name} label={label} side="bottom">
            <Button
              className={
                ["heading", "bold", "bullets", "table"].includes(name)
                  ? "before:border-border-subtle relative ml-2 before:absolute before:-left-1.5 before:h-4 before:border-l"
                  : undefined
              }
              variant="ghost"
              size="icon-sm"
              aria-label={label}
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
              <Icon aria-hidden="true" />
            </Button>
          </AppTooltip>
        );
      })}
      <Popover.Root
        open={link !== null}
        onOpenChange={(open) => {
          if (!open) setLink(null);
          else if (editor.selection)
            setLink({
              url: "https://",
              range: editor.api.rangeRef(editor.selection),
            });
        }}
      >
        <AppTooltip label={t("documents.link")} side="top">
          <Popover.Trigger
            render={<Button variant="ghost" size="icon-sm" />}
            className="size-workbench-control aria-expanded:bg-workbench-accent-soft aria-expanded:text-workbench-accent"
            aria-label={t("documents.link")}
            disabled={!link && !hasSelection}
            onMouseDown={(event) => event.preventDefault()}
          >
            <Link2 aria-hidden="true" />
          </Popover.Trigger>
        </AppTooltip>
        <Popover.Portal container={toolbar} className="contents">
          <Popover.Positioner
            positionMethod="fixed"
            sideOffset={6}
            collisionPadding={24}
            className="z-50 data-[anchor-hidden]:invisible"
          >
            <Popover.Popup
              aria-label={t("documents.link")}
              className="document-overlay w-sm max-w-[min(var(--available-width),90cqi)] outline-none"
            >
              {link !== null ? (
                <form
                  className="flex items-center gap-2 p-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const at = link.range.current;
                    if (!at || !/^(https?:\/\/|mailto:)/i.test(link.url))
                      return;
                    editor.tf.insertNodes(
                      {
                        type: "a",
                        url: link.url,
                        children: [{ text: link.url }],
                      },
                      { at, select: true },
                    );
                    setLink(null);
                    editor.tf.focus();
                  }}
                >
                  <Link2
                    className="text-muted-foreground ml-1 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <Input
                    className="caret-workbench-accent border-0 bg-transparent px-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
                    placeholder="https://"
                    type="url"
                    aria-label={t("documents.link")}
                    value={link.url}
                    onChange={(event) =>
                      setLink({ ...link, url: event.target.value })
                    }
                  />
                  <Button className="document-primary" size="sm" type="submit">
                    {t("documents.insert")}
                  </Button>
                </form>
              ) : null}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      {onUseNodes ? (
        <AppTooltip label={t("documents.useSelection")} side="bottom">
          <Button
            size="icon-sm"
            className="size-workbench-control"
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
            <MessageSquarePlus aria-hidden="true" />
          </Button>
        </AppTooltip>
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
            <ChevronDown
              aria-hidden="true"
              className="text-muted-foreground size-3.5"
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="document-menu"
            sideOffset={6}
            align="start"
          >
            <DropdownMenuItem
              disabled={!hasExpandedSelection}
              onClick={() => editRanges(false)}
            >
              <TextSelect aria-hidden="true" />
              {t("documents.aiEdit.selection")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!hasSelection || protectedSelection}
              onClick={() => editRanges(true)}
            >
              <Pilcrow aria-hidden="true" />
              {t("documents.aiEdit.block")}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => !editor.api.isComposing() && onEditRanges([])}
            >
              <FileText aria-hidden="true" />
              {t("documents.aiEdit.whole")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <Popover.Root>
        <AppTooltip label={t("documents.references.insert")} side="top">
          <Popover.Trigger
            render={<Button variant="ghost" size="icon-sm" />}
            className="size-workbench-control aria-expanded:bg-workbench-accent-soft aria-expanded:text-workbench-accent"
            aria-label={t("documents.references.insert")}
            onMouseDown={(event) => event.preventDefault()}
          >
            <BookOpen aria-hidden="true" />
          </Popover.Trigger>
        </AppTooltip>
        {/* 拖放取消和来源定位依赖引用列表仍在当前文稿内。 */}
        <Popover.Portal container={toolbar} className="contents">
          <ObjectReferencePicker onInsert={onInsertReference} />
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
