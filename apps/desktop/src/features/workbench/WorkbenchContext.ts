import { createContext, useContext } from "react";
import type { WorkbenchItem } from "@/features/workbench/api";

export const WorkbenchContext = createContext<{
  sessionId?: string;
  agentId?: "general" | "knowledge";
  items: WorkbenchItem[];
  focusedItem?: WorkbenchItem;
  openItem: (key: string) => void;
  rememberPosition?: (key: string) => void;
  sendMessage: (text: string) => void;
  canSend: boolean;
  registerSend: (send: ((text: string) => void) | null) => () => void;
} | null>(null);

export const useWorkbench = () => useContext(WorkbenchContext);
