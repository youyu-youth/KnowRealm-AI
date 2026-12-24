import { useEffect, useEffectEvent, useState } from "react";
import { ChatMarkdown } from "@/features/chat/ChatMarkdown";

export function StreamingAnswer({
  content,
  isStreaming,
}: {
  content: string;
  isStreaming: boolean;
}) {
  // 首屏和恢复快照直接展示，只平滑后续追加的正文。
  const [shown, setShown] = useState(content);
  const [reduceMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const pending = isStreaming && !reduceMotion && shown !== content;
  if (pending && !content.startsWith(shown)) setShown(content);

  const advance = useEffectEvent(() => {
    // 积压越多，每次显示越多。切分时保留完整的 UTF-16 代理对。
    setShown((current) => {
      const remaining = content.length - current.length;
      let end = current.length + Math.ceil(remaining / 3);
      const last = content.charCodeAt(end - 1);
      if (last >= 0xd800 && last <= 0xdbff) end++;
      return content.slice(0, end);
    });
  });

  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(advance, 25);
    return () => window.clearInterval(timer);
  }, [pending]);

  return (
    <ChatMarkdown content={pending ? shown : content} streaming={isStreaming} />
  );
}
