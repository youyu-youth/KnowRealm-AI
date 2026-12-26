// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, within, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQuery } from "@/test/test-utils";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { ChatWorkbench } from "@/features/workbench/ChatWorkbench";
import { WorkbenchItemView } from "@/features/workbench/WorkbenchItemView";
import { WorkbenchContext } from "@/features/workbench/WorkbenchContext";
import { useWorkbenchStore } from "@/features/workbench/workbenchStore";
import type { WorkbenchItem } from "@/features/workbench/api";
import { OpenDocumentButton } from "@/features/documents/OpenDocumentButton";
import { DocumentLeaveProvider } from "@/features/documents/DocumentLeaveProvider";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

const items: WorkbenchItem[] = ["first", "second"].map((id, index) => ({
  kind: "generation",
  id,
  title: `方案 ${index + 1}`,
  status: "SUCCEEDED",
  preview: {
    phases: [
      {
        title: `阶段 ${index + 1}`,
        items: [
          {
            content: `任务 ${index + 1}`,
            estimated_minutes: 30,
            scheduled_date: "2026-10-24",
          },
        ],
      },
    ],
  },
}));

beforeEach(() => {
  useWorkbenchStore.setState({ sessions: {} });
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/chat-sessions/:id/workbench`, () =>
      HttpResponse.json({ items, unavailable: false }),
    ),
  );
});

it("Agent 独立文稿从回执打开到工作台，目录保留且重新进入可恢复", async () => {
  const document = {
    id: "agent-doc",
    title: "Agent 文稿验收",
    body: [{ id: "node-1", type: "p", children: [{ text: "" }] }],
    format_version: 1,
    revision: 1,
    course_id: null,
    session_id: null,
    created_at: "2026-11-04T00:00:00Z",
    updated_at: "2026-11-04T00:00:00Z",
  };
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/chat-sessions/chat-agent/workbench`, () =>
      HttpResponse.json({
        items: [
          {
            kind: "document",
            id: document.id,
            title: document.title,
            status: "DRAFT",
          },
        ],
        unavailable: false,
      }),
    ),
    http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/agent-doc`, () =>
      HttpResponse.json(document),
    ),
  );
  const renderWorkspace = () =>
    renderWithQuery(
      <DocumentLeaveProvider>
        <ChatWorkbench sessionId="chat-agent" tools={null}>
          <p>原聊天内容</p>
          <OpenDocumentButton documentId={document.id} />
        </ChatWorkbench>
      </DocumentLeaveProvider>,
    );
  const view = renderWorkspace();
  const open = await screen.findByRole("button", { name: "打开工作稿" });
  await waitFor(() => expect(open).toBeEnabled());
  fireEvent.click(open);
  expect(await screen.findByRole("textbox", { name: "标题" })).toHaveValue(
    document.title,
  );
  expect(screen.getByText("原聊天内容")).toBeVisible();
  const directory = screen.getByRole("navigation", { name: "对象目录" });
  expect(
    within(directory).getByRole("button", { name: /Agent 文稿验收/ }),
  ).toBeVisible();
  expect(screen.getAllByRole("region", { name: document.title })).toHaveLength(
    1,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "标题" }), {
    target: { value: "临时修改" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: `关闭视图 ${document.title}` }),
  );
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
  expect(screen.getByRole("textbox", { name: "标题" })).toHaveValue("临时修改");
  fireEvent.click(
    screen.getByRole("button", { name: `关闭视图 ${document.title}` }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "不保存" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("textbox", { name: "标题" }),
    ).not.toBeInTheDocument(),
  );
  fireEvent.click(
    within(directory).getByRole("button", { name: /Agent 文稿验收/ }),
  );
  expect(await screen.findByRole("textbox", { name: "标题" })).toHaveValue(
    document.title,
  );
  view.unmount();
  renderWorkspace();
  expect(await screen.findByRole("textbox", { name: "标题" })).toHaveValue(
    document.title,
  );
  expect(screen.getByText("原聊天内容")).toBeVisible();
});

it("筛选目录、折叠分组与切换顶部已打开的内容不会关闭视图", async () => {
  renderWithQuery(
    <ChatWorkbench sessionId="catalog" tools={null}>
      <p>对话正文</p>
    </ChatWorkbench>,
  );
  fireEvent.click(screen.getByRole("button", { name: "打开工作台" }));
  const directory = within(
    await screen.findByRole("navigation", { name: "对象目录" }),
  );
  fireEvent.click(await directory.findByRole("button", { name: /方案 1/ }));
  fireEvent.click(directory.getByRole("button", { name: /方案 2/ }));
  const search = directory.getByRole("searchbox", { name: "搜索目录" });
  fireEvent.change(search, { target: { value: "方案 1" } });
  expect(directory.queryByRole("button", { name: /方案 2/ })).toBeNull();
  fireEvent.keyDown(search, { key: "Escape" });
  expect(directory.getByRole("button", { name: /方案 2/ })).toBeVisible();
  const group = directory.getByRole("button", { name: /处理记录/ });
  fireEvent.click(group);
  expect(group).toHaveAttribute("aria-expanded", "false");
  const shortcuts = within(
    screen.getByRole("navigation", { name: "已打开的内容" }),
  );
  fireEvent.click(shortcuts.getByRole("button", { name: "方案 1" }));
  expect(shortcuts.getByRole("button", { name: "方案 1" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  expect(screen.getByRole("region", { name: "方案 2" })).toBeVisible();
});

it("旧生成记录不猜测同目标新稿，失败重试沿原对话入口", () => {
  const sendMessage = vi.fn();
  const generation: WorkbenchItem = {
    kind: "generation",
    id: "old",
    title: "",
    status: "SUCCEEDED",
    goal_id: "goal-1",
  };
  const context = {
    items: [
      {
        kind: "proposal",
        id: "new",
        title: "",
        status: "PENDING",
        proposal_type: "OP_PLAN_CONFIRM",
        goal_id: "goal-1",
      } satisfies WorkbenchItem,
    ],
    openItem: vi.fn(),
    sendMessage,
    canSend: true,
    registerSend: () => () => {},
  };
  const view = renderWithQuery(
    <WorkbenchContext.Provider value={context}>
      <WorkbenchItemView item={generation} sessionId="chat" />
    </WorkbenchContext.Provider>,
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  view.rerender(
    <WorkbenchContext.Provider value={context}>
      <WorkbenchItemView
        item={{
          ...generation,
          status: "FAILED",
          error_code: "PROVIDER_REQUEST_FAILED",
          retry_generation_id: "old",
        }}
        sessionId="chat"
      />
    </WorkbenchContext.Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "重试生成" }));
  expect(sendMessage).toHaveBeenCalledWith(
    "请重试学习计划生成请求 old，沿用原参数。",
  );
});

it("重复打开定位同一对象，关闭只关闭视图，切回会话和重新挂载恢复对象及布局", async () => {
  const view = renderWithQuery(
    <ChatWorkbench sessionId="chat-one" tools={<p>原有来源</p>}>
      <p>对话正文</p>
    </ChatWorkbench>,
  );
  fireEvent.click(screen.getByRole("button", { name: "打开工作台" }));
  const directory = await screen.findByRole("navigation", { name: "对象目录" });
  fireEvent.click(
    await within(directory).findByRole("button", { name: /方案 1/ }),
  );
  fireEvent.click(within(directory).getByRole("button", { name: /方案 1/ }));
  expect(screen.getAllByRole("region", { name: "方案 1" })).toHaveLength(1);
  fireEvent.click(within(directory).getByRole("button", { name: /方案 2/ }));
  fireEvent.click(screen.getByRole("button", { name: "收起对象目录" }));
  fireEvent.click(screen.getByRole("button", { name: "放大工作台" }));
  fireEvent.keyDown(screen.getByRole("region", { name: "工作台" }), {
    key: "Escape",
  });
  view.unmount();
  const restored = renderWithQuery(
    <ChatWorkbench sessionId="chat-one" tools={<p>原有来源</p>}>
      <p>对话正文</p>
    </ChatWorkbench>,
  );
  expect(await screen.findByRole("region", { name: "方案 1" })).toBeVisible();
  expect(screen.getByRole("region", { name: "方案 2" })).toBeVisible();
  expect(
    screen.queryByRole("navigation", { name: "对象目录" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "关闭视图 方案 1" }));
  expect(
    screen.queryByRole("region", { name: "方案 1" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "展开对象目录" }));
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "对象目录" })).getByRole(
      "button",
      { name: /方案 1/ },
    ),
  );
  expect(await screen.findByRole("region", { name: "方案 1" })).toBeVisible();
  restored.unmount();
});

it("分栏键盘调宽和复位可用，新对象到达不改变阅读焦点", async () => {
  const { queryClient } = renderWithQuery(
    <ChatWorkbench sessionId="chat-two" tools={<p>原有来源</p>}>
      <p>对话正文</p>
    </ChatWorkbench>,
  );
  fireEvent.click(screen.getByRole("button", { name: "打开工作台" }));
  fireEvent.click(await screen.findByRole("button", { name: /方案 1/ }));
  const separator = screen.getByRole("separator", { name: "调整对话宽度" });
  fireEvent.keyDown(separator, { key: "ArrowRight" });
  expect(separator).toHaveAttribute("aria-valuenow", "29");
  fireEvent.doubleClick(separator);
  expect(separator).toHaveAttribute("aria-valuenow", "28");
  const toolsSeparator = screen.getByRole("separator", {
    name: "调整工具架宽度",
  });
  fireEvent.keyDown(toolsSeparator, { key: "ArrowRight" });
  expect(toolsSeparator).toHaveAttribute("aria-valuenow", "17");
  fireEvent.keyDown(toolsSeparator, { key: "ArrowLeft" });
  expect(toolsSeparator).toHaveAttribute("aria-valuenow", "18");
  const first = screen.getByRole("region", { name: "方案 1" });
  first.focus();
  queryClient.setQueryData(["chat-workbench", "chat-two"], {
    items: [...items, { ...items[0], id: "new", title: "新方案" }],
    unavailable: false,
  });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /新方案/ })).toBeVisible(),
  );
  expect(first).toHaveFocus();
  expect(
    screen.queryByRole("region", { name: "新方案" }),
  ).not.toBeInTheDocument();
});

it("生成记录可打开当前待确认稿，关闭重开保留编辑并按修订确认", async () => {
  const originalItems = ["阅读资料", "整理笔记", "完成自测"].map(
    (content, index) => ({
      draft_item_id: `draft-item-${index}`,
      action_type: "CUSTOM",
      content,
      estimated_minutes: 30,
      scheduled_date: "2026-10-24",
    }),
  );
  const proposal = {
    id: "draft-one",
    session_id: "chat-draft",
    proposal_type: "OP_PLAN_CONFIRM",
    status: "PENDING",
    payload: {
      goal_id: "goal-one",
      phases: [{ title: "基础学习", items: originalItems }],
    },
    snapshot: { title: "待确认草案", course_name: "验收课程" },
    result: null,
    error_code: null,
  };
  let draftPayload = proposal.payload;
  let draftRevision = 1;
  const draftResponse = () => ({
    id: "saved-draft-one",
    proposal_id: proposal.id,
    goal_id: proposal.payload.goal_id,
    revision: draftRevision,
    payload: draftPayload,
    proposal_status: "PENDING",
    approved_revision: null,
    original_available: true,
    decision_reason: null,
    base_plan_id: null,
    saved_at: "2026-10-24T00:00:00Z",
  });
  const decisions: unknown[] = [];
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      () => HttpResponse.json(draftResponse()),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async ({ request }) => {
        const body = (await request.json()) as { payload: typeof draftPayload };
        draftPayload = body.payload;
        draftRevision += 1;
        return HttpResponse.json(draftResponse());
      },
    ),
    http.get(`${TEST_SIDECAR_URL}/api/chat-sessions/:id/workbench`, () =>
      HttpResponse.json({
        items: [
          {
            kind: "generation",
            id: "old-generation",
            proposal_id: proposal.id,
            title: "原始生成记录",
            status: "SUCCEEDED",
            goal_id: proposal.payload.goal_id,
            preview: {
              goal_id: proposal.payload.goal_id,
              phases: [
                {
                  title: "旧方案",
                  items: Array.from({ length: 20 }, (_, index) => ({
                    content: `旧生成任务 ${index + 1}`,
                    estimated_minutes: 30,
                  })),
                },
              ],
            },
          } satisfies WorkbenchItem,
          {
            kind: "proposal",
            id: proposal.id,
            title: "待确认草案",
            status: "PENDING",
            proposal_type: "OP_PLAN_CONFIRM",
            goal_id: proposal.payload.goal_id,
          } satisfies WorkbenchItem,
          {
            kind: "proposal",
            id: "unrelated-draft",
            title: "其他目标的草案",
            status: "PENDING",
            proposal_type: "OP_PLAN_CONFIRM",
            goal_id: "another-goal",
          } satisfies WorkbenchItem,
        ],
        unavailable: false,
      }),
    ),
    http.get(`${TEST_SIDECAR_URL}/api/proposals`, () =>
      HttpResponse.json([proposal]),
    ),
    http.get(`${TEST_SIDECAR_URL}/api/agent/operations`, () =>
      HttpResponse.json([]),
    ),
    http.post(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/confirm`,
      async ({ request }) => {
        decisions.push(await request.json());
        return HttpResponse.json({ ...proposal, status: "APPLIED" });
      },
    ),
  );
  renderWithQuery(
    <ChatWorkbench sessionId="chat-draft" tools={<p>原有来源</p>}>
      <p>对话正文</p>
    </ChatWorkbench>,
  );
  fireEvent.click(screen.getByRole("button", { name: "打开工作台" }));
  const directory = await screen.findByRole("navigation", { name: "对象目录" });
  fireEvent.click(
    await within(directory).findByRole("button", { name: /原始生成记录/ }),
  );
  const generation = screen.getByRole("region", { name: "原始生成记录" });
  expect(within(generation).getByText("生成记录，只读")).toBeVisible();
  expect(within(generation).queryAllByRole("spinbutton")).toHaveLength(0);
  fireEvent.click(
    within(generation).getByRole("button", { name: "查看计划提案" }),
  );
  const draft = await screen.findByRole("region", { name: "待确认草案" });
  const dates = await within(draft).findAllByLabelText("排期日期");
  expect(dates).toHaveLength(3);
  expect(
    within(draft).getByRole("button", { name: "放弃学习计划" }),
  ).toBeEnabled();
  expect(within(generation).getByText("旧生成任务 20")).toBeVisible();
  fireEvent.change(dates[0], { target: { value: "2026-10-27" } });
  fireEvent.change(
    within(draft).getAllByRole("spinbutton", { name: "预估时长（分钟）" })[0],
    { target: { value: "45" } },
  );
  fireEvent.click(within(draft).getAllByRole("button", { name: "下移" })[0]);
  fireEvent.click(
    within(draft).getAllByRole("button", { name: "删除此项" })[2],
  );
  fireEvent.click(screen.getByRole("button", { name: "关闭视图 待确认草案" }));
  expect(screen.queryByRole("region", { name: "待确认草案" })).toBeNull();
  expect(decisions).toHaveLength(0);
  fireEvent.click(
    within(directory).getByRole("button", { name: /待确认草案/ }),
  );
  const restored = screen.getByRole("region", { name: "待确认草案" });
  const restoredDates = await within(restored).findAllByLabelText("排期日期");
  expect(restoredDates).toHaveLength(2);
  expect(restoredDates[1]).toHaveValue("2026-10-27");
  expect(
    within(restored).getAllByRole("spinbutton", {
      name: "预估时长（分钟）",
    })[1],
  ).toHaveValue(45);
  expect(within(restored).queryByText("完成自测")).toBeNull();
  await waitFor(() =>
    expect(
      within(restored).getByRole("button", { name: "确认学习计划" }),
    ).toBeEnabled(),
  );
  fireEvent.click(
    within(restored).getByRole("button", { name: "确认学习计划" }),
  );
  await waitFor(() => {
    expect(decisions).toEqual([
      {
        draft_id: "saved-draft-one",
        draft_revision: draftRevision,
      },
    ]);
    expect(draftPayload.phases[0].items).toEqual([
      originalItems[1],
      {
        ...originalItems[0],
        scheduled_date: "2026-10-27",
        estimated_minutes: 45,
      },
    ]);
    expect(
      within(restored).queryByRole("button", { name: "确认学习计划" }),
    ).toBeNull();
  });
});
