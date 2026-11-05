import { useBlocker } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { unsavedDocumentIds } from "@/features/documents/documentDraft";
import { useDocumentLeave } from "@/features/documents/useDocumentLeave";

export function DocumentNavigationGuard() {
  const client = useQueryClient();
  const confirmDocumentLeave = useDocumentLeave();
  useBlocker({
    shouldBlockFn: async ({ current, next }) =>
      current.pathname !== next.pathname && !(await confirmDocumentLeave()),
    enableBeforeUnload: () => unsavedDocumentIds(client).length > 0,
  });
  return null;
}
