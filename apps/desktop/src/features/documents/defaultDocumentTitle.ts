import type { QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { workbenchQuery, type WorkbenchItem } from "@/features/workbench/api";

export function defaultDocumentTitle(items: WorkbenchItem[], t: TFunction) {
  const documents = items.filter((item) => item.kind === "document");
  const titles = new Set(documents.map((document) => document.title));
  let number = documents.length + 1;
  let title = t("documents.untitledNumbered", { number });
  while (titles.has(title)) {
    number++;
    title = t("documents.untitledNumbered", { number });
  }
  return title;
}

export async function loadDefaultDocumentTitle(
  client: QueryClient,
  sessionId: string,
  t: TFunction,
) {
  const query = workbenchQuery(sessionId);
  const cached = client.getQueryData<Awaited<ReturnType<typeof query.queryFn>>>(
    query.queryKey,
  );
  const items = cached?.items ?? (await client.fetchQuery(query)).items;
  return defaultDocumentTitle(items, t);
}
