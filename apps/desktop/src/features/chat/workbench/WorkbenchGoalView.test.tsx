// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import type {
  LearningGoal,
  PlanDetail,
  PlanVersion,
} from "@/features/learningPlan/api/learningPlan";
import { WorkbenchGoalView } from "@/features/chat/workbench/WorkbenchGoalView";
import { renderWithQuery } from "@/test/test-utils";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

const goal: LearningGoal = {
  id: "goal-one",
  course_id: "course-one",
  title: "掌握事务与一致性",
  goal_type: "SKILL",
  target_date: null,
  daily_minutes: 60,
  target_score: null,
  scope_source: "USER_CONFIRMED",
  scope_confirmed: true,
  status: "ACTIVE",
  created_at: "2026-10-24T00:00:00Z",
  updated_at: "2026-10-24T00:00:00Z",
};
const active: PlanVersion = {
  id: "plan-active",
  goal_id: goal.id,
  course_id: goal.course_id,
  plan_version: 2,
  status: "ACTIVE",
  effective_from: "2026-10-24",
  effective_to: null,
  item_count: 3,
};
const plan: PlanDetail = {
  ...active,
  items: (["DONE", "SKIPPED", "PENDING"] as const).map((status, index) => ({
    id: `item-${index}`,
    action_type: "CUSTOM",
    content: `学习任务 ${index}`,
    phase_title: "基础学习",
    record_id: null,
    concept_id: null,
    priority: index + 1,
    estimated_minutes: 20,
    scheduled_date: "2026-10-24",
    status,
    user_locked: false,
    completed_at: status === "DONE" ? "2026-10-24T01:00:00Z" : null,
    reason: null,
  })),
};

it.each([
  "已有生效计划",
  "尚无计划",
  "计划详情读取失败",
  "计划详情加载中",
] as const)("%s时准确展示目标进度", async (scenario) => {
  const reads: unknown[] = [];
  let release = () => {};
  const pending =
    scenario === "计划详情加载中"
      ? new Promise<void>((resolve) => {
          release = resolve;
        })
      : Promise.resolve();
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/courses/${goal.course_id}/goals`, () =>
      HttpResponse.json([goal]),
    ),
    http.get(`${TEST_SIDECAR_URL}/api/courses/${goal.course_id}/plans`, () =>
      HttpResponse.json(
        scenario === "尚无计划"
          ? []
          : [
              active,
              {
                ...active,
                id: "plan-history",
                plan_version: 1,
                status: "SUPERSEDED",
                effective_to: "2026-10-24",
              },
            ],
      ),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/courses/${goal.course_id}/plans/:planId`,
      async ({ params }) => {
        reads.push(params.planId);
        await pending;
        return scenario === "计划详情读取失败"
          ? HttpResponse.json({ detail: "PLAN_NOT_FOUND" }, { status: 404 })
          : HttpResponse.json(plan);
      },
    ),
  );
  renderWithQuery(
    <WorkbenchGoalView
      item={{
        kind: "goal",
        id: goal.id,
        course_id: goal.course_id,
        title: goal.title,
        status: goal.status,
      }}
    />,
  );
  if (scenario === "尚无计划") {
    expect(await screen.findByText("暂无计划")).toBeVisible();
    expect(reads).toEqual([]);
  } else if (scenario === "计划详情读取失败") {
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByText("暂无计划")).toBeNull();
  } else {
    if (scenario === "计划详情加载中") {
      try {
        await waitFor(() => expect(reads).toEqual([active.id]));
        expect(screen.queryByText("暂无计划")).toBeNull();
        expect(screen.queryByText("1/3 项")).toBeNull();
      } finally {
        release();
      }
    }
    expect(await screen.findByText("1/3 项")).toBeVisible();
    expect(screen.queryByText("暂无计划")).toBeNull();
    expect(screen.getByRole("button", { name: "学习计划 v2" })).toBeVisible();
    expect(screen.getByRole("button", { name: "学习计划 v1" })).toBeVisible();
    expect(reads).toEqual([active.id]);
  }
});
