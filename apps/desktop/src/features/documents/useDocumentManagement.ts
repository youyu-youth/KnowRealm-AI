import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  documentApi,
  documentHistoryKey,
  documentKey,
  documentListKey,
  type DocumentManagement,
} from "@/features/documents/api";

export function useDocumentManagement() {
  const client = useQueryClient();
  const request = useRef<{ parameters: string; id: string } | null>(null);
  return useMutation({
    mutationFn: ({
      id,
      ...data
    }: Omit<DocumentManagement, "request_id"> & { id: string }) => {
      const parameters = JSON.stringify({ id, ...data });
      if (request.current?.parameters !== parameters)
        request.current = { parameters, id: crypto.randomUUID() };
      return documentApi.manage(id, {
        ...data,
        request_id: request.current.id,
      });
    },
    onSuccess: async (_, { id }) => {
      request.current = null;
      await Promise.all([
        client.invalidateQueries({ queryKey: documentKey(id), exact: true }),
        client.invalidateQueries({ queryKey: documentHistoryKey(id) }),
        client.invalidateQueries({ queryKey: documentListKey }),
        client.invalidateQueries({ queryKey: ["chat-workbench"] }),
      ]);
    },
  });
}
