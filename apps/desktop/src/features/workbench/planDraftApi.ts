import type { components } from "@knowrealm/api-types";
import { apiFetch } from "@/services/http/client";
import { libraryKeys } from "@/features/library/api/keys";

export type PlanDraft = components["schemas"]["PlanDraftOut"];
export type PlanDraftContent = components["schemas"]["PlanDraftContent"];
export type PlanDraftChange = components["schemas"]["PlanDraftChangeOut"];
export type DraftApproval = Pick<
  components["schemas"]["ProposalConfirmBody"],
  "draft_id" | "draft_revision"
>;
export const planDraftKey = (id: string) =>
  [...libraryKeys.all, "plan-draft", id] as const;
export const planDraftChangeKey = (id: string, sessionId: string) =>
  [...libraryKeys.all, "plan-draft-change", sessionId, id] as const;
const path = (id: string) => `/api/proposals/${id}/plan-draft`;

export const planDraftApi = {
  change: (id: string, sessionId: string) =>
    apiFetch<PlanDraftChange>(
      `/api/chat-sessions/${sessionId}/workbench/plan-draft-changes/${id}`,
    ),
  references: (id: string, q: string) =>
    apiFetch<components["schemas"]["PlanDraftReferences"]>(
      path(id) + "/references?q=" + encodeURIComponent(q),
    ),
  get: (id: string, revision?: number) =>
    apiFetch<PlanDraft>(
      path(id) + (revision === undefined ? "" : `/revisions/${revision}`),
    ),
  save: (id: string, body: components["schemas"]["PlanDraftSave"]) =>
    apiFetch<PlanDraft>(path(id), {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  restore: (id: string, body: components["schemas"]["PlanDraftRestore"]) =>
    apiFetch<PlanDraft>(path(id) + "/restore", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  confirm: (id: string, approval: DraftApproval) =>
    apiFetch<components["schemas"]["AgentProposalOut"]>(
      `/api/proposals/${id}/confirm`,
      { method: "POST", body: JSON.stringify(approval) },
    ),
};
