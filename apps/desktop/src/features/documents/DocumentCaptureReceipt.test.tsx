// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { DocumentCaptureReceipt } from "@/features/documents/DocumentCaptureReceipt";
import { recordKeys } from "@/features/records/api/keys";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { server } from "@/mocks/server";
import { renderWithQuery } from "@/test/test-utils";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

it("受理和处理完成都不冒充正文可读取", async () => {
  let status = "PENDING";
  let published = false;
  let transcriptReads = 0;
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/records/record/events`,
      () => new HttpResponse(null, { status: 503 }),
    ),
    http.get(`${TEST_SIDECAR_URL}/api/records/record/jobs`, () =>
      HttpResponse.json({ jobs: [{ id: "parse", status }] }),
    ),
    http.get(`${TEST_SIDECAR_URL}/api/records/record/transcript`, () => {
      transcriptReads++;
      return HttpResponse.json(
        published
          ? { status: "READY", transcript: { content: "解析后的正文" } }
          : { status: "NOT_READY", transcript: null },
      );
    }),
  );
  const root = createRootRoute({
    component: () => (
      <DocumentCaptureReceipt
        batch={{ record_id: "record", job_ids: ["parse"] }}
      />
    ),
  });
  const record = createRoute({
    getParentRoute: () => root,
    path: "/records/$recordId",
  });
  const router = createRouter({
    routeTree: root.addChildren([record]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const { queryClient } = renderWithQuery(<RouterProvider router={router} />);

  expect(await screen.findByText("导入已受理，等待处理")).toBeVisible();
  expect(transcriptReads).toBe(0);
  status = "RUNNING";
  await queryClient.invalidateQueries({ queryKey: recordKeys.jobs("record") });
  expect(await screen.findByText("正在处理导入文件")).toBeVisible();
  expect(transcriptReads).toBe(0);
  status = "SUCCEEDED";
  await queryClient.invalidateQueries({ queryKey: recordKeys.jobs("record") });
  await waitFor(() => expect(transcriptReads).toBeGreaterThan(0));
  expect(screen.queryByText("导入正文已可读取")).not.toBeInTheDocument();
  published = true;
  await queryClient.invalidateQueries({
    queryKey: recordKeys.transcript("record"),
  });
  expect(await screen.findByText("导入正文已可读取")).toBeVisible();
  expect(screen.getByRole("link", { name: "查看导入记录" })).toHaveAttribute(
    "href",
    "/records/record?tab=transcript",
  );
});
