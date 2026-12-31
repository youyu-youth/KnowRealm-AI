import { ChatPlanSummaries } from "@/features/workbench/ChatPlanSummaries";
import { ConversationDigestTask } from "@/features/chat/ConversationDigestTask";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, BookmarkPlus, RotateCcw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type {
  ChatMessage,
  ChatResponseProcess as Process,
} from "@/features/chat/api/types";
import { ChatMarkdown } from "@/features/chat/ChatMarkdown";
import { StreamingAnswer } from "@/features/chat/StreamingAnswer";
import {
  planDraftStreamingView,
  stripPlanDraftBlocks,
} from "@/features/chat/planDraftJson";
import { SaveKnowledgePointDialog } from "@/features/chat/SaveKnowledgePointDialog";
import { ChatResponseProcess } from "@/features/chat/ChatResponseProcess";
import { ChatTurnPartialOutput } from "@/features/chat/ChatTurnPartialOutput";
import { ChatTurnRevisions } from "@/features/chat/ChatTurnRevisions";
import { Link } from "@tanstack/react-router";
import { AnswerExcerptButton } from "@/features/documents/AnswerExcerptButton";
import {
  answerSourceElements,
  type AnswerNavigation,
} from "@/features/documents/answerExcerpts";

type ChatMessageListProps = {
  messages: ChatMessage[];
  streamingText: string | null;
  responseProcess?: Process | null;
  isStreaming: boolean;
  streamError: string | null;
  onRetry: (content: string) => void;
  /** 建议卡已承担空会话引导时置 false，避免重复文案。 */
  showEmptyHint?: boolean;
  /** 对话转知识点（对话转学习资产 V1）：保存对话框所需的会话标识。 */
  sessionId: string;
  /** RECORD 会话的挂载记录，作为保存目标默认值；其它范围为空。 */
  defaultRecordId: string | null;
  sourceNavigation?: AnswerNavigation;
};

const messageTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
});

/** 会向上移动滚动位置的按键：按下即视为用户滚动意图（不抢阅读位置）。 */
const SCROLL_UP_KEYS = new Set(["ArrowUp", "PageUp", "Home"]);

/** 计划草案 JSON 折叠块（工单 02 真机验收兜底）：正文整体即草案 JSON 时
 * （模型未输出中文复述），以摘要行 + 可展开原始数据呈现并引导重新发起。 */
function PlanDraftJsonBlock({
  raw,
  itemCount,
}: {
  raw: string;
  itemCount: number;
}) {
  const { t } = useTranslation();
  return (
    <div className="bg-surface-subtle flex flex-col gap-1.5 rounded-md px-3 py-2">
      <p className="text-label text-ink">
        {t("chat.planDraftJson.summary", { count: itemCount })}
      </p>
      <p className="text-label text-muted-foreground">
        {t("chat.planDraftJson.hint")}
      </p>
      <details>
        <summary className="text-label text-muted-foreground cursor-pointer">
          {t("chat.planDraftJson.expand")}
        </summary>
        <pre className="text-label text-ink-muted mt-1.5 overflow-x-auto break-all whitespace-pre-wrap">
          {raw}
        </pre>
      </details>
    </div>
  );
}

export function ChatMessageList({
  messages,
  streamingText,
  responseProcess = null,
  isStreaming,
  streamError,
  onRetry,
  showEmptyHint = true,
  sessionId,
  defaultRecordId,
  sourceNavigation: search,
}: ChatMessageListProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const locatedMessage = useRef<string | undefined>(undefined);
  const followRef = useRef(true);
  // 用户滚动意图：滚轮 / 触摸 / 滚动键 / 滚动条按下才置位，回到最新后清零。
  // 钉底回执与布局位移（内容增高、收缩夹紧 scrollTop）都不置位。
  const userScrollRef = useRef(false);
  const readingProcessRef = useRef(false);
  const [showJump, setShowJump] = useState(false);
  const [saveTarget, setSaveTarget] = useState<ChatMessage | null>(null);
  // SYSTEM 是会话创建时的角色快照，仅喂给模型，不渲染给用户。
  const visible = messages.filter(
    (message) => message.role !== "SYSTEM" && !message.is_digest_confirmation,
  );
  const lastVisible = visible[visible.length - 1];
  const interrupted =
    lastVisible !== undefined &&
    lastVisible.role === "USER" &&
    !lastVisible.turn?.is_digest &&
    !isStreaming &&
    streamingText === null;

  // 跟随底部盯内容高度而非消息数 / 流式文本：切回会话后代码高亮、过程卡
  // 工具条目、终态轮次部分输出都会异步增高，只有高度变化能全覆盖。容器本身
  // 也要盯：列表下方出现确认卡 / 输入区变高会压矮可视区，钉底需随之更新。
  useEffect(() => {
    const content = contentRef.current;
    const container = scrollRef.current;
    if (content === null) return;
    const observer = new ResizeObserver(() => {
      const target = scrollRef.current;
      if (target && followRef.current && !readingProcessRef.current) {
        target.scrollTop = target.scrollHeight;
      }
    });
    observer.observe(content);
    if (container !== null) observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const allProcesses = visible.flatMap(
    (message) => message.response_processes ?? [],
  );
  const currentProcess =
    responseProcess &&
    allProcesses.find((process) => process.id === responseProcess.id);
  // REST 已有终态后优先用持久化事实；接收期间使用流快照。
  const liveProcess =
    currentProcess &&
    currentProcess.status !== "RUNNING" &&
    responseProcess?.history_saved !== false
      ? currentProcess
      : responseProcess;

  useEffect(() => {
    if (!search?.message) {
      locatedMessage.current = undefined;
      return;
    }
    if (locatedMessage.current === search.message) return;
    const message = Array.from(
      contentRef.current?.querySelectorAll<HTMLElement>(
        "[data-chat-message-id]",
      ) ?? [],
    ).find((element) => element.dataset.chatMessageId === search.message);
    if (!message) return;
    locatedMessage.current = search.message;
    followRef.current = false;
    userScrollRef.current = true;
    message.scrollIntoView?.({ block: "center" });
    message.focus({ preventScroll: true });
  }, [search?.message, messages]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {search?.returnDocument ? (
        <Link
          to={
            search.returnSession ? "/chat/$sessionId" : "/documents/$documentId"
          }
          params={
            search.returnSession
              ? { sessionId: search.returnSession }
              : { documentId: search.returnDocument }
          }
          search={
            search.returnSession ? { openDocument: search.returnDocument } : {}
          }
          className="text-primary text-label px-4 py-2 underline underline-offset-4"
        >
          {t("documents.excerpts.return")}
        </Link>
      ) : null}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto"
        aria-label={t("chat.process.conversation")}
        onScroll={(event) => {
          const element = event.currentTarget;
          const distance =
            element.scrollHeight - element.scrollTop - element.clientHeight;
          if (distance <= 80) {
            // 已在底部（含用户手动滚回）：恢复跟随。
            followRef.current = true;
            userScrollRef.current = false;
            setShowJump(false);
            return;
          }
          // 只有用户滚动意图才关闭跟随：钉底回执在下一帧派发，期间内容可能已
          // 大幅增高或收缩夹紧 scrollTop（流式批量 token、完成时一次性落全量
          // 正文、切回会话注入快照正文），此刻 distance 是假差值，据此关闭会
          // 让 ResizeObserver 永不再钉底、视图停在半空。
          if (!userScrollRef.current) return;
          followRef.current = false;
          setShowJump(true);
        }}
        onWheel={() => {
          userScrollRef.current = true;
        }}
        onTouchMove={() => {
          userScrollRef.current = true;
        }}
        onKeyDown={(event) => {
          if (SCROLL_UP_KEYS.has(event.key)) userScrollRef.current = true;
        }}
        onPointerDown={(event) => {
          // 滚动条拖动没有独立的滚动信号：按下时指针落在滚动条槽内即算意图。
          const element = event.currentTarget;
          const rect = element.getBoundingClientRect();
          if (event.clientX > rect.left + element.clientWidth) {
            userScrollRef.current = true;
          }
        }}
        onClickCapture={(event) => {
          const target = event.target;
          if (
            target instanceof Element &&
            target.closest('[data-slot="collapsible"]')
          ) {
            readingProcessRef.current = true;
            followRef.current = false;
            setShowJump(true);
          }
        }}
      >
        <div ref={contentRef}>
          <ChatPlanSummaries />
          {visible.length === 0 && streamingText === null ? (
            showEmptyHint ? (
              <p className="text-body text-muted-foreground py-8 text-center">
                {t("chat.emptyConversation")}
              </p>
            ) : null
          ) : (
            <ul className="flex flex-col gap-5 py-4">
              {visible.map((message) =>
                message.turn?.is_digest ? (
                  <li key={message.id}>
                    <ConversationDigestTask
                      turn={message.turn}
                      sessionId={sessionId}
                    />
                  </li>
                ) : message.role === "USER" ? (
                  <li
                    key={message.id}
                    data-chat-message-id={message.id}
                    tabIndex={-1}
                    className="flex min-w-0 flex-col gap-1"
                  >
                    <div className="flex flex-col items-end gap-1">
                      <p className="bg-primary text-primary-foreground text-body-dense max-w-[85%] rounded-2xl rounded-ee-md px-4 py-2.5 leading-relaxed break-words whitespace-pre-wrap">
                        {message.content}
                      </p>
                      <time
                        dateTime={message.created_at}
                        className="text-label text-muted-foreground px-1"
                      >
                        {messageTimeFormatter.format(
                          new Date(message.created_at),
                        )}
                      </time>
                      {message.turn ? (
                        <Link
                          to="/chat-context/$sessionId"
                          params={{ sessionId }}
                          search={{ turn: message.turn.id }}
                          className="text-label text-muted-foreground underline underline-offset-2"
                        >
                          {t("chat.bound.inspect")}
                        </Link>
                      ) : null}
                    </div>
                    {(() => {
                      const processes = [...(message.response_processes ?? [])];
                      if (liveProcess?.user_message_id === message.id) {
                        const index = processes.findIndex(
                          (process) => process.id === liveProcess.id,
                        );
                        if (index >= 0) processes[index] = liveProcess;
                        else processes.push(liveProcess);
                      }
                      return processes.map((process) => (
                        <ChatResponseProcess
                          key={process.id}
                          process={process}
                        />
                      ));
                    })()}
                    {/* 终态轮次的部分输出（规格 §5/§15）：按轮次引用恢复已持久化正文。 */}
                    <ChatTurnPartialOutput turn={message.turn} />
                    <ChatTurnRevisions revisions={message.turn?.revisions} />
                  </li>
                ) : (
                  <li
                    key={message.id}
                    data-answer-message-id={message.id}
                    data-chat-message-id={message.id}
                    tabIndex={-1}
                    className="flex min-w-0 flex-col gap-3"
                  >
                    <div
                      data-answer-body
                      ref={(element) => {
                        if (element)
                          answerSourceElements.set(element, {
                            message,
                            sessionId,
                          });
                      }}
                    >
                      {(() => {
                        const stripped = stripPlanDraftBlocks(message.content);
                        if (stripped !== null && stripped.rest !== "") {
                          // 草案 JSON（任意位置）+ 中文复述：移除 JSON 段只渲染中文。
                          return (
                            <ChatMarkdown
                              content={stripped.rest}
                              citations={message.citations}
                            />
                          );
                        }
                        if (stripped !== null) {
                          return (
                            <PlanDraftJsonBlock
                              raw={stripped.blocks[0].json}
                              itemCount={stripped.blocks.reduce(
                                (total, block) => total + block.itemCount,
                                0,
                              )}
                            />
                          );
                        }
                        return (
                          <ChatMarkdown
                            content={message.content}
                            citations={message.citations}
                          />
                        );
                      })()}
                    </div>
                    <ChatPlanSummaries messageId={message.id} />
                    {/* 对话转知识点（对话转学习资产 V1）：messages 里的回答均已落库，可直接保存。 */}
                    <div className="flex flex-wrap items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground hover:text-ink h-auto w-fit cursor-pointer gap-1.5 px-2 py-1"
                        onClick={() => setSaveTarget(message)}
                      >
                        <BookmarkPlus
                          data-icon="inline-start"
                          aria-hidden="true"
                          className="size-3.5"
                        />
                        {t("chat.saveKp.action")}
                      </Button>
                      <AnswerExcerptButton
                        message={message}
                        sessionId={sessionId}
                      />
                    </div>
                  </li>
                ),
              )}
              {streamingText !== null &&
              !visible.some(
                (message) => message.id === liveProcess?.assistant_message_id,
              ) ? (
                <li className="flex min-w-0 flex-col gap-3">
                  {liveProcess &&
                  !visible.some(
                    (message) => message.id === liveProcess.user_message_id,
                  ) ? (
                    <ChatResponseProcess
                      key={liveProcess.id}
                      process={liveProcess}
                    />
                  ) : null}
                  {streamingText ? (
                    (() => {
                      const view = planDraftStreamingView(streamingText);
                      return view.kind === "pending" ? (
                        <p
                          role="status"
                          className="text-body text-muted-foreground animate-pulse"
                        >
                          {t("chat.planDraftJson.streaming")}
                        </p>
                      ) : (
                        <StreamingAnswer
                          key={sessionId}
                          content={view.text}
                          isStreaming={isStreaming}
                        />
                      );
                    })()
                  ) : !liveProcess ? (
                    <p
                      role="status"
                      className="text-body text-muted-foreground"
                    >
                      {t("chat.streamingStatus")}
                    </p>
                  ) : null}
                </li>
              ) : null}
            </ul>
          )}

          {streamError !== null ? (
            <Alert variant="destructive" className="mt-2">
              <AlertDescription>{streamError}</AlertDescription>
            </Alert>
          ) : null}

          {interrupted ? (
            <div className="border-border-subtle mt-4 flex flex-col gap-2 border-t pt-4">
              <p className="text-label text-muted-foreground">
                {t("chat.interruptedDescription")}
              </p>
              <div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onRetry(lastVisible.content)}
                >
                  <RotateCcw data-icon="inline-start" aria-hidden="true" />
                  {t("chat.retryAnswer")}
                </Button>
              </div>
            </div>
          ) : null}
          <SaveKnowledgePointDialog
            message={saveTarget}
            onClose={() => setSaveTarget(null)}
            sessionId={sessionId}
            defaultRecordId={defaultRecordId}
          />
        </div>
      </div>
      {showJump ? (
        <Button
          variant="outline"
          size="sm"
          className="absolute right-4 bottom-4 cursor-pointer max-md:right-1 max-md:bottom-1 max-md:size-6 max-md:p-0"
          onClick={() => {
            readingProcessRef.current = false;
            followRef.current = true;
            setShowJump(false);
            const container = scrollRef.current;
            if (container) container.scrollTop = container.scrollHeight;
          }}
        >
          <ArrowDown data-icon="inline-start" aria-hidden="true" />
          <span className="max-md:sr-only">
            {t("chat.process.jumpToLatest")}
          </span>
        </Button>
      ) : null}
    </div>
  );
}
