import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useReducer } from "react";

export type PendingEdit<D, P> = {
  payload: P;
  base: D;
  error: string | null;
  saving?: boolean;
};

export function discardDurableDraft(
  client: QueryClient,
  key: readonly unknown[],
) {
  client.setQueryData([...key, "unsaved"], null);
}

export async function saveDurableDraft<
  D extends { revision: number; payload: P },
  P,
>(
  client: QueryClient,
  key: readonly unknown[],
  payload: P,
  write: (baseRevision: number, payload: P) => Promise<D>,
) {
  const editingKey = [...key, "unsaved"];
  const pending = client.getQueryData<PendingEdit<D, P> | null>(editingKey);
  if (!pending) return true;
  if (pending.saving) return false;
  client.setQueryData(editingKey, { ...pending, error: null, saving: true });
  try {
    await client.cancelQueries({ queryKey: key, exact: true });
    const result = await write(pending.base.revision, payload);
    // 切换返回可能在保存期间重新读取，写入新修订前取消这些查询。
    await client.cancelQueries({ queryKey: key, exact: true });
    client.setQueryData(key, result);
    client.setQueryData<PendingEdit<D, P> | null>(editingKey, (latest) => {
      if (!latest) return null;
      return JSON.stringify(latest.payload) === JSON.stringify(payload)
        ? null
        : { ...latest, base: result, saving: false };
    });
  } catch (error) {
    client.setQueryData<PendingEdit<D, P> | null>(editingKey, (latest) =>
      latest
        ? {
            ...latest,
            saving: false,
            error: error instanceof Error ? error.message : String(error),
          }
        : null,
    );
  }
  return !client.getQueryData(editingKey);
}

export function useDurableDraft<D extends { revision: number; payload: P }, P>({
  key,
  scope,
  read,
  write,
  autoSave = true,
}: {
  key: readonly unknown[];
  scope: string;
  read: () => Promise<D>;
  write: (baseRevision: number, payload: P) => Promise<D>;
  autoSave?: boolean;
}) {
  const client = useQueryClient();
  const editingKey = [...key, "unsaved"] as const;
  // 本地输入立即重绘，内容始终从共享缓存读取，避免两个视图各保留一份旧输入。
  const [, renderInput] = useReducer((version: number) => version + 1, 0);
  const saved = useQuery({
    queryKey: key,
    queryFn: read,
    staleTime: 0,
  });
  // 只保留当前进程的未保存输入，跨视图失败重试；不落本地业务副本、不表示已保存。
  useQuery<PendingEdit<D, P> | null>({
    queryKey: editingKey,
    queryFn: () => null,
    initialData: null,
    enabled: false,
    gcTime: Infinity,
    notifyOnChangeProps: ["data"],
  });
  const save = useMutation({
    mutationKey: key,
    scope: { id: scope },
    mutationFn: async (payload: P) => {
      const pending = client.getQueryData<PendingEdit<D, P> | null>(editingKey);
      if (!pending || pending.error) return false;
      return saveDurableDraft(client, key, payload, write);
    },
  });
  const change = (payload: P) => {
    const pending = client.getQueryData<PendingEdit<D, P> | null>(editingKey);
    const base = pending?.base ?? saved.data;
    if (!base) return;
    if (
      !autoSave &&
      !pending?.saving &&
      JSON.stringify(payload) === JSON.stringify(base.payload)
    ) {
      discardDurableDraft(client, key);
      renderInput();
      return;
    }
    client.setQueryData<PendingEdit<D, P>>(editingKey, {
      ...pending,
      payload,
      base,
      error: pending?.error ?? null,
    });
    renderInput();
    if (autoSave && !pending?.error) save.mutate(payload);
  };
  const saveNow = async () => {
    const pending = client.getQueryData<PendingEdit<D, P> | null>(editingKey);
    if (!pending) return true;
    if (pending.saving) return false;
    client.setQueryData(editingKey, { ...pending, error: null });
    return save.mutateAsync(pending.payload);
  };
  const retry = () => {
    const pending = client.getQueryData<PendingEdit<D, P> | null>(editingKey);
    if (!pending) return;
    client.setQueryData(editingKey, { ...pending, error: null });
    save.mutate(pending.payload);
  };
  const reload = async () => {
    const before = client.getQueryData<PendingEdit<D, P> | null>(editingKey);
    const result = await saved.refetch();
    if (result.isSuccess && client.getQueryData(editingKey) === before) {
      client.setQueryData(editingKey, null);
    }
  };
  return {
    saved,
    pending: client.getQueryData<PendingEdit<D, P> | null>(editingKey),
    payload:
      client.getQueryData<PendingEdit<D, P> | null>(editingKey)?.payload ??
      saved.data?.payload,
    change,
    saveNow,
    discard: () => discardDurableDraft(client, key),
    isSaving: !!client.getQueryData<PendingEdit<D, P> | null>(editingKey)
      ?.saving,
    retry,
    reload,
  };
}
