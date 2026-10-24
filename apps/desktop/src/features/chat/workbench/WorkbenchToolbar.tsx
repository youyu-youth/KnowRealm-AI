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
import { Button } from "@/components/ui/button";
import type { WorkbenchLayout } from "@/features/chat/workbench/workbenchStore";

export function WorkbenchToolbar({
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
    <header className="border-border-subtle flex shrink-0 flex-wrap items-center gap-1 border-b px-3 py-2">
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
      {layout.open ? (
        <>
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
          <Button
            size="icon-sm"
            variant="ghost"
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
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t("chat.workbench.compare")}
            aria-pressed={layout.compare}
            onClick={() => patch({ compare: !layout.compare })}
          >
            <Columns2 aria-hidden="true" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t(
              maximized ? "chat.workbench.restore" : "chat.workbench.maximize",
            )}
            onClick={() => setMaximized(!maximized)}
          >
            {maximized ? (
              <Minimize2 aria-hidden="true" />
            ) : (
              <Maximize2 aria-hidden="true" />
            )}
          </Button>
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
        </>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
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
