import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from "@/components/ui/empty";
import { ChatWorkbench } from "@/features/workbench/ChatWorkbench";
import { chatApi } from "@/features/chat/api/chatSessions";
import { chatKeys } from "@/features/chat/api/keys";
import type { ChatCitation, ChatMessage } from "@/features/chat/api/types";
import { ChatContextPanel } from "@/features/chat/ChatContextPanel";
import { ChatConversationView } from "@/features/chat/ChatConversationView";
import { ChatSessionSidebar } from "@/features/chat/ChatSessionSidebar";
import { useChatUiStore } from "@/features/chat/chatUiStore";
import { NewChatButton } from "@/features/chat/NewChatButton";
import { deriveTurnMemory } from "@/features/chat/turnMemory";
import { settingsKeys } from "@/features/settings/api/keys";
import { settingsApi } from "@/features/settings/api/settings";
import { ApiError } from "@/services/http/client";
import { DocumentLibrary } from "@/features/documents/DocumentLibrary";
import type { AnswerNavigation } from "@/features/documents/answerExcerpts";

type ChatWorkspaceProps = {
  sessionId?: string;
  initialPrompt?: string;
  sourceNavigation?: AnswerNavigation;
};

/** AI 对话三栏工作区：对话记录 | 对话 | 上下文面板。 */
export function ChatWorkspace({
  sessionId,
  initialPrompt,
  sourceNavigation,
}: ChatWorkspaceProps) {
  const { t } = useTranslation();
  const sessions = useQuery({
    queryKey: chatKeys.list(),
    queryFn: () => chatApi.list(),
  });
  const detail = useQuery({
    queryKey: chatKeys.detail(sessionId ?? ""),
    queryFn: () => chatApi.get(sessionId ?? ""),
    enabled: sessionId !== undefined,
  });
  const messages = useQuery({
    queryKey: chatKeys.messages(sessionId ?? ""),
    queryFn: () => chatApi.getMessages(sessionId ?? ""),
    enabled: sessionId !== undefined,
    refetchInterval: (query) =>
      query.state.data?.some((message) =>
        message.response_processes?.some(
          (process) => process.status === "RUNNING",
        ),
      )
        ? 2000
        : false,
  });
  const provider = useQuery({
    queryKey: settingsKeys.llmProvider,
    queryFn: () => settingsApi.getLlmProvider(),
  });
  const providerReady =
    provider.data?.provider != null && provider.data.provider.has_api_key;

  const citations = collectCitations(messages.data ?? []);
  // 右栏「本轮 AI 记忆」：live done 载荷优先，缺省从历史轮次载荷恢复（规格 §15）。
  const liveTurnMemory = useChatUiStore((state) => state.turnMemory);
  const turnMemory =
    sessionId !== undefined && liveTurnMemory?.sessionId === sessionId
      ? liveTurnMemory
      : sessionId !== undefined
        ? deriveTurnMemory(messages.data ?? [], sessionId)
        : null;

  const conversation = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {sessionId === undefined ? (
        <ChatWelcome hasSessions={(sessions.data?.length ?? 0) > 0} />
      ) : detail.isPending ? (
        <p
          role="status"
          className="text-body text-muted-foreground flex items-center gap-2 px-6 py-8"
        >
          <Spinner aria-hidden="true" />
          {t("chat.loading")}
        </p>
      ) : detail.isError ? (
        detail.error instanceof ApiError && detail.error.status === 404 ? (
          <div className="px-6 py-8">
            <Empty className="border-border items-start rounded-none border-t p-0 pt-8 text-start">
              <EmptyHeader className="items-start text-start">
                <h2 className="text-section font-section text-ink">
                  {t("chat.notFoundTitle")}
                </h2>
                <EmptyDescription className="max-w-reading text-body text-start">
                  {t("chat.notFoundDescription")}
                </EmptyDescription>
              </EmptyHeader>
              <Link
                to="/chat"
                className="text-body text-primary hover:text-primary-hover focus-visible:ring-ring/40 rounded-sm focus-visible:ring-3"
              >
                {t("chat.backToList")}
              </Link>
            </Empty>
          </div>
        ) : (
          <div role="alert" className="px-6 py-8">
            <h2 className="text-section font-section text-ink">
              {t("chat.errorTitle")}
            </h2>
            <p className="max-w-reading text-body text-muted-foreground mt-2">
              {detail.error.message}
            </p>
            <Button
              variant="outline"
              className="mt-5"
              onClick={() => void detail.refetch()}
            >
              {t("chat.retry")}
            </Button>
          </div>
        )
      ) : (
        <ChatConversationView
          sourceNavigation={sourceNavigation}
          aiAvailable={providerReady}
          agentId={detail.data.agent_id}
          key={sessionId}
          sessionId={sessionId}
          mode={detail.data.mode}
          title={detail.data.title ?? t("chat.untitled")}
          hasCustomTitle={detail.data.title !== null}
          updatedAt={detail.data.updated_at}
          scope={detail.data.scope}
          courseId={detail.data.course_id ?? null}
          recordId={detail.data.record_id ?? null}
          recordDeleted={detail.data.record_deleted}
          courseDeleted={detail.data.course_deleted}
          libraryItemDeleted={detail.data.library_item_deleted}
          messages={messages}
          initialPrompt={initialPrompt}
        />
      )}
    </div>
  );
  const tools =
    sessionId !== undefined ? (
      <ChatContextPanel
        embedded
        agentId={detail.data?.agent_id ?? "general"}
        sessionId={sessionId}
        scope={detail.data?.scope ?? "FREE"}
        recordId={detail.data?.record_id ?? null}
        courseId={detail.data?.course_id ?? null}
        recordDeleted={detail.data?.record_deleted ?? false}
        courseDeleted={detail.data?.course_deleted ?? false}
        libraryItemDeleted={detail.data?.library_item_deleted ?? false}
        citations={citations}
        turnMemory={turnMemory}
      />
    ) : null;
  return (
    <section className="flex h-full min-h-0 min-w-0">
      <div className="flex min-h-0 shrink-0">
        <ChatSessionSidebar sessions={sessions} activeSessionId={sessionId} />
      </div>
      {sessionId !== undefined && detail.isSuccess ? (
        <ChatWorkbench
          key={sessionId}
          sessionId={sessionId}
          agentId={detail.data.agent_id}
          tools={tools}
          sourceNavigation={sourceNavigation}
        >
          {conversation}
        </ChatWorkbench>
      ) : (
        conversation
      )}
    </section>
  );
}

/** 右栏「来源引用」聚合当前对话的全部引用，按角标编号去重（后出现的回答优先）。 */
function collectCitations(messages: ChatMessage[]): ChatCitation[] {
  const byIndex = new Map<number, ChatCitation>();
  for (const message of messages) {
    if (message.role !== "ASSISTANT") continue;
    for (const citation of message.citations ?? []) {
      byIndex.set(citation.index, citation);
    }
  }
  return [...byIndex.values()].sort((left, right) => left.index - right.index);
}

function ChatWelcome({ hasSessions }: { hasSessions: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="relative flex h-full items-center justify-center overflow-y-auto px-6 py-8">
      <div className="absolute top-3 right-4">
        <DocumentLibrary />
      </div>
      {hasSessions ? (
        <div className="text-center">
          <p className="text-section font-section text-ink">
            {t("chat.selectSessionTitle")}
          </p>
          <p className="text-body text-muted-foreground mt-2">
            {t("chat.selectSessionDescription")}
          </p>
          <div className="mt-5">
            <NewChatButton />
          </div>
        </div>
      ) : (
        <Empty className="border-border max-w-reading items-start rounded-none border-t p-0 pt-8 text-start">
          <EmptyHeader className="items-start text-start">
            <EmptyMedia className="justify-start">
              <Bot
                aria-hidden="true"
                className="text-muted-foreground size-8"
              />
            </EmptyMedia>
            <h2 className="text-section font-section text-ink">
              {t("chat.emptyTitle")}
            </h2>
            <EmptyDescription className="max-w-reading text-body text-start">
              {t("chat.emptyDescription")}
            </EmptyDescription>
          </EmptyHeader>
          <div className="w-full items-start">
            <NewChatButton labelKey="chat.emptyAction" variant="outline" />
          </div>
        </Empty>
      )}
    </div>
  );
}
