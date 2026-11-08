// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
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
