// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { DocumentLibrary } from "@/features/documents/DocumentLibrary";
import { DocumentHistory } from "@/features/documents/DocumentHistory";
import { CreateDocumentButton } from "@/features/documents/CreateDocumentButton";
import { documentListKey } from "@/features/documents/api";
import { workbenchKey } from "@/features/workbench/api";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { renderWithQuery } from "@/test/test-utils";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

const document = {
  id: "shared",
  title: "跨对话的同一稿",
  revision: 3,
  course_id: null,
  updated_at: "2026-11-04T00:00:00Z",
  deleted_at: null,
};

it("新建成功后重新打开列表能立即看到文稿", async () => {
  let created = false;
  let createRequest: unknown;
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents`, () =>
      HttpResponse.json({
        items: created ? [document] : [],
        total: created ? 1 : 0,
      }),
    ),
    http.post(
      `${TEST_SIDECAR_URL}/api/workspace-documents`,
      async ({ request }) => {
        createRequest = await request.json();
        created = true;
        return HttpResponse.json(document);
      },
    ),
  );
  const open = vi.fn();
  const view = renderWithQuery(
    <>
      <CreateDocumentButton sessionId="chat-B" onOpen={open} />
      <DocumentLibrary sessionId="chat-B" onOpen={open} />
    </>,
  );
  view.queryClient.setQueryDefaults(documentListKey, { staleTime: 60_000 });
  view.queryClient.setQueryData(workbenchKey("chat-B"), {
    unavailable: false,
    items: [
      { kind: "document", id: "old", title: "未命名工作稿" },
      { kind: "document", id: "numbered", title: "未命名工作稿3" },
      { kind: "goal", id: "goal", title: "学习目标" },
    ],
  });
  view.queryClient.setQueryData(
    [...documentListKey, "CURRENT", "", "chat-B", 0],
    {
      items: [],
      total: 0,
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "新建工作稿" }));
  await waitFor(() => expect(open).toHaveBeenCalledWith("document:shared"));
  expect(createRequest).toMatchObject({ title: "未命名工作稿4" });
  fireEvent.click(screen.getByRole("button", { name: "工作稿" }));
  expect(await screen.findByText(document.title)).toBeVisible();
});

it("从全部列表搜索并在当前对话打开同一稿件", async () => {
  const open = vi.fn();
  const requests: URL[] = [];
  let management: unknown;
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents`, ({ request }) => {
      const url = new URL(request.url);
      requests.push(url);
      return HttpResponse.json({
        items: url.searchParams.get("scope") === "ALL" ? [document] : [],
        total: url.searchParams.get("scope") === "ALL" ? 1 : 0,
      });
    }),
    http.post(
      `${TEST_SIDECAR_URL}/api/workspace-documents/shared/manage`,
      async ({ request }) => {
        management = await request.json();
        return HttpResponse.json({
          document_id: "shared",
          revision: 4,
          action: "link",
          deleted: false,
        });
      },
    ),
  );
  renderWithQuery(<DocumentLibrary sessionId="chat-B" onOpen={open} />);
  fireEvent.click(screen.getByRole("button", { name: "工作稿" }));
  expect(await screen.findByText("没有找到工作稿")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "全部" }));
  expect(await screen.findByText(document.title)).toBeVisible();
  fireEvent.change(screen.getByRole("textbox", { name: "搜索标题" }), {
    target: { value: "跨对话" },
  });
  await waitFor(() =>
    expect(requests[requests.length - 1]?.searchParams.get("query")).toBe(
      "跨对话",
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "打开工作稿" }));
  await waitFor(() => expect(open).toHaveBeenCalledWith("document:shared"));
  expect(management).toEqual(
    expect.objectContaining({
      action: "link",
      base_revision: 3,
      session_id: "chat-B",
    }),
  );
});

it("恢复误删失败后保留条目，重试沿用同一请求身份", async () => {
  let attempts = 0;
  const requestIds: unknown[] = [];
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents`, () =>
      HttpResponse.json({
        items:
          attempts >= 2
            ? []
            : [{ ...document, deleted_at: document.updated_at }],
        total: attempts >= 2 ? 0 : 1,
      }),
    ),
    http.post(
      `${TEST_SIDECAR_URL}/api/workspace-documents/shared/manage`,
      async ({ request }) => {
        const body = (await request.json()) as { request_id: string };
        requestIds.push(body.request_id);
        attempts++;
        return attempts === 1
          ? HttpResponse.json(
              { detail: "临时保存失败", code: "INTERNAL_ERROR" },
              { status: 500 },
            )
          : HttpResponse.json({
              document_id: "shared",
              revision: 4,
              action: "restore",
              deleted: false,
            });
      },
    ),
  );
  renderWithQuery(<DocumentLibrary />);
  fireEvent.click(screen.getByRole("button", { name: "工作稿" }));
  fireEvent.click(screen.getByRole("button", { name: "已删除" }));
  fireEvent.click(await screen.findByRole("button", { name: "恢复" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByText(document.title)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "恢复" }));
  await screen.findByText("没有找到工作稿");
  expect(requestIds).toHaveLength(2);
  expect(requestIds[0]).toBe(requestIds[1]);
});

it("历史预览读取指定修订，恢复时带当前基础修订", async () => {
  let management: unknown;
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/shared/history`, () =>
      HttpResponse.json([
        {
          title: "历史A",
          revision: 2,
          reason: "checkpoint",
          created_at: document.updated_at,
        },
      ]),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/workspace-documents/shared/revisions/2`,
      () =>
        HttpResponse.json({
          ...document,
          title: "历史A",
          revision: 2,
          format_version: 1,
          body: [{ id: "p-A", type: "p", children: [{ text: "当时的内容A" }] }],
        }),
    ),
    http.post(
      `${TEST_SIDECAR_URL}/api/workspace-documents/shared/manage`,
      async ({ request }) => {
        management = await request.json();
        return HttpResponse.json({
          document_id: "shared",
          revision: 4,
          action: "restore_revision",
          deleted: false,
        });
      },
    ),
  );
  renderWithQuery(
    <DocumentHistory documentId="shared" revision={3} disabled={false} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "历史" }));
  fireEvent.click(await screen.findByRole("button", { name: /历史A.*r.*2/ }));
  expect(await screen.findByText("当时的内容A")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "恢复此版本" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(management).toEqual(
    expect.objectContaining({
      action: "restore_revision",
      base_revision: 3,
      revision: 2,
    }),
  );
});
