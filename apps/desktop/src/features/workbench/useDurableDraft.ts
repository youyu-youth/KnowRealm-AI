import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

type PendingEdit<D, P> = { payload: P; base: D; error: string | null };

export function useDurableDraft<D extends { revision: number; payload: P }, P>({
  key,
  scope,
  read,
  write,
}: {
  key: readonly unknown[];
  scope: string;
  read: () => Promise<D>;
  write: (baseRevision: number, payload: P) => Promise<D>;
}) {
  const client = useQueryClient();
  const editingKey = [...key, "unsaved"] as const;
  const [input, setInput] = useState<P | null>(null);
  const saved = useQuery({
    queryKey: key,
    queryFn: read,
    staleTime: 0,
  });
  // 只保留当前进程的未保存输入，跨视图失败重试；不落本地业务副本、不表示已保存。
  const editing = useQuery<PendingEdit<D, P> | null>({
    queryKey: editingKey,
    initialData: null,
    enabled: false,
    gcTime: Infinity,
  });
  const save = useMutation({
    mutationKey: key,
    scope: { id: scope },
    mutationFn: async (payload: P) => {
      const pending = client.getQueryData<PendingEdit<D, P> | null>(editingKey);
      if (!pending || pending.error) return;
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
            : { ...latest, base: result };
        });
        setInput((latest) =>
          JSON.stringify(latest) === JSON.stringify(payload) ? null : latest,
        );
      } catch (error) {
        client.setQueryData<PendingEdit<D, P> | null>(editingKey, (latest) =>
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
  const change = (payload: P) => {
    const pending = client.getQueryData<PendingEdit<D, P> | null>(editingKey);
    const base = pending?.base ?? saved.data;
    if (!base) return;
    setInput(payload);
    client.setQueryData<PendingEdit<D, P>>(editingKey, {
      payload,
      base,
      error: null,
    });
    save.mutate(payload);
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
      setInput(null);
    }
  };
  return {
    saved,
    pending: client.getQueryData<PendingEdit<D, P> | null>(editingKey),
    payload: input ?? editing.data?.payload ?? saved.data?.payload,
    change,
    retry,
    reload,
  };
}
