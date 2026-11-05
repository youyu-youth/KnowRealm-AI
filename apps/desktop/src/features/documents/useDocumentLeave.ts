import { createContext, useContext } from "react";

export type ConfirmDocumentLeave = (documentIds?: string[]) => Promise<boolean>;

export const DocumentLeaveContext = createContext<ConfirmDocumentLeave>(
  async () => true,
);

export const useDocumentLeave = () => useContext(DocumentLeaveContext);
