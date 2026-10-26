import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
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
  const client = useQueryClient();
  const key = planDraftKey(proposalId);
  const editingKey = [...key, "unsaved"] as const;
  const [input, setInput] = useState<PlanDraftContent | null>(null);
  const saved = useQuery({
    queryKey: key,
    queryFn: () => planDraftApi.get(proposalId),
    staleTime: 0,
  });
  // 只保留当前进程的未保存输入，跨视图失败重试；不落本地业务副本、不表示已保存。
  const editing = useQuery<PendingEdit | null>({
    queryKey: editingKey,
    initialData: null,
    enabled: false,
    gcTime: Infinity,
  });
  const save = useMutation({
    mutationKey: key,
    scope: { id: `plan-draft:${proposalId}` },
    mutationFn: async (payload: PlanDraftContent) => {
      const pending = client.getQueryData<PendingEdit | null>(editingKey);
      if (!pending || pending.error) return;
      try {
        await client.cancelQueries({ queryKey: key, exact: true });
        const result = await planDraftApi.save(proposalId, {
          base_revision: pending.base.revision,
          payload,
        });
        // 切换返回可能在保存期间重新读取，写入新修订前取消这些查询。
        await client.cancelQueries({ queryKey: key, exact: true });
        client.setQueryData(key, result);
        client.setQueryData<PendingEdit | null>(editingKey, (latest) => {
          if (!latest) return null;
          return JSON.stringify(latest.payload) === JSON.stringify(payload)
            ? null
            : { ...latest, base: result };
        });
        setInput((latest) =>
          JSON.stringify(latest) === JSON.stringify(payload) ? null : latest,
        );
      } catch (error) {
        client.setQueryData<PendingEdit | null>(editingKey, (latest) =>
          latest
            ? {
                ...latest,
                error: error instanceof Error ? error.message : String(error),
              }
            : null,
        );
      }
    },
  });
  const change = (payload: PlanDraftContent) => {
    const pending = client.getQueryData<PendingEdit | null>(editingKey);
    const base = pending?.base ?? saved.data;
    if (!base) return;
    setInput(payload);
    client.setQueryData<PendingEdit>(editingKey, {
      payload,
      base,
      error: null,
    });
    save.mutate(payload);
  };
  const retry = () => {
    const pending = client.getQueryData<PendingEdit | null>(editingKey);
    if (!pending) return;
    client.setQueryData(editingKey, { ...pending, error: null });
    save.mutate(pending.payload);
  };
  const reload = async () => {
    const before = client.getQueryData<PendingEdit | null>(editingKey);
    const result = await saved.refetch();
    if (result.isSuccess && client.getQueryData(editingKey) === before) {
      client.setQueryData(editingKey, null);
      setInput(null);
    }
  };
  return {
    saved,
    pending: client.getQueryData<PendingEdit | null>(editingKey),
    payload: input ?? editing.data?.payload ?? saved.data?.payload,
    change,
    retry,
    reload,
  };
}
