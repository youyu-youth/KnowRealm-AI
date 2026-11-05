import { createFileRoute } from "@tanstack/react-router";
import { DocumentEditor } from "@/features/documents/DocumentEditor";
import { DocumentLibrary } from "@/features/documents/DocumentLibrary";

export const Route = createFileRoute("/documents/$documentId")({
  component: DocumentPage,
});

export function DocumentPage() {
  const { documentId } = Route.useParams();
  return (
    <main className="bg-paper h-full min-w-0 overflow-y-auto">
      <div className="p-3">
        <DocumentLibrary />
      </div>
      <DocumentEditor documentId={documentId} />
    </main>
  );
}
