import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { CreateDocumentButton } from "@/features/documents/CreateDocumentButton";
import { itemKey, type WorkbenchItem } from "@/features/workbench/api";
import {
  itemIcons,
  itemStatus,
  itemTitle,
} from "@/features/workbench/itemLabels";

export function WorkbenchDirectory({
  items,
  focused,
  sessionId,
  openItem,
  width,
}: {
  items: WorkbenchItem[];
  focused: string | null;
  sessionId: string;
  openItem: (key: string) => void;
  width: number;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const filtered = items.filter((item) =>
    itemTitle(item, t).toLowerCase().includes(query),
  );
  return (
    <nav
      aria-label={t("chat.workbench.directory")}
      className="workbench-directory flex min-h-0 shrink-0 flex-col gap-3 px-3 py-4"
      style={{ width: `${width}rem` }}
    >
      <h2 className="text-ink-strong px-1 font-semibold">
        {t("chat.workbench.directory")}
      </h2>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
        />
        <Input
          type="search"
          value={search}
          placeholder={t("chat.workbench.catalog.search")}
          aria-label={t("chat.workbench.catalog.search")}
          className="h-9 rounded-md pl-8"
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              !event.nativeEvent.isComposing &&
              search
            ) {
              event.stopPropagation();
              setSearch("");
            }
          }}
        />
      </div>
      <CreateDocumentButton sessionId={sessionId} onOpen={openItem} />
      <div className="-mx-2 min-h-0 overflow-y-auto overscroll-contain px-2">
        {query && !filtered.length && (
          <p
            role="status"
            className="text-muted-foreground text-body py-4 text-center"
          >
            {t("chat.workbench.catalog.noResults")}
          </p>
        )}
        {(["document", "goal", "plan", "activity"] as const).map((group) => {
          const entries = filtered.filter(({ kind }) =>
            group === "activity"
              ? kind === "proposal" || kind === "generation" || kind === "run"
              : kind === group,
          );
          if (!entries.length) return null;
          return (
            <Collapsible
              key={`${group}-${!!query}`}
              defaultOpen
              className="mb-4"
            >
              <CollapsibleTrigger className="text-ink-strong text-body hover:bg-muted flex w-full cursor-pointer items-center gap-1.5 rounded-sm px-1 py-2 font-semibold aria-expanded:[&>svg]:rotate-0">
                <ChevronDown
                  aria-hidden="true"
                  className="size-3.5 -rotate-90 motion-safe:transition-transform"
                />
                {group === "activity"
                  ? t("chat.workbench.catalog.activity")
                  : t(`chat.workbench.kind.${group}`)}
                <span className="text-label text-muted-foreground bg-surface-strong ml-1 min-w-5 rounded-sm px-1 font-medium tabular-nums">
                  {entries.length}
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                {entries.map((item) => {
                  const Icon = itemIcons[item.kind];
                  const title = itemTitle(item, t);
                  const status = itemStatus(item, t);
                  return (
                    <Button
                      key={itemKey(item)}
                      variant="ghost"
                      className="workbench-directory-item text-ink aria-current:text-ink-strong focus-visible:ring-workbench-accent my-0.5 h-auto min-h-9 w-full cursor-pointer justify-start gap-2 rounded-sm px-2 py-2 text-left aria-current:font-semibold"
                      aria-current={
                        focused === itemKey(item) ? "true" : undefined
                      }
                      title={`${title} (${status})`}
                      onClick={() => openItem(itemKey(item))}
                    >
                      <Icon aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="line-clamp-2 wrap-anywhere whitespace-normal">
                          {title}
                        </span>
                        <span
                          className={
                            group === "document"
                              ? "sr-only"
                              : "text-muted-foreground text-label block truncate font-normal"
                          }
                        >
                          {group === "activity" &&
                            t(`chat.workbench.kind.${item.kind}`)}{" "}
                          {status}
                        </span>
                      </span>
                    </Button>
                  );
                })}
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </div>
    </nav>
  );
}
