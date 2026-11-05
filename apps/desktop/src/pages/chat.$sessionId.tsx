import { createFileRoute } from "@tanstack/react-router";
import { ChatSessionRoute } from "@/features/chat/ChatSessionRoute";

export const Route = createFileRoute("/chat/$sessionId")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    prompt?: string;
    message?: string;
    returnDocument?: string;
    returnSession?: string;
    openDocument?: string;
  } => ({
    prompt:
      typeof search.prompt === "string" && search.prompt.length <= 8_000
        ? search.prompt
        : undefined,
    message: typeof search.message === "string" ? search.message : undefined,
    returnDocument:
      typeof search.returnDocument === "string"
        ? search.returnDocument
        : undefined,
    returnSession:
      typeof search.returnSession === "string"
        ? search.returnSession
        : undefined,
    openDocument:
      typeof search.openDocument === "string" ? search.openDocument : undefined,
  }),
  component: ChatSessionRoute,
});
