import type { components } from "@knowrealm/api-types";
import { createContext } from "react";
import type { PlateEditor } from "platejs/react";
import type { TElement } from "platejs";
import { apiFetch } from "@/services/http/client";

export type ObjectReference = components["schemas"]["ObjectReference"];
export type ObjectReferencePreview =
  components["schemas"]["ObjectReferencePreview"];
export const ObjectReferenceAnnouncement = createContext<
  (message: string) => void
>(() => {});
export const objectReferenceSources = new WeakMap<Element, ObjectReference>();
export const referenceBlockSources = new WeakMap<
  Element,
  { editor: PlateEditor; element: TElement }
>();
export const objectReferenceKey = (
  reference: ObjectReference,
  sessionId?: string,
) =>
  [
    "document-object-reference",
    sessionId,
    reference.kind,
    reference.object_id,
  ] as const;

export const objectReferenceApi = {
  list: (query: string, sessionId?: string) => {
    const params = new URLSearchParams({ query });
    if (sessionId) params.set("session_id", sessionId);
    return apiFetch<components["schemas"]["ObjectReferenceList"]>(
      `/api/workspace-documents/object-references?${params}`,
    );
  },
  preview: (reference: ObjectReference, sessionId?: string) => {
    const params = new URLSearchParams();
    if (sessionId) params.set("session_id", sessionId);
    return apiFetch<ObjectReferencePreview>(
      `/api/workspace-documents/object-references/${reference.kind}/${reference.object_id}?${params}`,
    );
  },
};

export function documentDropPosition(
  element: HTMLElement,
  count: number,
  y: number,
) {
  const editable = element.querySelector("[data-slate-editor]");
  const blocks = Array.from(editable?.children ?? []);
  let index = blocks.findIndex((block) => {
    const bounds = block.getBoundingClientRect();
    return y < (bounds.top + bounds.bottom) / 2;
  });
  if (index < 0) index = count;
  const line =
    blocks[index]?.getBoundingClientRect().top ??
    editable?.getBoundingClientRect().bottom ??
    0;
  return { index, top: line - element.getBoundingClientRect().top };
}
