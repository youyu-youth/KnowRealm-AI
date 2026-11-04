import type { components } from "@knowrealm/api-types";
import { apiFetch } from "@/services/http/client";

export type WorkspaceDocument = components["schemas"]["WorkspaceDocumentOut"];
export type DocumentContent = Pick<
  WorkspaceDocument,
  "title" | "body" | "format_version"
>;
type CreateDocument = components["schemas"]["WorkspaceDocumentCreate"];
export const documentKey = (id: string) => ["workspace-document", id] as const;

const withPayload = (doc: WorkspaceDocument) => ({
  ...doc,
  payload: {
    title: doc.title,
    body: doc.body,
    format_version: doc.format_version,
  },
});

export const documentApi = {
  create: (data: CreateDocument) =>
    apiFetch<WorkspaceDocument>("/api/workspace-documents", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  get: async (id: string) =>
    withPayload(
      await apiFetch<WorkspaceDocument>(`/api/workspace-documents/${id}`),
    ),
  save: async (id: string, revision: number, payload: DocumentContent) =>
    withPayload(
      await apiFetch<WorkspaceDocument>(`/api/workspace-documents/${id}`, {
        method: "PUT",
        body: JSON.stringify({ base_revision: revision, ...payload }),
      }),
    ),
};
