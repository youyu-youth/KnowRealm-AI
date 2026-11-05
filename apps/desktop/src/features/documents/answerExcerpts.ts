import type { components } from "@knowrealm/api-types";
import type { QueryClient } from "@tanstack/react-query";
import type { ChatMessage } from "@/features/chat/api/types";
import { apiFetch } from "@/services/http/client";

export type AnswerExcerpt = components["schemas"]["AnswerExcerptOut"];
export type AnswerExcerptRequest = components["schemas"]["AnswerExcerptCreate"];
export type AnswerSource = components["schemas"]["AnswerSourceOut"];
export type AnswerNavigation = {
  message?: string;
  returnDocument?: string;
  returnSession?: string;
  openDocument?: string;
};
export const answerSourceElements = new WeakMap<
  Element,
  { message: ChatMessage; sessionId: string }
>();
export const excerptInsertionKey = (id: string) =>
  ["document-excerpt-insertion", id] as const;

export const answerExcerptApi = {
  create: (data: AnswerExcerptRequest) =>
    apiFetch<AnswerExcerpt>("/api/workspace-documents/answer-excerpts", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  source: (id: string) =>
    apiFetch<AnswerSource>(
      `/api/workspace-documents/answer-excerpts/${id}/source`,
    ),
};

export function selectedAnswerText(root: Element | null) {
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (
    !root.contains(range.startContainer) ||
    !root.contains(range.endContainer)
  )
    return null;
  const text = selection.toString();
  return text.trim() ? text : null;
}

export function queueAnswerExcerpt(
  client: QueryClient,
  documentId: string,
  excerpt: AnswerExcerpt,
) {
  client.setQueryData<AnswerExcerpt[]>(
    excerptInsertionKey(documentId),
    (current) => [...(current ?? []), excerpt],
  );
}
