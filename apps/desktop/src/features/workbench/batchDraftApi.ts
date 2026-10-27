import type { components } from "@knowrealm/api-types";
import { libraryKeys } from "@/features/library/api/keys";
import { apiFetch } from "@/services/http/client";

export type BatchDraft = components["schemas"]["BatchDraftOut"];
export type BatchContent = components["schemas"]["BatchPlanPayload"];
export type BatchItem = components["schemas"]["BatchPlanItemPayload"];
export const batchDraftKey = (id: string) =>
  [...libraryKeys.all, "batch-draft", id] as const;
const path = (id: string) => `/api/proposals/${id}/batch-draft`;

export const batchDraftApi = {
  get: (id: string) => apiFetch<BatchDraft>(path(id)),
  save: (id: string, baseRevision: number, payload: BatchContent) =>
    apiFetch<BatchDraft>(path(id), {
      method: "PUT",
      body: JSON.stringify(
        {
          base_revision: baseRevision,
          items: payload.items,
        } satisfies components["schemas"]["BatchDraftSave"],
        (_key, value: unknown) => (value === null ? undefined : value),
      ),
    }),
};
