import { createContext } from "react";
import type { PlateEditor } from "platejs/react";

export const DocumentIdContext = createContext<string | undefined>(undefined);
export const documentScrollPositions = new Map<string, number>();
export const documentSelections = new Map<
  string,
  NonNullable<PlateEditor["selection"]>
>();
