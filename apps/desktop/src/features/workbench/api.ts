import { useQuery } from "@tanstack/react-query";
import type { components } from "@knowrealm/api-types";
import { apiFetch } from "@/services/http/client";

export type WorkbenchItem = components["schemas"]["WorkbenchItemOut"];
export const workbenchKey = (sessionId: string) =>
  ["chat-workbench", sessionId] as const;
export const itemKey = (item: Pick<WorkbenchItem, "kind" | "id">) =>
  `${item.kind}:${item.id}`;

export const workbenchQuery = (sessionId: string) => ({
  queryKey: workbenchKey(sessionId),
  queryFn: () =>
    apiFetch<components["schemas"]["WorkbenchOut"]>(
      `/api/chat-sessions/${sessionId}/workbench`,
    ),
});

export function useWorkbenchItems(sessionId: string) {
  return useQuery({
    ...workbenchQuery(sessionId),
    staleTime: 0,
    refetchInterval: 3000,
  });
}
