import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import {
  dropTargetForExternal,
  monitorForExternal,
} from "@atlaskit/pragmatic-drag-and-drop/external/adapter";
import { containsFiles } from "@atlaskit/pragmatic-drag-and-drop/utils/contains-files";
import { getFiles } from "@atlaskit/pragmatic-drag-and-drop/utils/get-files";
import { preventUnhandled } from "@atlaskit/pragmatic-drag-and-drop/prevent-unhandled";
import type { PlateEditor } from "platejs/react";
import { opaqueMarkdownType } from "@/features/documents/documentNodes";
import { documentDropPosition } from "@/features/documents/objectReferences";
import {
  fileExtension,
  isCaptureFile,
} from "@/features/document-import/captureFileTypes";

const markdownAccept = ".md,.markdown";
const markdownExtensions = new Set(markdownAccept.split(","));
const maxDraftBytes = 2_000_000;
const maxDraftBlocks = 10_000;

export { markdownAccept };

export function useDocumentFiles(
  editor: PlateEditor,
  root: RefObject<HTMLDivElement | null>,
  readOnly: boolean,
  enabled: boolean,
) {
  const { t } = useTranslation();
  const [feedback, setFeedback] = useState<
    ReturnType<typeof documentDropPosition> | "rejected" | null
  >(null);
  const [announcement, setAnnouncement] = useState("");
  const [captureFiles, setCaptureFiles] = useState<File[] | null>(null);
  const reading = useRef(false);
  const canInsert = () =>
    !readOnly && !reading.current && !captureFiles && !editor.api.isComposing();

  async function importFiles(files: File[], index?: number) {
    if (files.length === 0) return;
    if (!canInsert()) {
      setAnnouncement(t("documents.files.rejected"));
      return;
    }
    if (
      !files.every((file) => markdownExtensions.has(fileExtension(file.name)))
    ) {
      if (
        index !== undefined &&
        files.every(
          (file) =>
            isCaptureFile(file) &&
            !markdownExtensions.has(fileExtension(file.name)),
        )
      ) {
        setAnnouncement("");
        setCaptureFiles(files);
      } else {
        setAnnouncement(t("documents.files.unsupportedFiles"));
      }
      return;
    }
    if (files.reduce((size, file) => size + file.size, 0) > maxDraftBytes) {
      setAnnouncement(t("documents.files.tooLarge"));
      return;
    }

    const target = root.current;
    const priorFocus = document.activeElement;
    const at =
      index ??
      (editor.selection
        ? editor.selection.focus.path[0] + 1
        : editor.children.length);
    const base = editor.children;
    reading.current = true;
    setAnnouncement("");
    try {
      const { importDocumentMarkdown } =
        await import("@/features/documents/documentMarkdown");
      const decoder = new TextDecoder("utf-8", { fatal: true });
      const nodes = (
        await Promise.all(
          files.map(async (file) =>
            importDocumentMarkdown(
              editor,
              decoder.decode(await file.arrayBuffer()),
            ),
          ),
        )
      ).flat();
      if (root.current !== target || !target?.isConnected) return;
      if (
        !target.querySelector("[data-slate-editor]") ||
        editor.api.isReadOnly() ||
        editor.api.isComposing() ||
        editor.children !== base
      ) {
        setAnnouncement(t("documents.files.positionChanged"));
        return;
      }
      if (!nodes.length) {
        setAnnouncement(t("documents.files.empty"));
        return;
      }
      const combined = [...base, ...nodes];
      // The save boundary includes one space after every JSON separator.
      let spaces = 0;
      const serialized = JSON.stringify(combined, (_key, value: unknown) => {
        if (Array.isArray(value)) spaces += Math.max(0, value.length - 1);
        else if (value && typeof value === "object") {
          const fields = Object.values(value).filter(
            (field) => field !== undefined,
          ).length;
          spaces += Math.max(0, fields * 2 - 1);
        }
        return value;
      });
      if (
        combined.length > maxDraftBlocks ||
        new TextEncoder().encode(serialized).length + spaces > maxDraftBytes
      ) {
        setAnnouncement(t("documents.files.tooLarge"));
        return;
      }
      editor.tf.withNewBatch(() =>
        editor.tf.insertNodes(nodes, { at: [at], select: true }),
      );
      if (
        document.activeElement === priorFocus ||
        target.contains(document.activeElement)
      )
        editor.tf.focus();
      setAnnouncement(
        t(
          nodes.some((node) => node.type === opaqueMarkdownType)
            ? "documents.files.importedWithOpaque"
            : "documents.files.imported",
        ),
      );
    } catch {
      if (root.current === target)
        setAnnouncement(t("documents.files.readFailed"));
    } finally {
      reading.current = false;
    }
  }
  const canDrop = useEffectEvent(canInsert);
  const onFileDrop = useEffectEvent((files: File[], index: number) => {
    if (files.length) void importFiles(files, index);
    else setAnnouncement(t("documents.files.unsupportedFiles"));
  });

  useEffect(() => {
    const element = root.current;
    if (!enabled || !element) return;
    let active = false;
    let wasOver = false;
    let cancelled = false;
    let rejected = false;
    const inside = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return !!hit && element.contains(hit) ? hit : null;
    };
    const isEditable = (x: number, y: number) => {
      const hit = inside(x, y);
      return (
        !!hit?.closest("[data-slate-editor]") &&
        !hit.closest(
          'a[href], button, input, textarea, select, [contenteditable="false"]',
        )
      );
    };
    const cancel = (event: KeyboardEvent) => {
      if (!active || !wasOver || event.key !== "Escape" || event.isComposing)
        return;
      event.preventDefault();
      cancelled = true;
      setFeedback(null);
      setAnnouncement(t("documents.files.cancelled"));
    };
    window.addEventListener("keydown", cancel, true);
    return combine(
      () => window.removeEventListener("keydown", cancel, true),
      monitorForExternal({
        canMonitor: containsFiles,
        onDragStart: () => {
          active = true;
          wasOver = false;
          cancelled = false;
          rejected = false;
          preventUnhandled.start();
        },
        onDrag: ({ location }) => {
          if (cancelled) return;
          const { clientX, clientY } = location.current.input;
          const hit = inside(clientX, clientY);
          if (hit) wasOver = true;
          rejected = !!hit && (!canDrop() || !isEditable(clientX, clientY));
          setFeedback(
            !hit
              ? null
              : rejected
                ? "rejected"
                : documentDropPosition(
                    element,
                    editor.children.length,
                    clientY,
                  ),
          );
        },
        onDrop: ({ source, location }) => {
          active = false;
          setFeedback(null);
          if (
            cancelled ||
            location.current.dropTargets.some(
              (target) => target.element === element,
            )
          )
            return;
          const { clientX, clientY } = location.current.input;
          if (
            rejected ||
            (inside(clientX, clientY) &&
              (!canDrop() || !isEditable(clientX, clientY)))
          )
            setAnnouncement(t("documents.files.rejected"));
          else if (wasOver && !getFiles({ source }).length)
            setAnnouncement(t("documents.files.cancelled"));
        },
      }),
      dropTargetForExternal({
        element,
        canDrop: ({ source, input }) =>
          containsFiles({ source }) &&
          !cancelled &&
          canDrop() &&
          isEditable(input.clientX, input.clientY),
        onDrop: ({ source, location }) => {
          const { clientX, clientY } = location.current.input;
          if (cancelled || !isEditable(clientX, clientY)) return;
          const index = documentDropPosition(
            element,
            editor.children.length,
            clientY,
          ).index;
          onFileDrop(getFiles({ source }), index);
        },
      }),
    );
  }, [editor, enabled, root, t]);

  return {
    announcement,
    feedback,
    importFiles,
    captureFiles,
    openCapture: () => {
      if (canInsert()) setCaptureFiles([]);
    },
    closeCapture: () => setCaptureFiles(null),
  };
}
