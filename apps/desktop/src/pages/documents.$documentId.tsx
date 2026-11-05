import { createFileRoute } from "@tanstack/react-router";
import { DocumentEditor } from "@/features/documents/DocumentEditor";
import { DocumentLibrary } from "@/features/documents/DocumentLibrary";
import { useLayoutEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { documentKey, type WorkspaceDocument } from "@/features/documents/api";
import { documentScrollPositions } from "@/features/documents/DocumentIdContext";

export const Route = createFileRoute("/documents/$documentId")({
  component: DocumentPage,
});

export function DocumentPage() {
  const { documentId } = Route.useParams();
  const surface = useRef<HTMLElement>(null);
  const document = useQuery<WorkspaceDocument>({
    queryKey: documentKey(documentId),
    enabled: false,
  });
  useLayoutEffect(() => {
    if (surface.current && document.data?.id === documentId)
      surface.current.scrollTop = documentScrollPositions.get(documentId) ?? 0;
  }, [documentId, document.data?.id]);
  return (
    <main
      ref={surface}
      className="bg-paper h-full min-w-0 overflow-y-auto"
      onScroll={(event) =>
        documentScrollPositions.set(documentId, event.currentTarget.scrollTop)
      }
    >
      <div className="p-3">
        <DocumentLibrary />
      </div>
      <DocumentEditor documentId={documentId} />
    </main>
  );
}
