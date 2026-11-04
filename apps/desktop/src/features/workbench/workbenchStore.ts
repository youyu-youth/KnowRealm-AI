import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";

const key = z
  .string()
  .regex(/^(goal|plan|proposal|run|generation|document):[a-zA-Z0-9_-]{1,64}$/);
const layoutSchema = z.object({
  open: z.boolean(),
  keys: z.array(key),
  focused: key.nullable(),
  collapsed: z.array(key),
  scroll: z.number().finite().min(0),
  positions: z.record(key, z.number().finite().min(0)).default({}),
  directory: z.boolean(),
  tools: z.boolean(),
  compare: z.boolean(),
  chatWidth: z.number().finite().min(18).max(48),
  directoryWidth: z.number().finite().min(10).max(20),
  toolsWidth: z.number().finite().min(14).max(26),
});
export type WorkbenchLayout = z.infer<typeof layoutSchema>;
export const defaultLayout: WorkbenchLayout = {
  open: false,
  keys: [],
  focused: null,
  collapsed: [],
  scroll: 0,
  positions: {},
  directory: true,
  tools: true,
  compare: false,
  chatWidth: 28,
  directoryWidth: 12,
  toolsWidth: 18,
};

export const useWorkbenchStore = create<{
  sessions: Record<string, WorkbenchLayout>;
  update: (sessionId: string, patch: Partial<WorkbenchLayout>) => void;
}>()(
  persist(
    (set) => ({
      sessions: {},
      update: (sessionId, patch) =>
        set((state) => ({
          sessions: {
            ...state.sessions,
            [sessionId]: {
              ...(state.sessions[sessionId] ?? defaultLayout),
              ...patch,
            },
          },
        })),
    }),
    {
      name: "knowrealm-chat-workbench-v1",
      partialize: (state) => ({ sessions: state.sessions }),
      merge: (saved, current) => {
        const parsed = z
          .object({ sessions: z.record(layoutSchema) })
          .safeParse(saved);
        return parsed.success
          ? { ...current, sessions: parsed.data.sessions }
          : current;
      },
    },
  ),
);
