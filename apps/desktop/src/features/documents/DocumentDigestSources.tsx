import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useOpenCitation } from "@/features/chat/useOpenCitation";
import {
  documentApi,
  documentDigestSourcesKey,
} from "@/features/documents/api";
import { useWorkbench } from "@/features/workbench/WorkbenchContext";

export function DocumentDigestSources({ documentId }: { documentId: string }) {
  const { t, i18n } = useTranslation();
  const workspace = useWorkbench();
  const openCitation = useOpenCitation();
  const query = useQuery({
    queryKey: documentDigestSourcesKey(documentId),
    queryFn: () => documentApi.digestSources(documentId),
    staleTime: 0,
  });
  const time = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  if (query.isError)
    return (
      <p role="alert" className="text-label text-destructive px-3">
        {query.error.message}
      </p>
    );
  if (!query.data?.length) return null;
  return (
    <details className="border-border-subtle border-b px-3 py-2">
      <summary
        className="text-label cursor-pointer"
        onClick={() => void query.refetch()}
      >
        {t("chat.digest.sources")}
      </summary>
      {query.data.map((range) => (
        <div className="my-2 grid min-w-0 gap-1" key={range.turn_id}>
          <p className="text-label text-muted-foreground">
            {t("chat.digest.sourceRange", {
              revision: range.revision,
              count: range.messages.length,
            })}
          </p>
          <ul className="grid gap-1">
            {range.messages.map((source) => {
              const label = `${t(`chat.digest.role.${source.role}`)} ${time.format(new Date(source.created_at))}`;
              return (
                <li
                  key={source.message_id}
                  className="text-label flex min-w-0 flex-wrap items-center gap-x-2"
                >
                  {source.available ? (
                    <Link
                      to="/chat/$sessionId"
                      params={{ sessionId: range.session_id }}
                      search={{
                        message: source.message_id,
                        returnDocument: documentId,
                        returnSession: workspace?.sessionId,
                      }}
                      className="text-primary cursor-pointer underline underline-offset-4"
                      onClick={() =>
                        workspace?.rememberPosition?.(`document:${documentId}`)
                      }
                    >
                      {label}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">
                      {label} /{" "}
                      {t(
                        `errors.${source.error_code}`,
                        t("documents.excerpts.unavailable"),
                      )}
                    </span>
                  )}
                  {source.citations.map((citation) => (
                    <Button
                      key={citation.index}
                      size="xs"
                      variant="ghost"
                      className="h-auto max-w-full whitespace-normal"
                      onClick={() => openCitation(citation)}
                    >
                      {citation.title ??
                        citation.record_title ??
                        t("chat.digest.citation", { index: citation.index })}
                    </Button>
                  ))}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </details>
  );
}
