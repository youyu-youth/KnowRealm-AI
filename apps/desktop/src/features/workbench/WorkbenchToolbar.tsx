import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import {
  Columns2,
  ListTree,
  Maximize2,
  Minimize2,
  PanelRight,
  RotateCcw,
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
}) {
  const { t } = useTranslation();
  return (
    <header className="border-border-subtle bg-paper flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2">
      <Button
        size="sm"
        variant={layout.open ? "secondary" : "ghost"}
        aria-pressed={layout.open}
        onClick={() => {
          patch({ open: !layout.open });
          setMaximized(false);
          setPane(layout.open ? "chat" : "workbench");
        }}
      >
        <Columns2 aria-hidden="true" />
        {t(layout.open ? "chat.workbench.close" : "chat.workbench.open")}
      </Button>
      <CreateDocumentButton sessionId={sessionId} onOpen={onOpenDocument} />
      <DocumentLibrary sessionId={sessionId} onOpen={onOpenDocument} />
      {layout.open ? (
        <div className="flex items-center gap-1">
          <Separator orientation="vertical" className="mr-2 h-4 self-center" />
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
              variant={layout.directory ? "secondary" : "ghost"}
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
              variant={layout.compare ? "secondary" : "ghost"}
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
      <Button
        size="sm"
        variant={showTools ? "secondary" : "ghost"}
        className="ml-auto"
        aria-pressed={showTools}
        onClick={() => {
          patch({ tools: !showTools });
          if (!toolsVisible)
            setPane(showTools ? (layout.open ? "workbench" : "chat") : "tools");
        }}
      >
        <PanelRight aria-hidden="true" />
        {t("chat.workbench.tools")}
      </Button>
    </header>
  );
}
