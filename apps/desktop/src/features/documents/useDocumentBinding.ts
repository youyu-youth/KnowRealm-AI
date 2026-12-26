import { useBoundInputStore } from "@/features/chat/boundInputStore";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import type {
  DocumentContent,
  DocumentTextRange,
  WorkspaceDocument,
} from "@/features/documents/api";

export function useDocumentBinding(
  document?: WorkspaceDocument,
  content?: DocumentContent,
) {
  const workspace = useWorkbench();
  if (!workspace?.sessionId || !document) return undefined;
  const sessionId = workspace.sessionId;
  const bindRead = (nodeIds: string[] = []) => {
    const previous = useBoundInputStore.getState().sessions[sessionId];
    useBoundInputStore.getState().set(sessionId, {
      ...previous,
      persistent: previous?.persistent ?? false,
      input: {
        ...previous?.input,
        documents: [
          {
            document_id: document.id,
            revision: document.revision,
            node_ids: nodeIds,
            start: 0,
          },
        ],
      },
      materialTitles: {
        ...previous?.materialTitles,
        [document.id]: document.title,
      },
    });
  };
  const bindEdit = (ranges: DocumentTextRange[] = []) => {
    const previous = useBoundInputStore.getState().sessions[sessionId];
    useBoundInputStore.getState().set(sessionId, {
      ...previous,
      proposalId: undefined,
      documentBody: ranges.length ? content?.body : undefined,
      persistent: false,
      targetTitle: document.title,
      input: {
        ...previous?.input,
        target: null,
        document_target: {
          document_id: document.id,
          revision: document.revision,
          ranges,
        },
      },
    });
  };
  return {
    bindRead,
    bindEdit: workspace.agentId === "knowledge" ? undefined : bindEdit,
  };
}
