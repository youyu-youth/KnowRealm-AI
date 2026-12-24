import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  BookOpen,
  BookOpenText,
  Code2,
  FileText,
  Globe,
  GraduationCap,
  Layers,
  Lightbulb,
  Library,
  List,
  Plus,
} from "lucide-react";
import { AppTooltip } from "@/components/common/AppTooltip";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkbenchOutline } from "@/features/workbench/WorkbenchOutline";
import { chatApi } from "@/features/chat/api/chatSessions";
import { chatKeys } from "@/features/chat/api/keys";
import type { ChatCitation, ChatSession } from "@/features/chat/api/types";
import { ChatAuthModeSection } from "@/features/chat/ChatAuthModeSection";
import type { ChatTurnMemory } from "@/features/chat/chatUiStore";
import { ChatCitationList } from "@/features/chat/ChatCitationList";
import { ChatMemoryUsedSection } from "@/features/chat/ChatMemoryUsedSection";
import { ChatCitationsDialog } from "@/features/chat/ChatCitationsDialog";
import {
  CHAT_DEMO_TOOL_IDS,
  selectWebSearchEnabled,
  useChatUiStore,
  type ChatToolId,
} from "@/features/chat/chatUiStore";
import { useCourseNames } from "@/features/chat/useCourseNames";
import { useWebSearchAvailability } from "@/features/chat/useWebSearchAvailability";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";
import { itemTitle } from "@/features/workbench/itemLabels";

const TOOL_ICONS: Record<ChatToolId, typeof Globe> = {
  webSearch: Globe,
  knowledgeBase: BookOpenText,
  codeRun: Code2,
  documentParse: FileText,
};

const toolSwitchClass =
  "data-checked:bg-chat-accent data-unchecked:bg-border-strong dark:data-unchecked:bg-border-strong h-4! w-7! [&_[data-slot=switch-thumb]]:size-3! [&_[data-slot=switch-thumb]]:data-checked:translate-x-3.5!";

/** 右栏来源引用仅预览前 4 条，超出部分收进「查看全部」弹窗。 */
const CITATION_PREVIEW_COUNT = 4;

type ChatContextPanelProps = {
  embedded?: boolean;
  agentId: ChatSession["agent_id"];
  sessionId: string;
  scope: ChatSession["scope"];
  recordId: string | null;
  courseId: string | null;
  recordDeleted: boolean;
  courseDeleted: boolean;
  libraryItemDeleted: boolean;
  citations: ChatCitation[];
  /** 当轮展示态（历史恢复入口，规格 §15）；缺省由分区回落到本客户端内存态。 */
  turnMemory?: ChatTurnMemory | null;
};

/**
 * 右栏上下文面板：当前挂载内容（真实，按 scope 展示）、来源引用（真实，含 web 外链）
 * 与工具状态。联网搜索开关已接真（按会话记忆、发消息携带标志），其余三个为图 1 示意开关。
 */
export function ChatContextPanel({
  embedded = false,
  agentId,
  sessionId,
  scope,
  recordId,
  courseId,
  recordDeleted,
  courseDeleted,
  libraryItemDeleted,
  citations,
  turnMemory,
}: ChatContextPanelProps) {
  const { t } = useTranslation();
  const focusedItem = useWorkbench()?.focusedItem;
  const knowledge = agentId === "knowledge";
  const tools = useChatUiStore((state) => state.tools);
  const toggleTool = useChatUiStore((state) => state.toggleTool);
  const mountedScope = scope !== "FREE";
  const webSearchOn = useChatUiStore((state) =>
    selectWebSearchEnabled(state, sessionId, mountedScope),
  );
  const setWebSearchEnabled = useChatUiStore(
    (state) => state.setWebSearchEnabled,
  );
  const webSearchAvailable = useWebSearchAvailability();
  const courseNames = useCourseNames();
  const [citationsOpen, setCitationsOpen] = useState(false);
  const hasMoreCitations = citations.length > CITATION_PREVIEW_COUNT;
  // 挂载记录标题与范围记录数共用可挂载记录列表缓存；课程 / 全部范围也消费计数。
  const recordOptions = useQuery({
    queryKey: chatKeys.recordOptions(),
    queryFn: () => chatApi.recordOptions(),
    enabled: scope !== "FREE",
  });
  const recordTitle =
    recordId === null
      ? null
      : (recordOptions.data?.find((record) => record.id === recordId)?.title ??
        null);
  const scopeRecordCount =
    scope === "COURSE"
      ? recordOptions.data?.filter((record) => record.course_id === courseId)
          .length
      : recordOptions.data?.length;

  const documentId =
    embedded && focusedItem?.kind === "document" ? focusedItem.id : null;
  const panel = (
    <aside
      className={
        embedded
          ? "bg-surface-raised [&>section]:border-border-subtle flex h-full min-w-0 flex-col overflow-y-auto overscroll-contain px-4 pb-4 [&>section]:border-b [&>section]:px-0 [&>section]:py-4"
          : "border-border-subtle max-data:hidden flex w-80 shrink-0 flex-col overflow-y-auto border-l"
      }
      aria-label={t("chat.context.label")}
    >
      {embedded && !documentId ? (
        <header className="border-border-subtle bg-surface-raised sticky top-0 z-10 -mx-4 shrink-0 border-b px-4 py-3 select-none">
          <div className="text-ink-strong flex items-center gap-2 text-sm font-semibold">
            <Layers aria-hidden="true" className="size-4" />
            {t("chat.context.label")}
          </div>
        </header>
      ) : null}
      {embedded && focusedItem && !documentId ? (
        <div className="text-label text-muted-foreground border-border-subtle flex flex-col gap-1 border-b py-4">
          <span>{t("chat.workbench.selectedItem")}</span>
          <span className="text-ink-strong font-course-display max-w-full text-base font-semibold wrap-break-word">
            {itemTitle(focusedItem, t)}
          </span>
        </div>
      ) : null}
      <section className="px-5 pt-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-section font-section text-ink-strong">
            {t("chat.context.title")}
          </h2>
          {recordId !== null ? (
            <Link
              to="/records/$recordId"
              params={{ recordId }}
              search={{ tab: "transcript" }}
              className="text-label text-chat-accent hover:underline"
            >
              {t("chat.context.manage")}
            </Link>
          ) : null}
        </div>
        {scope === "FREE" ? (
          <p className="text-label text-muted-foreground mt-2 leading-relaxed">
            {t("chat.context.free")}
          </p>
        ) : scope === "RECORD" ? (
          <div className="border-border-subtle bg-surface-subtle mt-3 flex items-start gap-3 rounded-lg border p-3">
            <span className="bg-surface-raised flex size-8 shrink-0 items-center justify-center rounded-md">
              <FileText className="text-ink-muted size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p
                className="text-body-dense text-ink truncate font-medium"
                title={recordTitle ?? undefined}
              >
                {recordTitle ?? t("chat.context.recordFallback")}
              </p>
              <p className="text-label text-muted-foreground mt-0.5">
                {recordDeleted
                  ? t("chat.recordDeleted")
                  : t("chat.citation.recordTag")}
              </p>
            </div>
          </div>
        ) : (
          <div className="border-border-subtle bg-surface-subtle mt-3 flex items-start gap-3 rounded-lg border p-3">
            <span className="bg-surface-raised flex size-8 shrink-0 items-center justify-center rounded-md">
              {scope === "COURSE" ? (
                <GraduationCap
                  className="text-ink-muted size-4"
                  aria-hidden="true"
                />
              ) : scope === "LIBRARY_ITEM" ? (
                <BookOpen
                  className="text-ink-muted size-4"
                  aria-hidden="true"
                />
              ) : (
                <Library className="text-ink-muted size-4" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p
                className="text-body-dense text-ink truncate font-medium"
                title={
                  scope === "COURSE"
                    ? (courseNames.get(courseId ?? "") ?? undefined)
                    : undefined
                }
              >
                {scope === "COURSE"
                  ? (courseNames.get(courseId ?? "") ?? t("chat.scope.course"))
                  : scope === "LIBRARY_ITEM"
                    ? t("chat.scope.libraryItem")
                    : t("chat.scope.all")}
              </p>
              <p className="text-label text-muted-foreground mt-0.5">
                {scope === "LIBRARY_ITEM"
                  ? libraryItemDeleted
                    ? t("chat.libraryItemDeleted")
                    : t("chat.context.libraryItemScope")
                  : courseDeleted
                    ? t("chat.courseDeleted")
                    : t("chat.context.scopeRecords", {
                        count: scopeRecordCount ?? 0,
                      })}
              </p>
            </div>
          </div>
        )}
        {!embedded ? (
          <Button
            variant="ghost"
            size="sm"
            disabled
            className="text-muted-foreground mt-2 w-full justify-start"
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            {t("chat.context.addMore")}
          </Button>
        ) : null}
      </section>

      {/* 本轮 AI 记忆（工单 06）：输入侧信息与挂载上下文相邻，先于引用产出。 */}
      <ChatMemoryUsedSection sessionId={sessionId} memory={turnMemory} />

      {/* 会话授权档位（通用 Agent 工单 02）：临时切换仅本会话生效，重启回落
          全局默认；切换先写审计。 */}
      {knowledge ? (
        <p className="text-label text-muted-foreground px-3 py-1">
          {t("chat.agents.readOnly")}
        </p>
      ) : (
        <ChatAuthModeSection sessionId={sessionId} />
      )}

      <section
        className={documentId && citations.length ? "order-first" : "px-5 pt-6"}
      >
        <h2 className="text-section font-section text-ink-strong">
          {t("chat.context.citations")}
          {embedded && citations.length > 0 && (
            <span className="text-label bg-surface-subtle ml-2 rounded-sm px-1.5 tabular-nums">
              {citations.length}
            </span>
          )}
        </h2>
        {citations.length > 0 ? (
          <div className="-mx-2 mt-2">
            <ChatCitationList
              citations={
                hasMoreCitations
                  ? citations.slice(0, CITATION_PREVIEW_COUNT)
                  : citations
              }
            />
            {hasMoreCitations ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-chat-accent mt-1 w-full justify-start"
                onClick={() => setCitationsOpen(true)}
              >
                <List data-icon="inline-start" aria-hidden="true" />
                {t("chat.context.citationsViewAll", {
                  count: citations.length,
                })}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="text-label text-muted-foreground mt-3">
            {t("chat.context.citationsEmpty")}
          </p>
        )}
      </section>

      <section className="px-5 pt-6">
        <h2 className="text-section font-section text-ink-strong">
          {t("chat.tools.title")}
        </h2>
        <ul className="divide-border-subtle mt-1 flex flex-col divide-y">
          <ChatToolRow
            id="webSearch"
            label={t("chat.tools.webSearch.title")}
            description={t(
              knowledge
                ? "chat.agents.readOnly"
                : "chat.tools.webSearch.description",
            )}
            control={
              !knowledge && webSearchAvailable ? (
                <Switch
                  size="sm"
                  checked={webSearchOn}
                  onCheckedChange={(checked) =>
                    setWebSearchEnabled(sessionId, checked)
                  }
                  aria-label={t("chat.tools.webSearch.title")}
                  className={toolSwitchClass}
                />
              ) : (
                <AppTooltip
                  label={t(
                    knowledge
                      ? "chat.agents.readOnly"
                      : "chat.tools.webSearch.unavailable",
                  )}
                  side="left"
                >
                  <span className="flex items-center">
                    <Switch
                      size="sm"
                      disabled
                      aria-label={t("chat.tools.webSearch.title")}
                      className={toolSwitchClass}
                    />
                  </span>
                </AppTooltip>
              )
            }
          />
          {!knowledge
            ? CHAT_DEMO_TOOL_IDS.map((id) => (
                <ChatToolRow
                  key={id}
                  id={id}
                  label={t(`chat.tools.${id}.title`)}
                  description={t(`chat.tools.${id}.description`)}
                  badge={id === "codeRun" ? t("chat.tools.beta") : undefined}
                  control={
                    <Switch
                      size="sm"
                      checked={tools[id]}
                      onCheckedChange={() => toggleTool(id)}
                      aria-label={t(`chat.tools.${id}.title`)}
                      className={toolSwitchClass}
                    />
                  }
                />
              ))
            : null}
        </ul>
      </section>

      {!embedded ? (
        <section className="px-5 py-6">
          <div className="bg-chat-accent-soft px-3 py-2.5">
            <p className="text-body-dense text-ink flex items-center gap-1.5 font-medium">
              <Lightbulb
                className="text-chat-accent size-4"
                aria-hidden="true"
              />
              {t("chat.tips.title")}
            </p>
            <p className="text-label text-ink-neutral mt-2 leading-relaxed">
              {t("chat.tips.body")}
            </p>
          </div>
        </section>
      ) : null}

      <ChatCitationsDialog
        open={citationsOpen}
        onOpenChange={setCitationsOpen}
        citations={citations}
      />
    </aside>
  );
  if (!documentId) return panel;
  return (
    <Tabs defaultValue="context" className="bg-surface-raised h-full gap-0">
      <TabsList
        variant="line"
        className="border-border-subtle w-full shrink-0 justify-start gap-3 rounded-none border-b px-3 py-0 group-data-horizontal/tabs:h-11"
      >
        <TabsTrigger
          value="context"
          className="aria-selected:border-b-workbench-accent h-full flex-none cursor-pointer rounded-none border-b-2 after:hidden aria-selected:font-semibold"
        >
          {t("chat.context.label")}
        </TabsTrigger>
        <TabsTrigger
          value="outline"
          className="aria-selected:border-b-workbench-accent h-full flex-none cursor-pointer rounded-none border-b-2 after:hidden aria-selected:font-semibold"
        >
          {t("chat.workbench.outline")}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="context" className="min-h-0" keepMounted>
        {panel}
      </TabsContent>
      <TabsContent
        value="outline"
        className="min-h-0 overflow-y-auto px-3 py-4"
      >
        <WorkbenchOutline key={documentId} documentId={documentId} />
      </TabsContent>
    </Tabs>
  );
}

type ChatToolRowProps = {
  id: ChatToolId;
  label: string;
  description: string;
  /** 角标文案（如 codeRun 的 Beta）。 */
  badge?: string;
  control: ReactNode;
};

function ChatToolRow({
  id,
  label,
  description,
  badge,
  control,
}: ChatToolRowProps) {
  const Icon = TOOL_ICONS[id];
  return (
    <li className="flex items-center gap-2.5 py-2.5">
      <Icon className="text-ink-muted size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="text-body-dense text-ink flex flex-wrap items-center gap-x-1.5 font-medium">
          {label}
          {badge ? (
            <span className="bg-chat-accent-soft text-chat-accent text-label rounded-xs px-1.5 font-semibold">
              {badge}
            </span>
          ) : null}
        </span>
        <span className="text-label text-muted-foreground block">
          {description}
        </span>
      </span>
      {control}
    </li>
  );
}
