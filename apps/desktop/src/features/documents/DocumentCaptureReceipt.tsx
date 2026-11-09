import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { CaptureBatchAccepted } from "@/features/document-import/api/captureBatches";
import { recordKeys } from "@/features/records/api/keys";
import { recordApi } from "@/features/records/api/records";
import { ApiError } from "@/services/http/client";

export function DocumentCaptureReceipt({
  batch,
}: {
  batch: CaptureBatchAccepted;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const id = batch.record_id;
  const [connected, setConnected] = useState(false);
  const jobs = useQuery({
    queryKey: recordKeys.jobs(id),
    queryFn: () => recordApi.getJobs(id),
    refetchInterval: (query) => {
      if (
        connected ||
        (query.state.error instanceof ApiError &&
          query.state.error.status === 404)
      )
        return false;
      const current = query.state.data?.jobs.filter((job) =>
        batch.job_ids.includes(job.id),
      );
      return current?.some(
        (job) => job.status === "FAILED" || job.status === "CANCELLED",
      ) ||
        (current?.length === batch.job_ids.length &&
          current.every((job) => job.status === "SUCCEEDED"))
        ? false
        : 2_000;
    },
  });
  const current = jobs.data?.jobs.filter((job) =>
    batch.job_ids.includes(job.id),
  );
  const completed =
    current?.length === batch.job_ids.length &&
    current.every((job) => job.status === "SUCCEEDED");
  const transcript = useQuery({
    queryKey: recordKeys.transcript(id),
    queryFn: () => recordApi.getTranscript(id),
    enabled: completed && !jobs.isError,
    refetchInterval: (query) =>
      connected || query.state.data?.status === "READY" ? false : 2_000,
  });
  const removed = jobs.error instanceof ApiError && jobs.error.status === 404;
  const failed = current?.some((job) => job.status === "FAILED");
  const cancelled = current?.some((job) => job.status === "CANCELLED");
  const readable = completed && transcript.data?.status === "READY";
  const terminal = removed || failed || cancelled || readable;
  useEffect(() => {
    if (terminal) return;
    const controller = new AbortController();
    void recordApi
      .subscribe(
        id,
        controller.signal,
        () => setConnected(true),
        () => {
          void client.invalidateQueries({ queryKey: recordKeys.jobs(id) });
          void client.invalidateQueries({
            queryKey: recordKeys.transcript(id),
          });
        },
      )
      .catch(() => {
        if (!controller.signal.aborted) setConnected(false);
      });
    return () => controller.abort();
  }, [client, id, terminal]);
  let status = "accepted";
  if (removed) status = "captureRemoved";
  else if (jobs.isError || transcript.isError) status = "captureUnavailable";
  else if (readable) status = "readable";
  else if (failed) status = "captureFailed";
  else if (cancelled) status = "captureCancelled";
  else if (current?.some((job) => job.waiting_reason))
    status = "captureWaiting";
  else if (
    current?.some(
      (job) => job.status === "RUNNING" || job.status === "SUCCEEDED",
    )
  )
    status = "processing";

  return (
    <div className="text-label text-muted-foreground flex flex-wrap items-center gap-x-2">
      <span role="status">{t(`documents.files.${status}`)}</span>
      {!removed ? (
        <Link
          to="/records/$recordId"
          params={{ recordId: id }}
          search={{ tab: "transcript" }}
          className="text-learning-foreground underline underline-offset-2"
        >
          {t("documents.files.openRecord")}
        </Link>
      ) : null}
    </div>
  );
}
