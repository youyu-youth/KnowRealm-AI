import { type QueryClient } from "@tanstack/react-query";
import { useDurableDraft } from "@/features/workbench/useDurableDraft";
import { apiErrorMessage } from "@/services/http/apiErrorMessage";
import {
  planDraftApi,
  planDraftKey,
  type PlanDraft,
  type PlanDraftContent,
} from "@/features/workbench/planDraftApi";

type PendingEdit = {
  payload: PlanDraftContent;
  base: PlanDraft;
  error: string | null;
};

export async function savedDraftForInput(
  client: QueryClient,
  proposalId: string,
) {
  const cache = client.getMutationCache();
  await new Promise<void>((resolve) => {
    const check = () => {
      if (
        cache
          .getAll()
          .some(
            (m) =>
              m.options.scope?.id === `plan-draft:${proposalId}` &&
              m.state.status === "pending",
          )
      )
        return;
      unsubscribe();
      resolve();
    };
    const unsubscribe = cache.subscribe(check);
    check();
  });
  const key = planDraftKey(proposalId);
  const pending = client.getQueryData<PendingEdit | null>([...key, "unsaved"]);
  if (pending)
    throw new Error(
      pending.error ??
        apiErrorMessage("PLAN_DRAFT_REVISION_CONFLICT", "", undefined),
    );
  const result = await planDraftApi.get(proposalId);
  await client.cancelQueries({ queryKey: key, exact: true });
  if (client.getQueryData([...key, "unsaved"]))
    throw new Error(
      apiErrorMessage("PLAN_DRAFT_REVISION_CONFLICT", "", undefined),
    );
  client.setQueryData(key, result);
  return result;
}

export function usePlanDraft(proposalId: string) {
  return useDurableDraft<PlanDraft, PlanDraftContent>({
    key: planDraftKey(proposalId),
    scope: `plan-draft:${proposalId}`,
    read: () => planDraftApi.get(proposalId),
    write: (baseRevision, payload) =>
      planDraftApi.save(proposalId, { base_revision: baseRevision, payload }),
  });
}
