import { create } from "zustand";
import type { components } from "@knowrealm/api-types";

export type BoundInput = components["schemas"]["BoundInputRequest"];
export type PreparedInput = {
  input: BoundInput;
  proposalId?: string;
  targetTitle?: string;
  persistent: boolean;
  materialTitles?: Record<string, string>;
};

export const useBoundInputStore = create<{
  sessions: Record<string, PreparedInput | undefined>;
  set: (sessionId: string, value: PreparedInput | undefined) => void;
}>((set) => ({
  sessions: {},
  set: (sessionId, value) =>
    set((state) => ({ sessions: { ...state.sessions, [sessionId]: value } })),
}));
