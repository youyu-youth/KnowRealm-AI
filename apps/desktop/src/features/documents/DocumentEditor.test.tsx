// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { DocumentEditor } from "@/features/documents/DocumentEditor";
import { DocumentLibrary } from "@/features/documents/DocumentLibrary";
import { documentKey, documentListKey } from "@/features/documents/api";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { renderWithQuery } from "@/test/test-utils";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

it("打开末尾只有代码块的旧文稿，预留正文段落且不标记未保存", async () => {
  const document = {
    id: "code-tail",
    title: "代码工作稿",
    body: [
      {
        id: "code",
        type: "code_block",
        children: [
          {
            id: "line",
            type: "code_line",
            children: [{ text: "const x = 1" }],
          },
        ],
      },
    ],
    format_version: 1,
    revision: 1,
  };
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/${document.id}`, () =>
      HttpResponse.json(document),
    ),
  );
  renderWithQuery(<DocumentEditor documentId={document.id} />);
  const body = await screen.findByRole("textbox", { name: "文稿正文" });
  const paragraph = within(body).getByRole("paragraph");
  expect(paragraph.previousElementSibling).toHaveTextContent("const x = 1");
  expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
});

it("已应用的 AI 修改可以在文稿中撤销", async () => {
  const document = {
    id: "ai-edit",
    title: "工作稿",
    body: [
      { id: "edited", type: "p", children: [{ text: "原段落", bold: true }] },
      { id: "kept", type: "p", children: [{ text: "保留段落" }] },
    ],
    format_version: 1,
    revision: 2,
  };
  const key = documentKey(document.id);
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/${document.id}`, () =>
      HttpResponse.json(document),
    ),
  );
  const { queryClient } = renderWithQuery(
    <DocumentEditor documentId={document.id} />,
  );
  const editor = await screen.findByRole("textbox", { name: "文稿正文" });
  expect(editor).toHaveTextContent("原段落");
  const body = [
    { ...document.body[0], children: [{ text: "精简段落", bold: true }] },
    document.body[1],
  ];
  act(() => {
    queryClient.setQueryData(key, {
      ...document,
      ai_edit: true,
      body,
      revision: 3,
      payload: { title: document.title, body, format_version: 1 },
    });
  });
  await waitFor(() => expect(editor).toHaveTextContent("精简段落"));
  fireEvent.click(screen.getByRole("button", { name: "撤销" }));
  await waitFor(() => expect(editor).toHaveTextContent("原段落"));
  expect(editor).toHaveTextContent("保留段落");
  expect(screen.getByText("未保存")).toBeVisible();
});

it.each([500, 409])("保存失败（%s）保留提示，重试最新编辑", async (status) => {
  let document = {
    id: "doc-1",
    title: "原始工作稿",
    body: [{ id: "node-1", type: "p", children: [{ text: "中文正文" }] }],
    format_version: 1,
    revision: 1,
    course_id: null,
    session_id: null,
    created_at: "2026-11-04T00:00:00Z",
    updated_at: "2026-11-04T00:00:00Z",
  };
  let fail = true;
  const revisions: number[] = [];
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/doc-1`, () =>
      HttpResponse.json(document),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/workspace-documents/doc-1`,
      async ({ request }) => {
        const body = (await request.json()) as typeof document & {
          base_revision: number;
        };
        revisions.push(body.base_revision);
        if (fail)
          return HttpResponse.json(
            {
              code:
                status === 409
                  ? "WORKSPACE_DOCUMENT_REVISION_CONFLICT"
                  : "INTERNAL_ERROR",
              detail: "保存失败",
            },
            { status },
          );
        document = {
          ...document,
          title: body.title,
          body: body.body,
          revision: document.revision + 1,
        };
        return HttpResponse.json(document);
      },
    ),
  );
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents`, () =>
      HttpResponse.json({ items: [document], total: 1 }),
    ),
  );
  const view = renderWithQuery(
    <>
      <DocumentLibrary sessionId="chat-B" onOpen={vi.fn()} />
      <DocumentEditor documentId="doc-1" />
    </>,
  );
  view.queryClient.setQueryDefaults(documentListKey, { staleTime: 60_000 });
  view.queryClient.setQueryData(
    [...documentListKey, "CURRENT", "", "chat-B", 0],
    {
      items: [document],
      total: 1,
    },
  );
  const title = await screen.findByRole("textbox", { name: "标题" });
  expect(
    await screen.findByRole("textbox", { name: "文稿正文" }),
  ).toHaveTextContent("中文正文");
  fireEvent.change(title, { target: { value: "未丢失的编辑" } });
  expect(screen.getByText("未保存")).toBeVisible();
  expect(revisions).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  expect(await screen.findByText("保存失败")).toBeVisible();
  expect(title).toHaveValue("未丢失的编辑");
  expect(screen.getByRole("button", { name: "管理" })).toBeDisabled();
  const alert = screen.getByRole("alert");
  fireEvent.change(title, { target: { value: "未丢失的编辑 更多内容" } });
  expect(screen.getByRole("alert")).toBe(alert);
  expect(alert).toBeVisible();
  expect(title).toHaveValue("未丢失的编辑 更多内容");
  expect(revisions).toEqual([1]);
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "重试保存" }));
  expect(await screen.findByText("已保存 r2")).toBeVisible();
  expect(revisions).toEqual([1, 1]);
  fireEvent.click(screen.getByRole("button", { name: "工作稿" }));
  expect(await screen.findByText("未丢失的编辑 更多内容")).toBeVisible();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  fireEvent.click(screen.getByRole("button", { name: "预览" }));
  await waitFor(() =>
    expect(screen.getByLabelText("文稿正文")).toHaveAttribute(
      "contenteditable",
      "false",
    ),
  );
  view.unmount();
  renderWithQuery(<DocumentEditor documentId="doc-1" />);
  expect(await screen.findByRole("textbox", { name: "标题" })).toHaveValue(
    "未丢失的编辑 更多内容",
  );
  expect(document.body[0].id).toBe("node-1");
});

it("未知节点只读呈现，修改标题不会删去未知正文", async () => {
  const body = [
    {
      id: "future-1",
      type: "future",
      custom: { v: 2 },
      children: [{ text: "保留内容" }],
    },
  ];
  const document = {
    id: "future",
    title: "未来稿",
    body,
    format_version: 1,
    revision: 1,
    course_id: null,
    session_id: null,
    created_at: "2026-11-04T00:00:00Z",
    updated_at: "2026-11-04T00:00:00Z",
  };
  let received: unknown;
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/future`, () =>
      HttpResponse.json(document),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/workspace-documents/future`,
      async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ ...document, title: "改标题", revision: 2 });
      },
    ),
  );
  renderWithQuery(<DocumentEditor documentId="future" />);
  expect(await screen.findByText(/包含暂不支持的内容/)).toBeVisible();
  expect(
    screen.queryByRole("textbox", { name: "文稿正文" }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "标题" }), {
    target: { value: "改标题" },
  });
  expect(received).toBeUndefined();
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await screen.findByText("已保存 r2");
  expect(received).toEqual({
    base_revision: 1,
    title: "改标题",
    body,
    format_version: 1,
  });
});

it("恢复历史后同步标题和正文，不把外部替换误当作人工输入保存", async () => {
  const original = {
    id: "history-source",
    title: "后来编辑的B",
    revision: 3,
    format_version: 1,
    body: [{ id: "node-B", type: "p", children: [{ text: "当前B正文" }] }],
    course_id: null,
    session_id: null,
    created_at: "2026-11-04T00:00:00Z",
    updated_at: "2026-11-04T00:00:00Z",
  };
  const history = {
    ...original,
    title: "历史A",
    revision: 2,
    body: [{ id: "node-A", type: "p", children: [{ text: "恢复A正文" }] }],
  };
  let current = original;
  const write = vi.fn();
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/history-source`, () =>
      HttpResponse.json(current),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/workspace-documents/history-source/history`,
      () =>
        HttpResponse.json([
          {
            revision: 2,
            title: "历史A",
            reason: "checkpoint",
            created_at: original.created_at,
          },
        ]),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/workspace-documents/history-source/revisions/2`,
      () => HttpResponse.json(history),
    ),
    http.post(
      `${TEST_SIDECAR_URL}/api/workspace-documents/history-source/manage`,
      () => {
        current = { ...history, revision: 4 };
        return HttpResponse.json({
          document_id: current.id,
          revision: 4,
          action: "restore_revision",
          deleted: false,
        });
      },
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/workspace-documents/history-source`,
      async ({ request }) => {
        write(await request.json());
        return HttpResponse.json(
          {
            detail: "不应触发保存",
            code: "WORKSPACE_DOCUMENT_REVISION_CONFLICT",
          },
          { status: 409 },
        );
      },
    ),
  );
  renderWithQuery(<DocumentEditor documentId="history-source" />);
  expect(await screen.findByRole("textbox", { name: "标题" })).toHaveValue(
    "后来编辑的B",
  );
  fireEvent.click(screen.getByRole("button", { name: "历史" }));
  fireEvent.click(await screen.findByRole("button", { name: /历史A.*r.*2/ }));
  await screen.findByText("恢复A正文");
  fireEvent.click(screen.getByRole("button", { name: "恢复此版本" }));
  expect(await screen.findByText("已保存 r4")).toBeVisible();
  expect(screen.getByRole("textbox", { name: "标题" })).toHaveValue("历史A");
  expect(screen.getByRole("textbox", { name: "文稿正文" })).toHaveTextContent(
    "恢复A正文",
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "管理" })).toBeEnabled(),
  );
  expect(write).not.toHaveBeenCalled();
});
