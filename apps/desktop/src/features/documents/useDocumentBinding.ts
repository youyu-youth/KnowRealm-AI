import { useBoundInputStore } from "@/features/chat/boundInputStore";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import type { WorkspaceDocument } from "@/features/documents/api";

export function useDocumentBinding(document?: WorkspaceDocument) {
  const workspace = useWorkbench();
  if (!workspace?.sessionId || !document) return undefined;
  const sessionId = workspace.sessionId;
  return (nodeIds: string[] = []) => {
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
}
