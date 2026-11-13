import type { components } from "@knowrealm/api-types";
import { apiFetch, apiFetchNoContent } from "@/services/http/client";

export type WorkspaceDocument = components["schemas"]["WorkspaceDocumentOut"];
export type DocumentTextRange = components["schemas"]["DocumentTextRange"];
export const documentChangeTypes = new Set([
  "OP_DOCUMENT_UPDATE",
  "OP_DOCUMENT_APPEND",
  "OP_DOCUMENT_REWRITE",
]);
export type DocumentContent = Pick<
  WorkspaceDocument,
  "title" | "body" | "format_version"
>;
type CreateDocument = components["schemas"]["WorkspaceDocumentCreate"];
export const documentKey = (id: string) => ["workspace-document", id] as const;
export type DocumentManagement = components["schemas"]["DocumentManagement"];
export type DocumentSummary = components["schemas"]["DocumentSummary"];
export const documentListKey = ["workspace-documents"] as const;
export const documentHistoryKey = (id: string) =>
  ["workspace-document-history", id] as const;
export const documentChangeKey = (sessionId: string) =>
  ["document-change", sessionId] as const;
export const documentDigestSourcesKey = (id: string) =>
  [...documentKey(id), "digest-sources"] as const;

const withPayload = (doc: WorkspaceDocument) => ({
  ...doc,
  payload: {
    title: doc.title,
    body: doc.body,
    format_version: doc.format_version,
  },
});

export const documentApi = {
  digestSources: (id: string) =>
    apiFetch<components["schemas"]["DocumentDigestSources"][]>(
      `/api/workspace-documents/${id}/digest-sources`,
    ),
  markEditing: (id: string, revision: number) =>
    apiFetchNoContent(
      `/api/chat-sessions/workbench/documents/${id}/revisions/${revision}/editing`,
      {
        method: "POST",
      },
    ),
  change: (sessionId: string, proposalId: string) =>
    apiFetch<components["schemas"]["DocumentChangeOut"]>(
      `/api/chat-sessions/${sessionId}/workbench/document-changes/${proposalId}`,
    ),
  list: (
    scope: "CURRENT" | "ALL" | "DELETED",
    query: string,
    sessionId?: string,
    offset = 0,
  ) => {
    const params = new URLSearchParams({
      scope,
      query,
      offset: String(offset),
    });
    if (sessionId) params.set("session_id", sessionId);
    return apiFetch<components["schemas"]["DocumentListOut"]>(
      `/api/workspace-documents?${params}`,
    );
  },
  history: (id: string, offset = 0) =>
    apiFetch<components["schemas"]["DocumentHistorySummary"][]>(
      `/api/workspace-documents/${id}/history?offset=${offset}`,
    ),
  revision: (id: string, revision: number) =>
    apiFetch<WorkspaceDocument>(
      `/api/workspace-documents/${id}/revisions/${revision}`,
    ),
  manage: (id: string, data: DocumentManagement) =>
    apiFetch<components["schemas"]["DocumentManagementResult"]>(
      `/api/workspace-documents/${id}/manage`,
      { method: "POST", body: JSON.stringify(data) },
    ),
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
