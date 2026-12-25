import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Folder,
  FolderOpen,
  Info,
  Maximize2,
  Minimize2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
  type MouseEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { AppTooltip } from "@/components/common/AppTooltip";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useActiveCourses } from "@/features/courses/api/queries";

export function InboxCourseTray({
  children,
  dragging,
  canClassify,
  disabled,
  onClassify,
  onDrop,
}: {
  children: ReactNode;
  dragging: boolean;
  canClassify: boolean;
  disabled: boolean;
  onClassify: (courseId: string) => void;
  onDrop: (event: DragEvent<HTMLElement>, courseId: string) => void;
}) {
  const { t } = useTranslation();
  const { courses, isPending, isError } = useActiveCourses();
  const [expanded, setExpanded] = useState(false);
  const [hidden, setHidden] = useState(false);
  const visibilityLabel = t(
    hidden ? "inbox.workspace.showTray" : "inbox.workspace.hideTray",
  );
  const trayRef = useRef<HTMLElement>(null);
  const previousHeight = useRef(0);
  function toggleTray(action: "size" | "visibility") {
    previousHeight.current =
      trayRef.current?.getBoundingClientRect().height ?? 0;
    if (action === "size") setExpanded(!expanded);
    else setHidden(!hidden);
  }
  useLayoutEffect(() => {
    const tray = trayRef.current;
    const from = previousHeight.current;
    previousHeight.current = 0;
    if (
      !tray ||
      !from ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const to = tray.getBoundingClientRect().height;
    // 同时过渡高度上限，避免多排缩回时被单排的上限突然截断。
    const animation = tray.animate(
      [from, to].map((height) => ({
        height: `${height}px`,
        maxHeight: `${height}px`,
        overflow: "clip",
      })),
      {
        duration: 240,
        easing: getComputedStyle(tray).getPropertyValue("--ease-inbox"),
      },
    );
    return () => animation.cancel();
  }, [expanded, hidden]);
  const toggleLabel = t(
    expanded
      ? "inbox.workspace.collapseCourses"
      : "inbox.workspace.expandCourses",
  );
  const [hoveredCourse, setHoveredCourse] = useState<string | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [scrollState, setScrollState] = useState({
    previous: false,
    next: false,
  });
  const updateScroll = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const previous = track.scrollLeft > 1;
    const next = track.scrollLeft + track.clientWidth < track.scrollWidth - 1;
    setScrollState((current) =>
      current.previous === previous && current.next === next
        ? current
        : { previous, next },
    );
  }, []);
  useEffect(() => {
    updateScroll();
    const track = trackRef.current;
    if (!track) return;
    const observer = new ResizeObserver(updateScroll);
    observer.observe(track);
    return () => observer.disconnect();
  }, [courses.length, isPending, isError, expanded, updateScroll]);
  function scrollCourses(
    direction: number,
    event: MouseEvent<HTMLButtonElement>,
  ) {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({
      left: direction * track.clientWidth,
      behavior:
        event.detail === 0 ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
    });
  }
  return (
    <section
      ref={trayRef}
      className="inbox-course-tray"
      data-hidden={hidden || undefined}
      data-expanded={expanded || undefined}
      data-active={dragging || canClassify || undefined}
      aria-label={t("inbox.workspace.coursesTitle")}
    >
      <div className="contents" inert={hidden} aria-hidden={hidden}>
        <div className="relative mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 pr-18">
          <h2 className="text-section text-ink font-semibold">
            {t("inbox.workspace.coursesTitle")}
          </h2>
          <p className="inbox-course-hint text-body-dense text-muted-foreground">
            {t(
              dragging
                ? "inbox.workspace.dropHint"
                : canClassify
                  ? "inbox.workspace.courseTargetReady"
                  : "inbox.workspace.coursesHint",
            )}
          </p>
          <div className="ml-auto min-w-0">{children}</div>
          <div className="flex flex-wrap items-center gap-1">
            <Button
              nativeButton={false}
              variant="ghost"
              size="sm"
              render={<Link to="/spaces" />}
            >
              {t("inbox.workspace.allCourses")}
            </Button>
            {!expanded && (
              <>
                <AppTooltip
                  label={t("inbox.workspace.previousCourses")}
                  side="top"
                >
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!scrollState.previous}
                    aria-label={t("inbox.workspace.previousCourses")}
                    onClick={(event) => scrollCourses(-1, event)}
                  >
                    <ArrowLeft aria-hidden="true" />
                  </Button>
                </AppTooltip>
                <AppTooltip label={t("inbox.workspace.nextCourses")} side="top">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!scrollState.next}
                    aria-label={t("inbox.workspace.nextCourses")}
                    onClick={(event) => scrollCourses(1, event)}
                  >
                    <ArrowRight aria-hidden="true" />
                  </Button>
                </AppTooltip>
              </>
            )}
          </div>
          <AppTooltip label={toggleLabel} side="top">
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-0.5 right-8 cursor-pointer"
              aria-label={toggleLabel}
              aria-expanded={expanded}
              onClick={() => toggleTray("size")}
            >
              {expanded ? (
                <Minimize2 aria-hidden="true" />
              ) : (
                <Maximize2 aria-hidden="true" />
              )}
            </Button>
          </AppTooltip>
        </div>
        {isPending ? (
          <p
            role="status"
            className="text-body text-muted-foreground flex items-center gap-2"
          >
            <Spinner aria-hidden="true" />
            {t("sidebar.courses.loading")}
          </p>
        ) : isError ? (
          <p className="text-body text-destructive">
            {t("sidebar.courses.unavailable")}
          </p>
        ) : (
          <div
            ref={trackRef}
            className="inbox-course-grid"
            onScroll={updateScroll}
            role="group"
            aria-label={t("inbox.workspace.coursesTitle")}
          >
            {courses.map((course) => (
              <Button
                key={course.id}
                variant="ghost"
                className="inbox-course-target border-border bg-surface-raised hover:border-inbox-accent hover:bg-inbox-soft hover:text-foreground aria-disabled:hover:border-border aria-disabled:hover:bg-surface-raised h-auto justify-start gap-2 rounded-lg border px-3 py-2"
                data-drop-active={
                  (dragging && hoveredCourse === course.id) || undefined
                }
                data-dragging={dragging || undefined}
                aria-label={t("inbox.workspace.classifyInto", {
                  course: course.name,
                })}
                title={course.name}
                aria-disabled={disabled || (!canClassify && !dragging)}
                onClick={() => {
                  if (!disabled && canClassify) onClassify(course.id);
                }}
                onDragOver={(event) => {
                  if (
                    !dragging ||
                    disabled ||
                    !event.dataTransfer.types.includes(
                      "application/x-knowrealm-inbox",
                    )
                  )
                    return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setHoveredCourse(course.id);
                }}
                onDragLeave={(event) => {
                  if (
                    !event.currentTarget.contains(
                      event.relatedTarget instanceof Node
                        ? event.relatedTarget
                        : null,
                    )
                  )
                    setHoveredCourse(null);
                }}
                onDrop={(event) => {
                  setHoveredCourse(null);
                  if (!dragging || disabled) return;
                  onDrop(event, course.id);
                }}
              >
                <span className="inbox-course-icon">
                  {dragging && hoveredCourse === course.id ? (
                    <FolderOpen aria-hidden="true" className="size-5" />
                  ) : (
                    <Folder aria-hidden="true" className="size-5" />
                  )}
                </span>
                <span
                  className={`text-body text-ink min-w-0 text-left font-medium wrap-anywhere whitespace-normal ${expanded ? "" : "line-clamp-2"}`}
                >
                  {course.name}
                </span>
                <ArrowRight
                  aria-hidden="true"
                  className="inbox-course-arrow size-4 shrink-0"
                />
              </Button>
            ))}
            {courses.length === 0 ? (
              <p className="text-body-dense text-muted-foreground py-4">
                {t("inbox.workspace.createCourse")}
              </p>
            ) : null}
          </div>
        )}
        <p className="text-label text-muted-foreground mt-2 flex items-start gap-2 pl-8">
          <Info aria-hidden="true" className="size-4 shrink-0" />
          {t("inbox.workspace.classifyNotice")}
        </p>
      </div>
      <AppTooltip label={visibilityLabel} side="top">
        <Button
          variant={hidden ? "outline" : "ghost"}
          size={hidden ? "sm" : "icon"}
          className={
            hidden
              ? "absolute top-1 right-1 cursor-pointer"
              : "absolute top-3.5 right-4 cursor-pointer"
          }
          aria-label={visibilityLabel}
          aria-expanded={!hidden}
          onClick={() => toggleTray("visibility")}
        >
          {hidden ? (
            <>
              <ChevronUp aria-hidden="true" />
              {visibilityLabel}
            </>
          ) : (
            <ChevronDown aria-hidden="true" />
          )}
        </Button>
      </AppTooltip>
    </section>
  );
}
