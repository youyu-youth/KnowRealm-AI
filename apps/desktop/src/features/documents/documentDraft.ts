import type { QueryClient } from "@tanstack/react-query";
import {
  documentApi,
  documentKey,
  documentListKey,
  documentHistoryKey,
  type DocumentContent,
} from "@/features/documents/api";
import {
  saveDurableDraft,
  type PendingEdit,
} from "@/features/workbench/useDurableDraft";

export type PendingDocument = PendingEdit<
  Awaited<ReturnType<typeof documentApi.get>>,
  DocumentContent
>;

export const pendingDocument = (client: QueryClient, id: string) =>
  client.getQueryData<PendingDocument | null>([...documentKey(id), "unsaved"]);

export function unsavedDocumentIds(client: QueryClient) {
  return client
    .getQueryCache()
    .findAll({ queryKey: ["workspace-document"] })
    .flatMap(({ queryKey }) =>
      queryKey.length === 3 &&
      queryKey[2] === "unsaved" &&
      typeof queryKey[1] === "string" &&
      pendingDocument(client, queryKey[1])
        ? [queryKey[1]]
        : [],
    );
}

export async function writeDocumentDraft(
  client: QueryClient,
  id: string,
  revision: number,
  content: DocumentContent,
) {
  const document = await documentApi.save(id, revision, content);
  void client.invalidateQueries({ queryKey: documentListKey });
  void client.invalidateQueries({ queryKey: documentHistoryKey(id) });
  void client.invalidateQueries({ queryKey: ["chat-workbench"] });
  return document;
}

export function saveDocumentDraft(client: QueryClient, id: string) {
  const pending = pendingDocument(client, id);
  return pending
    ? saveDurableDraft(
        client,
        documentKey(id),
        pending.payload,
        (revision, content) =>
          writeDocumentDraft(client, id, revision, content),
      )
    : Promise.resolve(true);
}
