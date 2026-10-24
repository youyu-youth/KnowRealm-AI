import { useEffect, useRef, type RefObject } from "react";
import { useWorkbenchStore } from "@/features/chat/workbench/workbenchStore";

export function useWorkbenchScroll(
  surface: RefObject<HTMLDivElement | null>,
  content: RefObject<HTMLDivElement | null>,
  sessionId: string,
  savedScroll: number,
  ready: boolean,
) {
  const position = useRef(savedScroll);
  const restoring = useRef(true);
  const update = useWorkbenchStore((state) => state.update);
  useEffect(() => {
    const element = surface.current;
    const body = content.current;
    if (!element || !body || !ready) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => update(sessionId, { scroll: position.current });
    const flush = () => {
      if (!restoring.current) position.current = element.scrollTop;
      save();
    };
    const restore = () => {
      if (!restoring.current) return;
      element.scrollTo?.({ top: position.current, behavior: "instant" });
      if (element.scrollTop >= position.current) restoring.current = false;
    };
    const userIntent = () => {
      restoring.current = false;
    };
    const scroll = () => {
      if (restoring.current) return;
      position.current = element.scrollTop;
      clearTimeout(timer);
      timer = setTimeout(save, 200);
    };
    const observer = new ResizeObserver(restore);
    observer.observe(body);
    restore();
    element.addEventListener("scroll", scroll);
    element.addEventListener("wheel", userIntent, { passive: true });
    element.addEventListener("pointerdown", userIntent);
    element.addEventListener("keydown", userIntent);
    window.addEventListener("pagehide", flush);
    return () => {
      clearTimeout(timer);
      save();
      observer.disconnect();
      element.removeEventListener("scroll", scroll);
      element.removeEventListener("wheel", userIntent);
      element.removeEventListener("pointerdown", userIntent);
      element.removeEventListener("keydown", userIntent);
      window.removeEventListener("pagehide", flush);
    };
  }, [surface, content, ready, sessionId, update]);
}
