import { create } from "zustand";
import type { components } from "@knowrealm/api-types";
import type { chatApi } from "@/features/chat/api/chatSessions";

export type BoundInput = components["schemas"]["BoundInputRequest"];
export type PreparedInput = {
  input: BoundInput;
  proposalId?: string;
  documentBody?: unknown;
  targetTitle?: string;
  persistent: boolean;
  materialTitles?: Record<string, string>;
};
type PendingSubmission = {
  body: Parameters<typeof chatApi.submitTurn>[1];
  binding: PreparedInput | undefined;
};

export const useBoundInputStore = create<{
  sessions: Record<string, PreparedInput | undefined>;
  set: (sessionId: string, value: PreparedInput | undefined) => void;
  pending: Record<string, PendingSubmission | undefined>;
  setPending: (sessionId: string, value: PendingSubmission | undefined) => void;
}>((set) => ({
  sessions: {},
  pending: {},
  setPending: (sessionId, value) =>
    set((state) => ({ pending: { ...state.pending, [sessionId]: value } })),
  set: (sessionId, value) =>
    set((state) => ({ sessions: { ...state.sessions, [sessionId]: value } })),
}));
