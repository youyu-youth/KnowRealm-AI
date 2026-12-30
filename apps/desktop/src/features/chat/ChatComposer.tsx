import { useTranslation } from "react-i18next";
import { useState } from "react";
import { ArrowUp, Globe, Plus, SlidersHorizontal, Square } from "lucide-react";
import { AppTooltip } from "@/components/common/AppTooltip";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type ChatComposerProps = {
  value: string;
  disabled: boolean;
  /** 禁用的用户可读原因（如挂载记录已删除），展示在输入区下方。 */
  disabledHint?: string;
  isStreaming: boolean;
  /** 持久取消已受理、执行侧尚未落实（「正在停止」，票 01）。 */
  stopping?: boolean;
  /** 联网搜索开关（已接真）：available=false 时置灰并经 tooltip 引导设置页。 */
  webSearchEnabled: boolean;
  webSearchAvailable: boolean;
  webSearchUnavailableHint?: string;
  onToggleWebSearch: (next: boolean) => void;
  onValueChange: (value: string) => void;
  onSend: (content: string) => void | Promise<boolean>;
  onStop: () => void;
};

const MESSAGE_MAX_LENGTH = 8000;

export function ChatComposer({
  value,
  disabled,
  disabledHint,
  isStreaming,
  stopping = false,
  webSearchEnabled,
  webSearchAvailable,
  webSearchUnavailableHint,
  onToggleWebSearch,
  onValueChange,
  onSend,
  onStop,
}: ChatComposerProps) {
  const { t } = useTranslation();
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    const content = value.trim();
    if (!content || disabled || isStreaming || submitting) return;
    setSubmitting(true);
    try {
      if ((await onSend(content)) !== false) onValueChange("");
    } finally {
      setSubmitting(false);
    }
  }

  const webSearchButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      disabled={!webSearchAvailable}
      aria-pressed={webSearchEnabled}
      aria-label={t("chat.tools.webSearch.title")}
      className={cn(webSearchEnabled && "text-chat-accent")}
      onClick={() => onToggleWebSearch(!webSearchEnabled)}
    >
      <Globe aria-hidden="true" />
    </Button>
  );

  return (
    <form
      className="flex flex-col gap-2 pt-4 pb-5 max-md:py-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="border-border-subtle bg-surface-raised focus-within:border-border-strong rounded-2xl border p-2.5 transition-colors">
        <Textarea
          value={value}
          rows={2}
          maxLength={MESSAGE_MAX_LENGTH}
          placeholder={t("chat.inputPlaceholder")}
          aria-label={t("chat.inputLabel")}
          disabled={disabled || submitting}
          className="max-h-44 resize-none border-transparent bg-transparent text-[length:var(--text-body-dense)] focus-visible:border-transparent focus-visible:ring-0 md:text-[length:var(--text-body-dense)] dark:bg-transparent"
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            // Enter 发送、Shift+Enter 换行。
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <div className="mt-1 flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled
              aria-label={t("chat.attachment.action")}
            >
              <Plus aria-hidden="true" />
            </Button>
            {webSearchAvailable ? (
              webSearchButton
            ) : (
              <AppTooltip
                label={
                  webSearchUnavailableHint ??
                  t("chat.tools.webSearch.unavailable")
                }
                side="top"
              >
                <span className="inline-flex">{webSearchButton}</span>
              </AppTooltip>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled
              aria-label={t("chat.settings.action")}
            >
              <SlidersHorizontal aria-hidden="true" />
            </Button>
          </div>
          {isStreaming ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="rounded-full"
              aria-label={stopping ? t("chat.turn.stopping") : t("chat.stop")}
              aria-disabled={stopping}
              disabled={stopping}
              onClick={onStop}
            >
              <Square aria-hidden="true" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              className="rounded-full"
              aria-label={t("chat.send")}
              disabled={disabled || submitting}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      {/* 等待态始终可见（DESIGN §Feedback）：阶段文字 + 16px 行内 spinner，
          不只依赖禁用态颜色或可访问名称。 */}
      {stopping ? (
        <p
          role="status"
          className="text-label text-muted-foreground flex items-center gap-2 px-1"
        >
          <Spinner aria-hidden="true" />
          {t("chat.turn.stopping")}
        </p>
      ) : null}
      {submitting ? (
        <p
          role="status"
          className="text-label text-muted-foreground flex items-center gap-2 px-1"
        >
          <Spinner aria-hidden="true" />
          {t("chat.bound.saving")}
        </p>
      ) : null}
      {disabled && disabledHint ? (
        <p className="text-label text-muted-foreground px-1">{disabledHint}</p>
      ) : null}
    </form>
  );
}
