import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";

export function WorkbenchOutline({ documentId }: { documentId: string }) {
  const { t } = useTranslation();
  const workspace = useWorkbench();
  const [headings, setHeadings] = useState<HTMLElement[]>([]);
  const key = `document:${documentId}`;
  useEffect(() => {
    const sheet = document.getElementById(`workbench-${key}`);
    if (!sheet) return;
    // 从编辑器读取，包含还未保存的标题。
    const read = () =>
      setHeadings(
        Array.from(
          sheet.querySelectorAll<HTMLElement>(
            ".workbench-prose :is(h1,h2,h3,h4,h5,h6)",
          ),
        ).filter((heading) => heading.textContent?.trim()),
      );
    read();
    const observer = new MutationObserver(read);
    observer.observe(sheet, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, [key]);

  return headings.length ? (
    <nav aria-label={t("chat.workbench.outline")}>
      {headings.map((heading, index) => (
        <Button
          key={index}
          variant="ghost"
          className="text-ink h-auto w-full cursor-pointer justify-start py-2 text-left"
          onClick={() => {
            workspace?.openItem(key);
            requestAnimationFrame(() =>
              heading.scrollIntoView({ block: "start" }),
            );
          }}
        >
          <span
            className="line-clamp-2 wrap-anywhere whitespace-normal"
            style={{
              paddingInlineStart: `${Number(heading.tagName.slice(1)) - 1}em`,
            }}
          >
            {heading.textContent}
          </span>
        </Button>
      ))}
    </nav>
  ) : (
    <p className="text-muted-foreground text-body px-2">
      {t("chat.workbench.noHeadings")}
    </p>
  );
}
