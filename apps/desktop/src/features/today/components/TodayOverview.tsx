import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Timer } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { todayKeys } from "@/features/today/api/keys";
import { todayApi } from "@/features/today/api/today";
import { TodayActions } from "@/features/today/components/TodayActions";
import { TodayContinueLearning } from "@/features/today/components/TodayContinueLearning";
import { TodayMaterialPreparation } from "@/features/today/components/TodayMaterialPreparation";
import { TodayFocus } from "@/features/today/components/TodayFocus";
import { TodayPending } from "@/features/today/components/TodayPending";
import { TodayQuickStart } from "@/features/today/components/TodayQuickStart";
import { TodayStatsBand } from "@/features/today/components/TodayStatsBand";
import { useTodayRefresh } from "@/features/today/useTodayRefresh";
import "@/features/today/components/TodayWorkspace.css";
import { Button } from "@/components/ui/button";

export function TodayOverview() {
  const { t, i18n } = useTranslation();
  const {
    view = "workbench",
    inspector,
    task: focusedItemId,
  } = useSearch({ from: "/" });
  const navigate = useNavigate({ from: "/" });
  const [draggingTask, setDraggingTask] = useState(false);
  const now = useTodayRefresh();
  const pending = useQuery({
    queryKey: todayKeys.pendingSummaries,
    queryFn: todayApi.pendingSummaries,
  });
  const plans = useQuery({
    queryKey: todayKeys.planItems,
    queryFn: todayApi.planItems,
  });
  const detail = view === "workbench" ? inspector : undefined;
  const focusTask =
    plans.data?.find((item) => item.item_id === focusedItemId) ??
    plans.data?.[0];
  const openFocus = (id: string) => {
    if (!plans.data?.some((item) => item.item_id === id)) return;
    void navigate({
      search: (previous) => ({ ...previous, inspector: "focus", task: id }),
      resetScroll: false,
      replace: true,
    });
  };
  const setView = (next: string) =>
    void navigate({
      search: (previous) => ({
        ...previous,
        view: next === "orbit" ? "orbit" : "workbench",
        panel: "actions",
      }),
      replace: true,
    });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest(
          "input, textarea, select, [contenteditable=true], [role=dialog], [role=menu]",
        )
      )
        return;
      if (event.key === "Escape" && detail) {
        event.preventDefault();
        void navigate({
          search: (previous) => ({
            ...previous,
            panel: "actions",
            inspector: undefined,
          }),
          resetScroll: false,
          replace: true,
        });
        document.getElementById("today-focus-trigger")?.focus();
        return;
      }
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey)
        return;
      if (event.key === "1" || event.key === "2") {
        event.preventDefault();
        void navigate({
          search: (previous) => ({
            ...previous,
            view: event.key === "2" ? "orbit" : "workbench",
            panel: "actions",
          }),
          replace: true,
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, detail]);
  useEffect(() => {
    if (!detail) return;
    const frame = window.requestAnimationFrame(() => {
      const title = document.getElementById("today-focus-title");
      title?.focus({ preventScroll: true });
      title?.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [detail, focusedItemId]);
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(now);

  return (
    <div className="today-workspace" data-dragging-task={draggingTask}>
      <Tabs
        value={view}
        onValueChange={(value) => setView(String(value))}
        className="today-workspace-tabs gap-0"
      >
        <header className="today-header flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="mr-auto flex flex-wrap items-baseline gap-3">
            <h1 className="text-headline font-headline">{t("today.title")}</h1>
            <p className="text-body text-ink-muted">{date}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <TabsList variant="line" className="max-w-full gap-3">
              <TabsTrigger
                value="workbench"
                aria-keyshortcuts="Control+1"
                className="px-2 data-active:underline data-active:underline-offset-8"
              >
                {t("today.workspace.workbench")}
              </TabsTrigger>
              <TabsTrigger
                value="orbit"
                aria-keyshortcuts="Control+2"
                className="px-2 data-active:underline data-active:underline-offset-8"
              >
                {t("today.workspace.orbit")}
              </TabsTrigger>
            </TabsList>
            {view === "workbench" && (
              <Button
                size="sm"
                variant={detail ? "secondary" : "outline"}
                id="today-focus-trigger"
                title={t("today.workspace.dropFocus")}
                onDragOver={(event) => {
                  if (
                    event.dataTransfer.types.includes(
                      "application/x-knowrealm-plan-item",
                    )
                  ) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  openFocus(
                    event.dataTransfer.getData(
                      "application/x-knowrealm-plan-item",
                    ),
                  );
                }}
                aria-expanded={!!detail}
                aria-controls="today-focus-pane"
                onClick={() =>
                  void navigate({
                    search: (previous) => ({
                      ...previous,
                      inspector: detail ? undefined : "focus",
                    }),
                    resetScroll: false,
                    replace: true,
                  })
                }
              >
                <Timer aria-hidden="true" />
                {t("today.workspace.focus.title")}
              </Button>
            )}
          </div>
        </header>
        <div
          className="today-page-scroll"
          tabIndex={0}
          role="region"
          aria-label={t("today.workspace.workArea")}
        >
          <TabsContent value="orbit" className="today-orbit m-0">
            <TodayStatsBand />
          </TabsContent>
          <TabsContent value="workbench" keepMounted className="m-0">
            <div
              className="today-grid"
              onDragStart={(event) => {
                if (
                  event.dataTransfer.types.includes(
                    "application/x-knowrealm-plan-item",
                  )
                )
                  setDraggingTask(true);
              }}
              onDragEnd={() => setDraggingTask(false)}
            >
              <div className="today-main">
                <div
                  id="today-focus-pane"
                  className="today-focus-column"
                  hidden={!detail}
                >
                  <TodayFocus
                    task={focusTask}
                    onDropTask={openFocus}
                    onNextTask={
                      plans.data && plans.data.length > 1
                        ? () => {
                            const items = plans.data;
                            if (!items?.length) return;
                            const index = items.findIndex(
                              (item) => item.item_id === focusTask?.item_id,
                            );
                            openFocus(
                              items[(index + 1) % items.length].item_id,
                            );
                          }
                        : undefined
                    }
                  />
                </div>
                <div hidden={!!detail}>
                  <TodayContinueLearning />
                </div>
                <div id="today-pane-actions" className="min-w-0">
                  <TodayActions
                    summaries={pending.data}
                    loading={pending.isPending}
                    error={pending.isError}
                    onRetry={() => void pending.refetch()}
                    selectedItemId={detail ? focusTask?.item_id : undefined}
                    onFocus={openFocus}
                  />
                </div>
              </div>
              <aside
                id="today-pane-pending"
                className="today-pending-workspace"
              >
                <TodayQuickStart />
                <TodayPending
                  summaries={pending.data ?? []}
                  pending={pending.isPending}
                  error={pending.isError}
                  onRetry={() => void pending.refetch()}
                />
                <TodayMaterialPreparation />
              </aside>
            </div>
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
