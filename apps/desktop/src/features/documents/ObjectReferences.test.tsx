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
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { DocumentEditor } from "@/features/documents/DocumentEditor";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { renderWithQuery } from "@/test/test-utils";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

it("菜单引用保留身份，预览不作答，排序删除和撤销只保存文稿", async () => {
  const date = "2026-11-08T00:00:00Z";
  const refs = [
    {
      kind: "knowledge_point",
      object_id: "kp-1",
      record_id: "record-1",
      title: "梯度",
      updated_at: date,
    },
    {
      kind: "quiz",
      object_id: "quiz-1",
      record_id: "record-1",
      title: "梯度的方向？",
      updated_at: date,
    },
  ];
  let doc = {
    id: "object-doc",
    title: "引用稿",
    body: [{ id: "p-1", type: "p", children: [{ text: "原文" }] }],
    format_version: 1,
    revision: 1,
    course_id: null,
    session_id: null,
    created_at: date,
    updated_at: date,
  };
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/object-doc`, () =>
      HttpResponse.json(doc),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/workspace-documents/object-references`,
      () => HttpResponse.json({ items: refs, truncated: false }),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/workspace-documents/object-references/:kind/:id`,
      ({ params }) =>
        HttpResponse.json({
          reference: refs.find((ref) => ref.object_id === params.id),
          record_title: "论文精读",
          generation_status: "ACTIVE",
          detail: params.kind === "knowledge_point" ? "增长最快的方向" : "",
          options: params.kind === "quiz" ? ["增长", "下降"] : [],
          answered: false,
        }),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/workspace-documents/object-doc`,
      async ({ request }) => {
        doc = {
          ...doc,
          ...((await request.json()) as object),
          revision: doc.revision + 1,
        };
        return HttpResponse.json(doc);
      },
    ),
  );
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  renderWithQuery(
    <RouterContextProvider router={router}>
      <DocumentEditor documentId="object-doc" />
    </RouterContextProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "插入引用" }));
  fireEvent.click(await screen.findByRole("button", { name: "插入 梯度" }));
  await screen.findByRole("group", { name: "知识点引用" });
  fireEvent.click(
    await screen.findByRole("button", { name: "插入 梯度的方向？" }),
  );
  const quiz = await screen.findByRole("group", { name: "习题引用" });
  expect(await within(quiz).findByText("未作答")).toBeInTheDocument();
  expect(within(quiz).queryByText(/正确答案/)).not.toBeInTheDocument();
  fireEvent.click(within(quiz).getByRole("button", { name: "上移引用块" }));
  await waitFor(() =>
    expect(
      screen
        .getAllByRole("group")
        .filter((node) =>
          ["知识点引用", "习题引用"].includes(
            node.getAttribute("aria-label") ?? "",
          ),
        )
        .map((node) => node.getAttribute("aria-label")),
    ).toEqual(["习题引用", "知识点引用"]),
  );
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(doc.revision).toBe(2));
  expect(
    doc.body
      .filter((node) => node.type === "object_reference")
      .map(
        (node) =>
          (node as unknown as { reference: { object_id: string } }).reference
            .object_id,
      ),
  ).toEqual(["quiz-1", "kp-1"]);
  fireEvent.click(within(quiz).getByRole("button", { name: "移除引用块" }));
  expect(
    screen.queryByRole("group", { name: "习题引用" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "撤销" }));
  expect(
    await screen.findByRole("group", { name: "习题引用" }),
  ).toBeInTheDocument();
});

it("多文稿拖放只在接收方报告成功，取消只在来源方播报", async () => {
  const date = "2026-11-08T00:00:00Z";
  const reference = {
    kind: "quiz",
    object_id: "shared-quiz",
    record_id: "record-1",
    title: "引用题目",
    updated_at: date,
  };
  const docs = ["first", "second"].map((id) => ({
    id,
    title: id,
    body: [{ id: `p-${id}`, type: "p", children: [{ text: "正文" }] }],
    format_version: 1,
    revision: 1,
    course_id: null,
    session_id: null,
    created_at: date,
    updated_at: date,
  }));
  server.use(
    ...docs.map((doc) =>
      http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/${doc.id}`, () =>
        HttpResponse.json(doc),
      ),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/workspace-documents/object-references`,
      () => HttpResponse.json({ items: [reference], truncated: false }),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/workspace-documents/object-references/quiz/shared-quiz`,
      () =>
        HttpResponse.json({
          reference,
          record_title: "来源",
          generation_status: "ACTIVE",
          detail: "",
          options: [],
          answered: false,
        }),
    ),
  );
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  renderWithQuery(
    <RouterContextProvider router={router}>
      {docs.map((doc) => (
        <DocumentEditor key={doc.id} documentId={doc.id} />
      ))}
    </RouterContextProvider>,
  );
  await waitFor(() =>
    expect(screen.getAllByRole("region", { name: "文稿编辑器" })).toHaveLength(
      2,
    ),
  );
  const [first, second] = screen.getAllByRole("region", { name: "文稿编辑器" });
  fireEvent.click(within(first).getByRole("button", { name: "插入引用" }));
  const source = await within(first).findByRole("button", {
    name: "拖入 引用题目",
  });
  const body = within(second).getByRole("textbox", { name: "文稿正文" });
  const dataTransfer = {
    types: ["text/plain"],
    getData: () => "",
    setData: () => {},
    setDragImage: () => {},
    dropEffect: "copy",
    effectAllowed: "copy",
  };
  const drag = (target: Element, type: string) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: 0,
      clientY: 0,
    });
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
    fireEvent(target, event);
  };
  const start = async (dragged = source) => {
    drag(dragged, "dragstart");
    await act(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
  };
  await start();
  drag(body, "dragover");
  drag(body, "drop");
  await within(second).findByRole("group", { name: "习题引用" });
  expect(
    within(first).queryByText("此处不能添加该选区"),
  ).not.toBeInTheDocument();
  expect(body).toHaveFocus();
  const blockHandle = within(second).getByRole("button", {
    name: "拖动引用块",
  });
  await start(blockHandle);
  drag(body, "dragover");
  drag(body, "drop");
  expect(body).toHaveFocus();
  await start();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.getAllByText("已取消拖放", { exact: true })).toHaveLength(1);
  expect(
    within(first).getByText("已取消拖放", { exact: true }),
  ).toBeInTheDocument();
  drag(source, "dragend");
});
