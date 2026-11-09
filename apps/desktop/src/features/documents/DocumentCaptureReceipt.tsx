import { useQuery } from "@tanstack/react-query";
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
  const id = batch.record_id;
  const jobs = useQuery({
    queryKey: recordKeys.jobs(id),
    queryFn: () => recordApi.getJobs(id),
    refetchInterval: (query) => {
      if (
        query.state.error instanceof ApiError &&
        query.state.error.status === 404
      )
        return false;
      const current = query.state.data?.jobs.filter((job) =>
        batch.job_ids.includes(job.id),
      );
      return current?.length === batch.job_ids.length &&
        current.every(
          (job) =>
            job.status === "SUCCEEDED" ||
            job.status === "CANCELLED" ||
            job.status === "FAILED",
        )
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
      query.state.data?.status === "READY" || query.state.error ? false : 2_000,
  });
  const removed = jobs.error instanceof ApiError && jobs.error.status === 404;
  let status = "accepted";
  if (removed) status = "captureRemoved";
  else if (jobs.isError || transcript.isError) status = "captureUnavailable";
  else if (transcript.data?.status === "READY" && completed)
    status = "readable";
  else if (current?.some((job) => job.status === "FAILED"))
    status = "captureFailed";
  else if (current?.some((job) => job.status === "CANCELLED"))
    status = "captureCancelled";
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
