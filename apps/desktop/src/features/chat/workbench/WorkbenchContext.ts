import { createContext, useContext } from "react";
import type { WorkbenchItem } from "@/features/chat/workbench/api";

export const WorkbenchContext = createContext<{
  items: WorkbenchItem[];
  openItem: (key: string) => void;
  sendMessage: (text: string) => void;
  canSend: boolean;
  registerSend: (send: ((text: string) => void) | null) => () => void;
} | null>(null);

export const useWorkbench = () => useContext(WorkbenchContext);
