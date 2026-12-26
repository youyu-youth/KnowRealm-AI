import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  edge?: "left" | "right";
  onPreview: (value: number) => void;
  onCommit: (value: number) => void;
};

export function WorkbenchResizeHandle({
  label,
  value,
  min,
  max,
  defaultValue,
  edge = "right",
  onPreview,
  onCommit,
}: Props) {
  const direction = edge === "left" ? -1 : 1;
  const handle = useRef<HTMLButtonElement>(null);
  const drag = useRef<{
    id: number;
    x: number;
    width: number;
    current: number;
    rem: number;
  } | null>(null);
  const commit = useRef(onCommit);
  useEffect(() => {
    commit.current = onCommit;
  }, [onCommit]);
  useEffect(() => {
    const stop = () => {
      const current = drag.current;
      if (!current) return;
      drag.current = null;
      if (handle.current?.hasPointerCapture(current.id))
        handle.current.releasePointerCapture(current.id);
      commit.current(current.current);
    };
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("blur", stop);
      stop();
    };
  }, []);
  const clamp = (next: number) => Math.max(min, Math.min(max, next));
  const stop = () => {
    const current = drag.current;
    drag.current = null;
    if (!current) return;
    if (handle.current?.hasPointerCapture(current.id))
      handle.current.releasePointerCapture(current.id);
    onCommit(current.current);
  };
  return (
    <Button
      ref={handle}
      role="separator"
      variant="ghost"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      className="before:bg-border-subtle hover:before:bg-workbench-accent focus-visible:before:bg-workbench-accent active:before:bg-workbench-accent relative z-10 -mx-1 h-full w-2 shrink-0 cursor-col-resize touch-none rounded-none border-0 bg-transparent p-0 transition-colors before:pointer-events-none before:absolute before:inset-y-0 before:left-1/2 before:w-px before:transition-colors hover:bg-transparent active:translate-y-0 motion-reduce:transition-none motion-reduce:before:transition-none dark:hover:bg-transparent"
      onDoubleClick={() => onCommit(clamp(defaultValue))}
      onPointerDown={(event) => {
        if (event.button !== 0 || event.isPrimary === false) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          width: value,
          current: value,
          rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
        };
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current || current.id !== event.pointerId) return;
        current.current = clamp(
          current.width +
            ((event.clientX - current.x) / current.rem) * direction,
        );
        onPreview(current.current);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          stop();
          return;
        }
        const next = {
          ArrowLeft: value - direction,
          ArrowRight: value + direction,
          Home: min,
          End: max,
        }[event.key];
        if (next == null) return;
        event.preventDefault();
        onCommit(clamp(next));
      }}
    />
  );
}
