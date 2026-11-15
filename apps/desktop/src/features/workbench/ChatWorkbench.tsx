import { useWorkbenchScroll } from "@/features/workbench/useWorkbenchScroll";
import "@/features/workbench/workbench.css";
import { WorkbenchToolbar } from "@/features/workbench/WorkbenchToolbar";
import { WorkbenchViews } from "@/features/workbench/WorkbenchViews";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import type { components } from "@knowrealm/api-types";
import type { AnswerNavigation } from "@/features/documents/answerExcerpts";
import {
  CalendarDays,
  FilePenLine,
  FileText,
  ListChecks,
  ListTree,
  PanelsTopLeft,
  Sparkles,
  Target,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  itemKey,
  useWorkbenchItems,
  workbenchKey,
  type WorkbenchItem,
} from "@/features/workbench/api";
import { itemTitle, itemStatus } from "@/features/workbench/itemLabels";
import { WorkbenchContext } from "@/features/workbench/WorkbenchContext";
import { WorkbenchResizeHandle } from "@/features/workbench/WorkbenchResizeHandle";
import {
  defaultLayout,
  useWorkbenchStore,
  type WorkbenchLayout,
} from "@/features/workbench/workbenchStore";

const itemIcons = {
  goal: Target,
  plan: CalendarDays,
  proposal: ListChecks,
  run: ListTree,
  generation: Sparkles,
  document: FilePenLine,
} satisfies Record<WorkbenchItem["kind"], typeof FileText>;

export function ChatWorkbench({
  sessionId,
  agentId,
  children,
  tools,
  sourceNavigation: search,
}: {
  sessionId: string;
  agentId?: "general" | "knowledge";
  children: ReactNode;
  tools: ReactNode;
  sourceNavigation?: AnswerNavigation;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const query = useWorkbenchItems(sessionId);
  const layout = useWorkbenchStore(
    (state) => state.sessions[sessionId] ?? defaultLayout,
  );
  const update = useWorkbenchStore((state) => state.update);
  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stopLocating = useRef<(() => void) | null>(null);
  useEffect(() => () => stopLocating.current?.(), []);
  const sendMessage = useRef<((text: string) => void) | null>(null);
  const [canSend, setCanSend] = useState(false);
  const registerSend = useCallback((send: ((text: string) => void) | null) => {
    sendMessage.current = send;
    setCanSend(send !== null);
    return () => {
      sendMessage.current = null;
      setCanSend(false);
    };
  }, []);
  const dispatchMessage = useCallback(
    (text: string) => sendMessage.current?.(text),
    [],
  );
  const [maximized, setMaximized] = useState(false);
  const [pane, setPane] = useState<"chat" | "workbench" | "tools">(
    search?.message ? "chat" : layout.open ? "workbench" : "chat",
  );
  const [locatedMessage, setLocatedMessage] = useState(search?.message);
  if (locatedMessage !== search?.message) {
    setLocatedMessage(search?.message);
    if (search?.message) {
      setPane("chat");
      setMaximized(false);
    }
  }
  const [width, setWidth] = useState<number | null>(null);
  const [preview, setPreview] = useState<Partial<WorkbenchLayout>>({});
  const [announcement, setAnnouncement] = useState("");
  const items = useMemo(() => query.data?.items ?? [], [query.data?.items]);
  const focusedItem = layout.open
    ? items.find((item) => itemKey(item) === layout.focused)
    : undefined;
  const available = !query.data?.unavailable;
  const single = width !== null && width < 46;
  const directoryVisible =
    layout.open &&
    layout.directory &&
    (width === null || width >= (maximized ? 38 : 62));
  const toolsVisible =
    layout.tools &&
    (width === null ||
      width >=
        (maximized
          ? 28 +
            layout.toolsWidth +
            (directoryVisible ? layout.directoryWidth : 0)
          : layout.open
            ? 90
            : 52));
  const toolsOnly = layout.tools && pane === "tools" && !toolsVisible;
  const showWorkbench =
    !toolsOnly && layout.open && (maximized || !single || pane === "workbench");
  const showChat =
    !maximized && (!single || !layout.open || pane === "chat") && !toolsOnly;
  const showTools = layout.tools && (toolsVisible || toolsOnly);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => {
      const pixels = element.getBoundingClientRect().width;
      if (pixels > 0)
        setWidth(
          pixels /
            parseFloat(getComputedStyle(document.documentElement).fontSize),
        );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  useWorkbenchScroll(
    surface,
    content,
    sessionId,
    layout.scroll,
    query.isSuccess && showWorkbench,
  );
  const patch = useCallback(
    (value: Partial<WorkbenchLayout>) => update(sessionId, value),
    [sessionId, update],
  );
  const rememberPosition = useCallback(
    (key: string) => {
      const target = Array.from(
        surface.current?.querySelectorAll<HTMLElement>(
          "[data-workbench-key]",
        ) ?? [],
      ).find((element) => element.dataset.workbenchKey === key);
      if (!target || !surface.current) return;
      const current =
        useWorkbenchStore.getState().sessions[sessionId] ?? defaultLayout;
      patch({
        positions: {
          ...current.positions,
          [key]: Math.max(
            0,
            surface.current.getBoundingClientRect().top -
              target.getBoundingClientRect().top,
          ),
        },
      });
    },
    [sessionId, patch],
  );
  const locate = useCallback(
    (key: string) => {
      stopLocating.current?.();
      requestAnimationFrame(() => {
        const scroller = surface.current;
        if (!scroller) return;
        const target = Array.from(
          scroller.querySelectorAll<HTMLElement>("[data-workbench-key]") ?? [],
        ).find((element) => element.dataset.workbenchKey === key);
        if (!target) return;
        const offset =
          useWorkbenchStore.getState().sessions[sessionId]?.positions[key] ?? 0;
        const stop = () => {
          observer.disconnect();
          scroller.removeEventListener("wheel", stop);
          scroller.removeEventListener("pointerdown", stop);
          scroller.removeEventListener("keydown", stop);
        };
        const restore = () => {
          const top =
            scroller.scrollTop +
            target.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top +
            offset;
          scroller.scrollTo?.({ top, behavior: "instant" });
          if (
            target.offsetHeight > offset &&
            Math.abs(scroller.scrollTop - top) < 1
          )
            stop();
        };
        const observer = new ResizeObserver(restore);
        observer.observe(target);
        stopLocating.current = stop;
        scroller.addEventListener("wheel", stop, { passive: true });
        scroller.addEventListener("pointerdown", stop);
        scroller.addEventListener("keydown", stop);
        restore();
        target.focus({ preventScroll: true });
      });
    },
    [sessionId],
  );
  const openItem = useCallback(
    (key: string) => {
      const catalog = client.getQueryData<
        components["schemas"]["WorkbenchOut"]
      >(workbenchKey(sessionId));
      if (
        catalog?.unavailable ||
        !catalog?.items.some((item) => itemKey(item) === key)
      )
        return;
      const current =
        useWorkbenchStore.getState().sessions[sessionId] ?? defaultLayout;
      patch({
        open: true,
        keys: current.keys.includes(key)
          ? current.keys
          : [...current.keys, key],
        focused: key,
        collapsed: current.collapsed.filter((value) => value !== key),
      });
      setPane("workbench");
      locate(key);
    },
    [client, sessionId, patch, locate],
  );
  const move = useCallback(
    (from: string, to: string | number) => {
      const current =
        useWorkbenchStore.getState().sessions[sessionId] ?? defaultLayout;
      const keys = [...current.keys];
      const fromIndex = keys.indexOf(from);
      const toIndex = typeof to === "number" ? to : keys.indexOf(to);
      if (fromIndex < 0 || toIndex < 0 || toIndex >= keys.length) return;
      keys.splice(fromIndex, 1);
      keys.splice(toIndex, 0, from);
      patch({ keys, focused: from });
      setAnnouncement(t("chat.workbench.moved", { position: toIndex + 1 }));
      locate(from);
    },
    [sessionId, patch, t, locate],
  );
  const openedFromSource = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!search?.openDocument) openedFromSource.current = undefined;
    if (
      search?.openDocument &&
      openedFromSource.current !== search.openDocument &&
      items.some(
        (item) => item.kind === "document" && item.id === search.openDocument,
      )
    ) {
      openedFromSource.current = search.openDocument;
      openItem(`document:${search.openDocument}`);
    }
  }, [search?.openDocument, items, openItem]);
  const context = useMemo(
    () => ({
      sessionId,
      agentId,
      items,
      focusedItem,
      openItem,
      rememberPosition,
      sendMessage: dispatchMessage,
      registerSend,
      canSend,
    }),
    [
      agentId,
      sessionId,
      items,
      focusedItem,
      openItem,
      rememberPosition,
      dispatchMessage,
      registerSend,
      canSend,
    ],
  );
  const chatMax =
    width === null
      ? 48
      : Math.max(
          18,
          Math.min(
            48,
            width -
              25 -
              (directoryVisible ? layout.directoryWidth : 0) -
              (showTools ? layout.toolsWidth : 0),
          ),
        );
  const chatWidth = Math.min(preview.chatWidth ?? layout.chatWidth, chatMax);
  return (
    <WorkbenchContext.Provider value={context}>
      <div
        ref={root}
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        onKeyDown={(event) => {
          if (
            event.key === "Escape" &&
            maximized &&
            !event.defaultPrevented &&
            !Array.from(
              document.querySelectorAll<HTMLElement>(
                '[role="dialog"], [role="menu"], [role="listbox"]',
              ),
            ).some((element) => element.getClientRects().length > 0)
          ) {
            setMaximized(false);
            event.stopPropagation();
          }
        }}
      >
        <WorkbenchToolbar
          sessionId={sessionId}
          onOpenDocument={openItem}
          layout={layout}
          patch={patch}
          maximized={maximized}
          setMaximized={setMaximized}
          pane={pane}
          setPane={setPane}
          single={single}
          toolsVisible={toolsVisible}
          showTools={showTools}
        />
        <div className="flex min-h-0 min-w-0 flex-1">
          <div
            hidden={!showChat}
            className={cn(
              "min-h-0 min-w-0 flex-col",
              showChat && "flex",
              (!layout.open || single) && "flex-1",
            )}
            style={
              layout.open && !single
                ? { width: `${chatWidth}rem`, flexShrink: 0 }
                : undefined
            }
          >
            {children}
          </div>
          {layout.open && showChat && !single ? (
            <WorkbenchResizeHandle
              label={t("chat.workbench.resizeChat")}
              value={chatWidth}
              min={18}
              max={chatMax}
              defaultValue={28}
              onPreview={(chatWidth) => setPreview({ chatWidth })}
              onCommit={(chatWidth) => {
                patch({ chatWidth });
                setPreview({});
              }}
            />
          ) : null}
          <section
            role="region"
            tabIndex={-1}
            aria-label={t("chat.workbench.title")}
            hidden={!showWorkbench}
            className={cn("min-h-0 min-w-0 flex-1", showWorkbench && "flex")}
          >
            {available && layout.directory ? (
              <>
                <nav
                  aria-label={t("chat.workbench.directory")}
                  className={cn(
                    "bg-surface-subtle min-h-0 shrink-0 overflow-y-auto overscroll-contain px-2.5 py-2",
                    !directoryVisible && "hidden",
                  )}
                  style={{
                    width: `${preview.directoryWidth ?? layout.directoryWidth}rem`,
                  }}
                >
                  <div className="text-label text-ink-neutral mb-2 flex items-center gap-2 px-2.5 py-1.5 font-semibold select-none">
                    <ListTree
                      className="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    {t("chat.workbench.directory")}
                    <span className="bg-surface-strong text-ink-neutral ml-auto min-w-5 rounded-sm px-1 text-center tabular-nums">
                      {items.length}
                    </span>
                  </div>
                  {items.map((item) => {
                    const Icon = itemIcons[item.kind];
                    return (
                      <Button
                        key={itemKey(item)}
                        variant="ghost"
                        size="sm"
                        className="text-ink aria-current:bg-workbench-accent-soft aria-current:text-ink-strong focus-visible:ring-workbench-accent mb-1 h-auto w-full cursor-pointer items-start justify-start gap-2 rounded-md px-2.5 py-2.5 text-left transition-colors motion-reduce:transition-none"
                        aria-current={
                          layout.focused === itemKey(item) ? "true" : undefined
                        }
                        title={itemTitle(item, t)}
                        onClick={() => openItem(itemKey(item))}
                      >
                        <Icon className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="line-clamp-2 w-full break-words whitespace-normal">
                            {itemTitle(item, t)}
                          </span>
                          <span className="text-label text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5 font-normal">
                            <span>{t(`chat.workbench.kind.${item.kind}`)}</span>
                            <span>{itemStatus(item, t)}</span>
                          </span>
                        </span>
                      </Button>
                    );
                  })}
                </nav>
                {directoryVisible ? (
                  <WorkbenchResizeHandle
                    label={t("chat.workbench.resizeDirectory")}
                    value={preview.directoryWidth ?? layout.directoryWidth}
                    min={10}
                    max={20}
                    defaultValue={12}
                    onPreview={(directoryWidth) =>
                      setPreview({ directoryWidth })
                    }
                    onCommit={(directoryWidth) => {
                      patch({ directoryWidth });
                      setPreview({});
                    }}
                  />
                ) : null}
              </>
            ) : null}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <header className="border-border-subtle bg-paper flex shrink-0 items-center gap-2.5 border-b px-4 py-2.5 select-none">
                <span className="bg-workbench-accent-soft text-workbench-accent grid size-7 shrink-0 place-items-center rounded-md">
                  <PanelsTopLeft aria-hidden="true" className="size-4" />
                </span>
                <h2 className="text-ink-strong text-base font-semibold">
                  {t("chat.workbench.title")}
                </h2>
              </header>
              <div
                ref={surface}
                className="workbench-canvas @container min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain"
              >
                <div ref={content}>
                  {query.isPending ? (
                    <div className="text-muted-foreground flex min-h-40 items-center justify-center">
                      <Spinner aria-label={t("chat.loading")} />
                    </div>
                  ) : query.isError ? (
                    <div
                      role="alert"
                      className="bg-danger-soft text-body text-destructive m-4 flex flex-wrap items-center gap-3 rounded-md p-4"
                    >
                      {query.error.message}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void query.refetch()}
                      >
                        {t("chat.retry")}
                      </Button>
                    </div>
                  ) : !available ? (
                    <p
                      role="status"
                      className="text-body text-muted-foreground py-8 text-center"
                    >
                      {t("chat.workbench.unavailable")}
                    </p>
                  ) : (
                    <>
                      {!directoryVisible && items.length > 0 ? (
                        <div className="border-border-subtle bg-paper flex gap-1 overflow-x-auto border-b px-3 py-2">
                          {items.map((item) => (
                            <Button
                              key={itemKey(item)}
                              size="sm"
                              variant="ghost"
                              className="text-ink aria-current:bg-workbench-accent-soft aria-current:text-ink-strong focus-visible:ring-workbench-accent max-w-full cursor-pointer rounded-md transition-colors motion-reduce:transition-none"
                              aria-current={
                                layout.focused === itemKey(item)
                                  ? "true"
                                  : undefined
                              }
                              title={itemTitle(item, t)}
                              onClick={() => openItem(itemKey(item))}
                            >
                              <FileText aria-hidden="true" />
                              <span className="truncate">
                                {itemTitle(item, t)}
                              </span>
                            </Button>
                          ))}
                        </div>
                      ) : null}
                      <WorkbenchViews
                        items={items}
                        layout={layout}
                        sessionId={sessionId}
                        patch={patch}
                        move={move}
                        locate={locate}
                        rememberPosition={rememberPosition}
                        onEmptyFocus={() =>
                          root.current
                            ?.querySelector<HTMLButtonElement>("button")
                            ?.focus()
                        }
                      />
                    </>
                  )}
                </div>
              </div>
            </div>
          </section>
          {showTools ? (
            <>
              {!single && !toolsOnly ? (
                <WorkbenchResizeHandle
                  label={t("chat.workbench.resizeTools")}
                  edge="left"
                  value={preview.toolsWidth ?? layout.toolsWidth}
                  min={14}
                  max={26}
                  defaultValue={18}
                  onPreview={(toolsWidth) => setPreview({ toolsWidth })}
                  onCommit={(toolsWidth) => {
                    patch({ toolsWidth });
                    setPreview({});
                  }}
                />
              ) : null}
              <div
                className={cn(
                  "min-h-0 min-w-0",
                  toolsOnly
                    ? "[&>aside>section]:max-w-reading flex-1"
                    : "shrink-0",
                )}
                style={
                  !toolsOnly
                    ? { width: `${preview.toolsWidth ?? layout.toolsWidth}rem` }
                    : undefined
                }
              >
                {tools}
              </div>
            </>
          ) : null}
        </div>
        <span role="status" aria-live="polite" className="sr-only">
          {announcement}
        </span>
      </div>
    </WorkbenchContext.Provider>
  );
}
