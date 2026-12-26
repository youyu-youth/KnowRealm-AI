// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { renderWithQuery } from "@/test/test-utils";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { PlanDraftChangeView } from "@/features/workbench/PlanDraftChangeView";
import {
  planDraftKey,
  type PlanDraftChange,
} from "@/features/workbench/planDraftApi";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

function fixture() {
  const content = (value: string) => ({
    goal_id: "goal-1",
    clear_daily_limit: false,
    phases: [
      {
        title: "基础阶段",
        items: [
          {
            draft_item_id: "item-A",
            action_type: "CUSTOM" as const,
            title: "学习任务",
            content: value,
            reason: "任务理由",
            estimated_minutes: 20,
            scheduled_date: "2026-10-26",
            user_locked: false,
          },
        ],
      },
    ],
  });
  const data: PlanDraftChange = {
    id: "change-1",
    status: "PENDING",
    error_code: null,
    cancelled: false,
    result: null,
    change: {
      turn_id: "turn-1",
      draft_id: "draft-1",
      base_revision: 2,
      item_ids: ["item-A"],
      payload: content("建议修改后的内容"),
    },
    base: content("人工保存的内容"),
    current: {
      id: "draft-1",
      proposal_id: "proposal-1",
      goal_id: "goal-1",
      base_plan_id: null,
      revision: 2,
      approved_revision: null,
      original_available: true,
      decision_reason: null,
      proposal_status: "PENDING",
      payload: content("人工保存的内容"),
      inherited_locked_item_ids: [],
      saved_at: "2026-10-26T00:00:00Z",
    },
  };
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/chat-sessions/chat-1/workbench/plan-draft-changes/change-1`,
      () => HttpResponse.json(data),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/proposal-1/plan-draft/references`,
      () =>
        HttpResponse.json({
          records: [
            { id: "record-before", title: "原学习资料" },
            { id: "record-after", title: "新学习资料" },
          ],
          concepts: [
            { id: "concept-before", title: "原课程概念" },
            { id: "concept-after", title: "新课程概念" },
          ],
          truncated: false,
        }),
    ),
  );
  return data;
}

it("对照修改前、建议和当前稿，应用后显示实际修订并保持独立采纳", async () => {
  const data = fixture();
  let applications = 0;
  server.use(
    http.post(`${TEST_SIDECAR_URL}/api/proposals/change-1/confirm`, () => {
      applications++;
      data.status = "APPLIED";
      data.result = {
        draft_id: "draft-1",
        proposal_id: "proposal-1",
        goal_id: "goal-1",
        base_revision: 2,
        revision: 3,
      };
      if (data.current) {
        data.current.revision = 3;
        data.current.payload = data.change.payload;
      }
      return HttpResponse.json({ id: data.id, status: "APPLIED" });
    }),
  );
  renderWithQuery(
    <PlanDraftChangeView proposalId="change-1" sessionId="chat-1" />,
  );
  expect(await screen.findByText("建议修改后的内容")).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "修改前" }));
  expect(screen.getByText("人工保存的内容")).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "当前稿" }));
  expect(screen.getByText("人工保存的内容")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "应用到编辑稿" }));
  expect(await screen.findByText("AI 修改已应用，修订 3")).toBeVisible();
  expect(applications).toBe(1);
  expect(data.current?.proposal_status).toBe("PENDING");
  expect(
    screen.queryByRole("button", { name: "应用到编辑稿" }),
  ).not.toBeInTheDocument();
});

it("过期建议保留对照，禁止覆盖当前稿并允许拒绝", async () => {
  const data = fixture();
  if (data.current) data.current.revision = 3;
  server.use(
    http.post(`${TEST_SIDECAR_URL}/api/proposals/change-1/reject`, () => {
      data.status = "REJECTED";
      return HttpResponse.json({ id: data.id, status: "REJECTED" });
    }),
  );
  renderWithQuery(
    <PlanDraftChangeView proposalId="change-1" sessionId="chat-1" />,
  );
  expect(await screen.findByText(/待比较，当前稿已变化/)).toBeVisible();
  expect(screen.getByRole("button", { name: "应用到编辑稿" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "拒绝建议" }));
  expect(await screen.findByText("已拒绝修改建议")).toBeVisible();
});

it("未保存人工输入阻止应用，AI 失败不冒充本地保存失败", async () => {
  const data = fixture();
  data.status = "FAILED";
  data.error_code = "PLAN_DRAFT_INVALID";
  const { queryClient } = renderWithQuery(
    <PlanDraftChangeView proposalId="change-1" sessionId="chat-1" />,
  );
  queryClient.setQueryData([...planDraftKey("proposal-1"), "unsaved"], {
    payload: data.base,
  });
  expect(await screen.findByText("AI 修改未应用，当前稿已保留")).toBeVisible();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "应用到编辑稿" })).toBeDisabled(),
  );
  expect(screen.getByText("建议修改后的内容")).toBeVisible();
});

it("仅改变保留状态时，三栏能区分已保留与未保留", async () => {
  const data = fixture();
  data.change.payload = structuredClone(data.base);
  data.change.payload.phases[0].items[0].user_locked = true;
  renderWithQuery(
    <PlanDraftChangeView proposalId="change-1" sessionId="chat-1" />,
  );
  expect(await screen.findByText("已保留")).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "修改前" }));
  expect(screen.getByText("未保留")).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "当前稿" }));
  expect(screen.getByText("未保留")).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "AI 建议" }));
  expect(screen.getByText("已保留")).toBeVisible();
});

it.each([
  ["record_id", "STUDY_RECORD", "关联资料：原学习资料", "关联资料：新学习资料"],
  [
    "concept_id",
    "REVIEW_CONCEPT",
    "关联概念：原课程概念",
    "关联概念：新课程概念",
  ],
] as const)(
  "仅更换 %s 时，三栏展示各自的关联对象",
  async (field, action, before, after) => {
    const data = fixture();
    const prefix = field === "record_id" ? "record" : "concept";
    data.base.phases[0].items[0].action_type = action;
    data.base.phases[0].items[0][field] = `${prefix}-before`;
    data.change.payload = structuredClone(data.base);
    data.change.payload.phases[0].items[0][field] = `${prefix}-after`;
    if (data.current) data.current.payload = structuredClone(data.base);
    renderWithQuery(
      <PlanDraftChangeView proposalId="change-1" sessionId="chat-1" />,
    );
    expect(await screen.findByText(after)).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "修改前" }));
    expect(screen.getByText(before)).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "当前稿" }));
    expect(screen.getByText(before)).toBeVisible();
  },
);

it("关联名称缺失时仍保留对象身份，不误显示为未关联", async () => {
  const data = fixture();
  data.change.payload.phases[0].items[0].record_id = "record-unlisted";
  renderWithQuery(
    <PlanDraftChangeView proposalId="change-1" sessionId="chat-1" />,
  );
  expect(await screen.findByText("关联资料：record-unlisted")).toBeVisible();
  expect(screen.queryByText("暂不关联")).not.toBeInTheDocument();
});

it("关联名称读取失败时保留对象编号，并可重试恢复名称", async () => {
  const data = fixture();
  data.change.payload.phases[0].items[0].record_id = "record-after";
  let failed = true;
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/proposal-1/plan-draft/references`,
      () =>
        failed
          ? HttpResponse.json({ detail: "名称读取失败" }, { status: 500 })
          : HttpResponse.json({
              records: [{ id: "record-after", title: "新学习资料" }],
              concepts: [],
              truncated: false,
            }),
    ),
  );
  renderWithQuery(
    <PlanDraftChangeView proposalId="change-1" sessionId="chat-1" />,
  );
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByText("关联资料：record-after")).toBeVisible();
  failed = false;
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  expect(await screen.findByText("关联资料：新学习资料")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("同名关联对象可展开编号核对实际身份", async () => {
  const data = fixture();
  data.base.phases[0].items[0].record_id = "record-before";
  data.change.payload.phases[0].items[0].record_id = "record-after";
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/proposal-1/plan-draft/references`,
      () =>
        HttpResponse.json({
          records: [
            { id: "record-before", title: "同名资料" },
            { id: "record-after", title: "同名资料" },
          ],
          concepts: [],
          truncated: false,
        }),
    ),
  );
  renderWithQuery(
    <PlanDraftChangeView proposalId="change-1" sessionId="chat-1" />,
  );
  fireEvent.click(await screen.findByText("关联资料：同名资料"));
  expect(screen.getByText("record-after")).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "修改前" }));
  fireEvent.click(screen.getByText("关联资料：同名资料"));
  expect(screen.getByText("record-before")).toBeVisible();
});
