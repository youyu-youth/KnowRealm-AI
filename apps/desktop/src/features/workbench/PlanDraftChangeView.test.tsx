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
