import type { Dispatch, ReactNode, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import {
  Columns2,
  ListTree,
  Maximize2,
  Minimize2,
  PanelRight,
  RotateCcw,
  PanelsTopLeft,
} from "lucide-react";
import { CreateDocumentButton } from "@/features/documents/CreateDocumentButton";
import { DocumentLibrary } from "@/features/documents/DocumentLibrary";
import { Button } from "@/components/ui/button";
import { AppTooltip } from "@/components/common/AppTooltip";
import { Separator } from "@/components/ui/separator";
import type { WorkbenchLayout } from "@/features/workbench/workbenchStore";

export function WorkbenchToolbar({
  sessionId,
  onOpenDocument,
  layout,
  patch,
  maximized,
  setMaximized,
  pane,
  setPane,
  single,
  toolsVisible,
  showTools,
  showDirectory,
  navigation,
}: {
  sessionId: string;
  onOpenDocument: (key: string) => void;
  layout: WorkbenchLayout;
  patch: (patch: Partial<WorkbenchLayout>) => void;
  maximized: boolean;
  setMaximized: Dispatch<SetStateAction<boolean>>;
  pane: "chat" | "workbench" | "tools";
  setPane: Dispatch<SetStateAction<"chat" | "workbench" | "tools">>;
  single: boolean;
  toolsVisible: boolean;
  showTools: boolean;
  showDirectory: boolean;
  navigation: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <header className="border-border-subtle bg-paper flex min-h-11 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-2 py-1 select-none [&_button]:cursor-pointer motion-reduce:[&_button]:transition-none">
      <Button
        size="sm"
        variant="ghost"
        className="text-ink-strong focus-visible:ring-workbench-accent gap-2 text-sm aria-pressed:font-semibold"
        aria-label={t(
          layout.open ? "chat.workbench.close" : "chat.workbench.open",
        )}
        title={t(layout.open ? "chat.workbench.close" : "chat.workbench.open")}
        aria-pressed={layout.open}
        onClick={() => {
          patch({ open: !layout.open });
          setMaximized(false);
          setPane(layout.open ? "chat" : "workbench");
        }}
      >
        <PanelsTopLeft aria-hidden="true" />
        {t(layout.open ? "chat.workbench.title" : "chat.workbench.open")}
      </Button>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {!showDirectory && (
          <CreateDocumentButton sessionId={sessionId} onOpen={onOpenDocument} />
        )}
        <DocumentLibrary sessionId={sessionId} onOpen={onOpenDocument} />
      </div>
      {navigation && (
        <div className="border-border-subtle min-w-24 flex-1 border-l">
          {navigation}
        </div>
      )}
      {layout.open ? (
        <div className="ml-auto flex max-w-full flex-wrap items-center gap-0.5 rounded-md p-0.5">
          <Separator
            orientation="vertical"
            className="mr-1.5 h-4 self-center"
          />
          {single ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setMaximized(false);
                setPane(pane === "chat" ? "workbench" : "chat");
              }}
            >
              {t(
                pane === "chat"
                  ? "chat.workbench.showWorkbench"
                  : "chat.workbench.showChat",
              )}
            </Button>
          ) : null}
          <AppTooltip
            side="bottom"
            label={t(
              layout.directory
                ? "chat.workbench.hideDirectory"
                : "chat.workbench.showDirectory",
            )}
          >
            <Button
              size="icon-sm"
              variant="ghost"
              className="aria-pressed:bg-workbench-accent-soft aria-pressed:text-ink-strong focus-visible:ring-workbench-accent"
              aria-label={t(
                layout.directory
                  ? "chat.workbench.hideDirectory"
                  : "chat.workbench.showDirectory",
              )}
              aria-pressed={layout.directory}
              onClick={() => patch({ directory: !layout.directory })}
            >
              <ListTree aria-hidden="true" />
            </Button>
          </AppTooltip>
          <AppTooltip side="bottom" label={t("chat.workbench.compare")}>
            <Button
              size="icon-sm"
              variant="ghost"
              className="aria-pressed:bg-workbench-accent-soft aria-pressed:text-ink-strong focus-visible:ring-workbench-accent"
              aria-label={t("chat.workbench.compare")}
              aria-pressed={layout.compare}
              onClick={() => patch({ compare: !layout.compare })}
            >
              <Columns2 aria-hidden="true" />
            </Button>
          </AppTooltip>
          <AppTooltip
            side="bottom"
            label={t(
              maximized ? "chat.workbench.restore" : "chat.workbench.maximize",
            )}
          >
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t(
                maximized
                  ? "chat.workbench.restore"
                  : "chat.workbench.maximize",
              )}
              onClick={() => setMaximized(!maximized)}
            >
              {maximized ? (
                <Minimize2 aria-hidden="true" />
              ) : (
                <Maximize2 aria-hidden="true" />
              )}
            </Button>
          </AppTooltip>
          <AppTooltip side="bottom" label={t("chat.workbench.reset")}>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t("chat.workbench.reset")}
              onClick={() => {
                patch({
                  chatWidth: 28,
                  directoryWidth: 12,
                  toolsWidth: 18,
                  directory: true,
                  tools: true,
                  compare: false,
                });
                setMaximized(false);
              }}
            >
              <RotateCcw aria-hidden="true" />
            </Button>
          </AppTooltip>
        </div>
      ) : null}
      <AppTooltip side="bottom" label={t("chat.workbench.tools")}>
        <Button
          size="icon-sm"
          variant="ghost"
          className="size-workbench-control aria-pressed:bg-workbench-accent-soft aria-pressed:text-ink-strong focus-visible:ring-workbench-accent"
          aria-pressed={showTools}
          aria-label={t("chat.workbench.tools")}
          onClick={() => {
            patch({ tools: !showTools });
            if (!toolsVisible)
              setPane(
                showTools ? (layout.open ? "workbench" : "chat") : "tools",
              );
          }}
        >
          <PanelRight aria-hidden="true" />
        </Button>
      </AppTooltip>
    </header>
  );
}
