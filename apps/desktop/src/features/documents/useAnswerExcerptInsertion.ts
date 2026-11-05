import {
  useEffect,
  useRef,
  useState,
  type RefObject,
  type DragEvent,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { PlateEditor } from "platejs/react";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { dropTargetForTextSelection } from "@atlaskit/pragmatic-drag-and-drop/adapter/drop-target-for-text-selection";
import { monitorForTextSelection } from "@atlaskit/pragmatic-drag-and-drop/adapter/monitor-for-text-selection";
import {
  answerExcerptApi,
  answerSourceElements,
  excerptInsertionKey,
  selectedAnswerText,
  type AnswerExcerpt,
} from "@/features/documents/answerExcerpts";

function insertExcerpt(
  editor: PlateEditor,
  excerpt: AnswerExcerpt,
  index?: number,
) {
  const at =
    index ??
    (editor.selection
      ? editor.selection.focus.path[0] + 1
      : editor.children.length);
  editor.tf.insertNodes(
    {
      id: crypto.randomUUID(),
      type: "answer_reference",
      excerpt,
      children: [{ text: "" }],
    },
    { at: [at], select: true },
  );
  editor.tf.focus();
}

export function useAnswerExcerptInsertion(
  editor: PlateEditor,
  root: RefObject<HTMLDivElement | null>,
  documentId: string | undefined,
  unsupported: boolean,
  preview: boolean,
  onEdit?: () => void,
) {
  const disabled = unsupported || preview;
  const client = useQueryClient();
  const { t } = useTranslation();
  const [feedback, setFeedback] = useState<
    { index: number; top: number } | "rejected" | null
  >(null);
  const [announcement, setAnnouncement] = useState("");
  const busy = useRef(false);
  const answerDrag = useRef(false);
  const key = excerptInsertionKey(documentId ?? "");
  const queue = useQuery<AnswerExcerpt[]>({
    queryKey: key,
    queryFn: () => [],
    enabled: false,
  });
  useEffect(() => {
    if (!documentId || unsupported || !queue.data?.length) return;
    // 等编辑面挂载完成，再通过 Plate 命令插入并恢复焦点。
    const frame = requestAnimationFrame(() => {
      if (preview) {
        onEdit?.();
        return;
      }
      const waiting =
        client.getQueryData<AnswerExcerpt[]>(excerptInsertionKey(documentId)) ??
        [];
      client.setQueryData(excerptInsertionKey(documentId), []);
      for (const excerpt of waiting) insertExcerpt(editor, excerpt);
      if (waiting.length) setAnnouncement(t("documents.excerpts.added"));
    });
    return () => cancelAnimationFrame(frame);
  }, [client, documentId, unsupported, preview, onEdit, editor, queue.data, t]);
  useEffect(() => {
    const element = root.current;
    if (!element || !documentId) return;
    let cancelled = false;
    let dragged:
      | (NonNullable<ReturnType<typeof answerSourceElements.get>> & {
          text: string;
        })
      | null = null;
    const identify = (target: Text, plain: string) => {
      const source = target.parentElement?.closest("[data-answer-body]");
      const answer = source && answerSourceElements.get(source);
      return answer && selectedAnswerText(source) && plain.trim()
        ? { ...answer, text: plain }
        : null;
    };
    const insertion = (y: number) => {
      const editable = element.querySelector("[data-slate-editor]");
      const blocks = Array.from(editable?.children ?? []);
      let index = blocks.findIndex((block) => {
        const bounds = block.getBoundingClientRect();
        return y < (bounds.top + bounds.bottom) / 2;
      });
      if (index < 0) index = editor.children.length;
      const line =
        blocks[index]?.getBoundingClientRect().top ??
        editable?.getBoundingClientRect().bottom ??
        0;
      return { index, top: line - element.getBoundingClientRect().top };
    };
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        cancelled = true;
        setFeedback(null);
      }
    };
    const trackSource = (event: Event) => {
      const target = event.target;
      const source =
        target instanceof Element
          ? target
          : target instanceof Node
            ? target.parentElement
            : null;
      answerDrag.current = !!source?.closest("[data-answer-body]");
    };
    // Pragmatic 在 window 捕获 drop；保留来源到 dragend，让 Slate 不再插入普通文本。
    const finish = () => {
      answerDrag.current = false;
    };
    window.addEventListener("keydown", cancel, true);
    window.addEventListener("dragstart", trackSource, true);
    window.addEventListener("dragend", finish, true);
    return combine(
      () => window.removeEventListener("keydown", cancel, true),
      () => {
        window.removeEventListener("dragstart", trackSource, true);
        window.removeEventListener("dragend", finish, true);
        finish();
      },
      monitorForTextSelection({
        canMonitor: ({ source }) =>
          !!source.target.parentElement?.closest("[data-answer-body]"),
        onDragStart: ({ source }) => {
          cancelled = false;
          dragged = identify(source.target, source.plain);
        },
        onDrag: ({ location }) => {
          if (cancelled) return;
          const bounds = element.getBoundingClientRect();
          const { clientX, clientY } = location.current.input;
          const inside =
            clientX >= bounds.left &&
            clientX <= bounds.right &&
            clientY >= bounds.top &&
            clientY <= bounds.bottom;
          setFeedback(
            !inside
              ? null
              : !dragged || disabled || busy.current
                ? "rejected"
                : insertion(clientY),
          );
        },
        onDrop: () => {
          dragged = null;
          setFeedback(null);
        },
      }),
      dropTargetForTextSelection({
        element,
        canDrop: ({ source }) =>
          !disabled &&
          !busy.current &&
          !cancelled &&
          !!(dragged ?? identify(source.target, source.plain)),
        getDropEffect: () => "copy",
        onDrop: ({ source, location }) => {
          const answer = dragged ?? identify(source.target, source.plain);
          if (
            cancelled ||
            disabled ||
            busy.current ||
            !answer ||
            !location.current.dropTargets.some(
              (target) => target.element === element,
            )
          )
            return;
          const position = insertion(location.current.input.clientY).index;
          busy.current = true;
          setFeedback(null);
          setAnnouncement(t("documents.excerpts.adding"));
          void answerExcerptApi
            .create({
              request_id: crypto.randomUUID(),
              session_id: answer.sessionId,
              message_id: answer.message.id,
              expected_content: answer.message.content,
              selection: answer.text,
            })
            .then((excerpt) => {
              insertExcerpt(editor, excerpt, position);
              setAnnouncement(t("documents.excerpts.added"));
            })
            .catch((error: unknown) => {
              setAnnouncement(
                error instanceof Error ? error.message : String(error),
              );
              editor.tf.focus();
            })
            .finally(() => {
              busy.current = false;
            });
        },
      }),
    );
  }, [disabled, documentId, editor, root, t]);
  return {
    feedback,
    announcement:
      unsupported && queue.data?.length
        ? t("documents.excerpts.rejected")
        : announcement,
    onDropCapture: (event: DragEvent) => {
      if (answerDrag.current) {
        event.preventDefault();
        return true;
      }
    },
  };
}
