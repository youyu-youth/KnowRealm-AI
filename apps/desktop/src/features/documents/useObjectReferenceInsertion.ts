import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type DragEvent,
} from "react";
import type { PlateEditor } from "platejs/react";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import {
  dropTargetForElements,
  monitorForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import {
  documentDropPosition,
  objectReferenceApi,
  objectReferenceSources,
  referenceBlockSources,
  type ObjectReference,
} from "@/features/documents/objectReferences";

export function useObjectReferenceInsertion(
  editor: PlateEditor,
  root: RefObject<HTMLDivElement | null>,
  disabled: boolean,
) {
  const { t } = useTranslation();
  const workspace = useWorkbench();
  const busy = useRef(false);
  const activeDrag = useRef(false);
  const [feedback, setFeedback] = useState<
    { index: number; top: number } | "rejected" | null
  >(null);
  const [announcement, setAnnouncement] = useState("");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const current = useRef({ disabled, sessionId: workspace?.sessionId });
  useLayoutEffect(() => {
    current.current = { disabled, sessionId: workspace?.sessionId };
  }, [disabled, workspace?.sessionId]);
  const insert = async (reference: ObjectReference, index?: number) => {
    if (current.current.disabled || busy.current) return;
    busy.current = true;
    const sessionId = current.current.sessionId;
    const at =
      index ??
      (editor.selection
        ? editor.selection.focus.path[0] + 1
        : editor.children.length);
    const anchor = editor.children[at]?.id;
    setAnnouncement(t("documents.references.adding"));
    try {
      const preview = await objectReferenceApi.preview(reference, sessionId);
      if (
        !mounted.current ||
        current.current.disabled ||
        current.current.sessionId !== sessionId
      )
        return;
      const position = anchor
        ? editor.children.findIndex((node) => node.id === anchor)
        : editor.children.length;
      if (position < 0)
        throw new Error(t("documents.references.positionChanged"));
      editor.tf.insertNodes(
        {
          id: crypto.randomUUID(),
          type: "object_reference",
          reference: preview.reference,
          children: [{ text: "" }],
        },
        { at: [position], select: true },
      );
      setAnnouncement(t("documents.references.added"));
    } catch (error) {
      if (mounted.current)
        setAnnouncement(error instanceof Error ? error.message : String(error));
    } finally {
      busy.current = false;
      if (mounted.current) editor.tf.focus();
    }
  };
  const insertRef = useRef(insert);
  useLayoutEffect(() => {
    insertRef.current = insert;
  });
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let cancelled = false;
    let finishTimer: ReturnType<typeof setTimeout> | undefined;
    let sourceElement: HTMLElement | null = null;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && activeDrag.current) {
        event.preventDefault();
        cancelled = true;
        setFeedback(null);
        if (element.contains(sourceElement)) {
          setAnnouncement(t("documents.references.cancelled"));
          sourceElement?.focus();
        }
      }
    };
    window.addEventListener("keydown", cancel, true);
    const known = (element: Element) =>
      objectReferenceSources.has(element) || referenceBlockSources.has(element);
    const insideEditor = (x: number, y: number) => {
      const bounds = element
        .querySelector("[data-slate-editor]")
        ?.getBoundingClientRect();
      return (
        !!bounds &&
        x >= bounds.left &&
        x <= bounds.right &&
        y >= bounds.top &&
        y <= bounds.bottom
      );
    };
    return combine(
      () => window.removeEventListener("keydown", cancel, true),
      () => {
        clearTimeout(finishTimer);
        activeDrag.current = false;
      },
      monitorForElements({
        canMonitor: ({ source }) => known(source.element),
        onDragStart: ({ source }) => {
          cancelled = false;
          activeDrag.current = true;
          sourceElement = source.element;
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
              : disabled || busy.current || !insideEditor(clientX, clientY)
                ? "rejected"
                : documentDropPosition(
                    element,
                    editor.children.length,
                    clientY,
                  ),
          );
        },
        onDrop: ({ location, source }) => {
          // Pragmatic 先于 Slate 处理 drop，保留标记至原生事件结束以阻止重复插入。
          finishTimer = setTimeout(() => {
            activeDrag.current = false;
          }, 0);
          setFeedback(null);
          if (
            element.contains(source.element) &&
            !location.current.dropTargets.some(
              (target) => target.data.type === "document-reference-target",
            )
          ) {
            if (!cancelled) setAnnouncement(t("documents.excerpts.rejected"));
            sourceElement?.focus();
          }
        },
      }),
      dropTargetForElements({
        element,
        getData: () => ({ type: "document-reference-target" }),
        canDrop: ({ source, input }) =>
          known(source.element) &&
          !disabled &&
          !busy.current &&
          !cancelled &&
          insideEditor(input.clientX, input.clientY),
        getDropEffect: ({ source }) =>
          referenceBlockSources.get(source.element)?.editor === editor
            ? "move"
            : "copy",
        onDrop: ({ source, location }) => {
          if (cancelled || disabled || busy.current) return;
          const index = documentDropPosition(
            element,
            editor.children.length,
            location.current.input.clientY,
          ).index;
          const block = referenceBlockSources.get(source.element);
          if (block?.editor === editor) {
            const path = editor.api.findPath(block.element);
            if (!path || path.length !== 1) return;
            const to = index > path[0] ? index - 1 : index;
            if (to !== path[0]) editor.tf.moveNodes({ at: path, to: [to] });
            editor.tf.focus();
            setAnnouncement(t("documents.references.moved"));
          } else {
            const reference = objectReferenceSources.get(source.element);
            if (reference) void insertRef.current(reference, index);
          }
        },
      }),
    );
  }, [disabled, editor, root, t]);
  return {
    insert,
    feedback,
    announcement,
    announce: setAnnouncement,
    onDropCapture: (event: DragEvent) => {
      if (activeDrag.current) {
        event.preventDefault();
        return true;
      }
    },
  };
}
