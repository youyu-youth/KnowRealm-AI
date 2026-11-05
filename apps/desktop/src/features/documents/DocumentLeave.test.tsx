// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";
import { DocumentEditor } from "@/features/documents/DocumentEditor";
import { DocumentLeaveProvider } from "@/features/documents/DocumentLeaveProvider";
import { DocumentNavigationGuard } from "@/features/documents/DocumentNavigationGuard";
import { useDocumentLeave } from "@/features/documents/useDocumentLeave";
import { documentKey } from "@/features/documents/api";
import { pendingDocument } from "@/features/documents/documentDraft";
import { renderWithQuery } from "@/test/test-utils";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

const makeDocument = (id: string) => ({
  id,
  title: `工作稿${id}`,
  revision: 1,
  format_version: 1,
  body: [{ id: `node-${id}`, type: "p", children: [{ text: "正文" }] }],
  course_id: null,
  session_id: null,
  created_at: "2026-11-05T00:00:00Z",
  updated_at: "2026-11-05T00:00:00Z",
});
let documents: ReturnType<typeof makeDocument>[];
let failId: string | null;
let releaseSave: (() => void) | undefined;
const writes = vi.fn();

beforeEach(() => {
  documents = [makeDocument("one"), makeDocument("two")];
  failId = null;
  releaseSave = undefined;
  writes.mockClear();
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/:id`, ({ params }) =>
      HttpResponse.json(documents.find((doc) => doc.id === params.id)),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/workspace-documents/:id`,
      async ({ request, params }) => {
        const content = (await request.json()) as ReturnType<
          typeof makeDocument
        >;
        writes(params.id, content);
        if (params.id === failId)
          return HttpResponse.json(
            { code: "INTERNAL_ERROR", detail: "无法写入" },
            { status: 500 },
          );
        if (releaseSave)
          await new Promise<void>((resolve) => {
            releaseSave = resolve;
          });
        const document = documents.find((doc) => doc.id === params.id)!;
        Object.assign(document, content, { revision: document.revision + 1 });
        return HttpResponse.json(document);
      },
    ),
  );
});

function LeaveButton({
  ids,
  onLeave,
}: {
  ids?: string[];
  onLeave: (allow: boolean) => void;
}) {
  const confirmDocumentLeave = useDocumentLeave();
  return (
    <button onClick={() => void confirmDocumentLeave(ids).then(onLeave)}>
      离开
    </button>
  );
}

it("输入、失焦及预览不保存；撤回修改恢复已保存状态；Ctrl+S保存并同步两个视图", async () => {
  renderWithQuery(
    <>
      <DocumentEditor documentId="one" />
      <DocumentEditor documentId="one" />
    </>,
  );
  const titles = await screen.findAllByRole("textbox", { name: "标题" });
  fireEvent.change(titles[0], { target: { value: "修改后" } });
  await waitFor(() => expect(titles[1]).toHaveValue("修改后"));
  fireEvent.blur(titles[0]);
  fireEvent.click(screen.getAllByRole("button", { name: "预览" })[0]);
  expect(writes).not.toHaveBeenCalled();
  fireEvent.change(titles[1], { target: { value: "工作稿one" } });
  await waitFor(() =>
    expect(
      screen
        .getAllByRole("button", { name: "保存" })
        .every((button) => button.hasAttribute("disabled")),
    ).toBe(true),
  );
  expect(screen.getAllByText("已保存 r1")).toHaveLength(2);
  fireEvent.change(titles[1], { target: { value: "快捷键保存" } });
  fireEvent.keyDown(titles[1], { key: "s", ctrlKey: true });
  await waitFor(() => expect(screen.getAllByText("已保存 r2")).toHaveLength(2));
  expect(writes).toHaveBeenCalledTimes(1);
});

it("保存期间继续编辑保留未保存内容，重复保存不会提交第二次", async () => {
  releaseSave = () => {};
  renderWithQuery(<DocumentEditor documentId="one" />);
  const title = await screen.findByRole("textbox", { name: "标题" });
  fireEvent.change(title, { target: { value: "提交的版本" } });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
  fireEvent.change(title, { target: { value: "后续编辑" } });
  fireEvent.keyDown(title, { key: "s", ctrlKey: true });
  await act(async () => {
    releaseSave?.();
    releaseSave = undefined;
  });
  expect(await screen.findByText("未保存")).toBeVisible();
  expect(title).toHaveValue("后续编辑");
  expect(documents[0].title).toBe("提交的版本");
  expect(writes).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  expect(await screen.findByText("已保存 r3")).toBeVisible();
});

it.each(["取消", "Escape", "Close"])(
  "关闭提示通过%s取消，输入不丢失且重复离开不叠加弹窗",
  async (action) => {
    const leave = vi.fn();
    renderWithQuery(
      <DocumentLeaveProvider>
        <LeaveButton ids={["one", "one"]} onLeave={leave} />
        <DocumentEditor documentId="one" />
      </DocumentLeaveProvider>,
    );
    const title = await screen.findByRole("textbox", { name: "标题" });
    fireEvent.change(title, { target: { value: "保留输入" } });
    const leaveButton = screen.getByRole("button", { name: "离开" });
    fireEvent.click(leaveButton);
    fireEvent.click(leaveButton);
    const dialog = screen.getByRole("dialog");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    if (action === "Escape") fireEvent.keyDown(dialog, { key: "Escape" });
    else fireEvent.click(within(dialog).getByRole("button", { name: action }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(leave.mock.calls.every(([allow]) => allow === false)).toBe(true);
    expect(title).toHaveValue("保留输入");
    expect(writes).not.toHaveBeenCalled();
  },
);

it("不保存清空共享输入，重新打开恢复已保存内容", async () => {
  const leave = vi.fn();
  const view = renderWithQuery(
    <DocumentLeaveProvider>
      <LeaveButton ids={["one"]} onLeave={leave} />
      <DocumentEditor documentId="one" />
      <DocumentEditor documentId="one" />
    </DocumentLeaveProvider>,
  );
  const titles = await screen.findAllByRole("textbox", { name: "标题" });
  fireEvent.change(titles[0], { target: { value: "丢弃输入" } });
  fireEvent.click(screen.getByRole("button", { name: "离开" }));
  fireEvent.click(screen.getByRole("button", { name: "不保存" }));
  await waitFor(() => expect(leave).toHaveBeenCalledWith(true));
  await waitFor(() =>
    titles.forEach((title) => expect(title).toHaveValue("工作稿one")),
  );
  view.rerender(
    <QueryClientProvider client={view.queryClient}>
      <DocumentEditor documentId="one" />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("textbox", { name: "标题" })).toHaveValue(
    "工作稿one",
  );
  expect(writes).not.toHaveBeenCalled();
});

it("多稿合并提醒，部分保存失败时停留，重试只提交剩余稿件", async () => {
  failId = "two";
  const leave = vi.fn();
  const view = renderWithQuery(
    <DocumentLeaveProvider>
      <LeaveButton onLeave={leave} />
      <DocumentEditor documentId="one" />
      <DocumentEditor documentId="two" />
    </DocumentLeaveProvider>,
  );
  await waitFor(() =>
    expect(screen.getAllByRole("textbox", { name: "标题" })).toHaveLength(2),
  );
  const titles = screen.getAllByRole("textbox", { name: "标题" });
  fireEvent.change(titles[0], { target: { value: "改稿一" } });
  fireEvent.change(titles[1], { target: { value: "改稿二" } });
  fireEvent.click(screen.getByRole("button", { name: "离开" }));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(
    within(screen.getByRole("dialog")).getAllByRole("listitem"),
  ).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "全部保存并继续" }));
  await waitFor(() =>
    expect(
      within(screen.getByRole("dialog")).getByRole("alert"),
    ).toHaveTextContent("服务器内部错误"),
  );
  expect(leave).not.toHaveBeenCalled();
  expect(pendingDocument(view.queryClient, "one")).toBeNull();
  expect(pendingDocument(view.queryClient, "two")?.payload.title).toBe(
    "改稿二",
  );
  failId = null;
  fireEvent.click(screen.getByRole("button", { name: "全部保存并继续" }));
  await waitFor(() => expect(leave).toHaveBeenCalledWith(true));
  expect(writes.mock.calls.map(([id]) => id)).toEqual(["one", "two", "two"]);
});

it("保存多稿期间取消离开，不再提交后续文稿，也不在完成后自动离开", async () => {
  releaseSave = () => {};
  const leave = vi.fn();
  const view = renderWithQuery(
    <DocumentLeaveProvider>
      <LeaveButton onLeave={leave} />
      <DocumentEditor documentId="one" />
      <DocumentEditor documentId="two" />
    </DocumentLeaveProvider>,
  );
  await waitFor(() =>
    expect(screen.getAllByRole("textbox", { name: "标题" })).toHaveLength(2),
  );
  screen
    .getAllByRole("textbox", { name: "标题" })
    .forEach((title, index) =>
      fireEvent.change(title, { target: { value: `改稿${index}` } }),
    );
  fireEvent.click(screen.getByRole("button", { name: "离开" }));
  fireEvent.click(screen.getByRole("button", { name: "全部保存并继续" }));
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  await waitFor(() => expect(leave).toHaveBeenCalledWith(false));
  await act(async () => {
    releaseSave?.();
    releaseSave = undefined;
  });
  await waitFor(() =>
    expect(pendingDocument(view.queryClient, "one")).toBeNull(),
  );
  expect(pendingDocument(view.queryClient, "two")?.payload.title).toBe("改稿1");
  expect(writes).toHaveBeenCalledTimes(1);
  expect(leave).toHaveBeenCalledTimes(1);
});

it("真实路由切换和同路由换稿先提醒，取消停留，保存后继续；无修改不提醒", async () => {
  const root = createRootRoute({
    component: () => (
      <DocumentLeaveProvider>
        <DocumentNavigationGuard />
        <Outlet />
      </DocumentLeaveProvider>
    ),
  });
  const page = createRoute({
    getParentRoute: () => root,
    path: "/documents/$documentId",
    component: () => (
      <DocumentEditor documentId={page.useParams().documentId} />
    ),
  });
  const other = createRoute({
    getParentRoute: () => root,
    path: "/settings",
    component: () => <p>其他页面</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([page, other]),
    history: createMemoryHistory({ initialEntries: ["/documents/one"] }),
  });
  const view = renderWithQuery(<RouterProvider router={router} />);
  const title = await screen.findByRole("textbox", { name: "标题" });
  fireEvent.change(title, { target: { value: "切换前编辑" } });
  act(() => {
    void router.navigate({
      to: "/documents/$documentId",
      params: { documentId: "two" },
    });
  });
  fireEvent.click(await screen.findByRole("button", { name: "取消" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(router.state.location.pathname).toBe("/documents/one");
  act(() => {
    void router.navigate({ to: "/settings" });
  });
  fireEvent.click(
    await screen.findByRole("button", { name: "全部保存并继续" }),
  );
  expect(await screen.findByText("其他页面")).toBeVisible();
  expect(view.queryClient.getQueryData(documentKey("one"))).toMatchObject({
    title: "切换前编辑",
    revision: 2,
  });
  await act(async () => {
    await router.navigate({
      to: "/documents/$documentId",
      params: { documentId: "two" },
    });
  });
  expect(await screen.findByRole("textbox", { name: "标题" })).toHaveValue(
    "工作稿two",
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
