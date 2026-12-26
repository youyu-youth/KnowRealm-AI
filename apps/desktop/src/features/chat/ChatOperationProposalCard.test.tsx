// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery } from "@/test/test-utils";
import { ChatOperationProposalCard } from "./ChatOperationProposalCard";
import { http, HttpResponse } from "msw";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import type {
  DraftApproval,
  PlanDraft,
  PlanDraftContent,
} from "@/features/workbench/planDraftApi";

const savedDrafts = new Map<string, PlanDraft>();

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

const {
  confirmProposal,
  rejectProposal,
  listProposals,
  get,
  listOperations,
  undoOperation,
} = vi.hoisted(() => ({
  confirmProposal: vi.fn(),
  rejectProposal: vi.fn(),
  listProposals: vi.fn(),
  get: vi.fn(),
  listOperations: vi.fn(),
  undoOperation: vi.fn(),
}));

vi.mock("@/features/library/api/library", () => ({
  libraryApi: {
    confirmProposal,
    rejectProposal,
    listProposals,
  },
}));

vi.mock("@/features/settings/api/operationHistory", () => ({
  operationHistoryApi: { listOperations, undoOperation },
}));

vi.mock("@/features/courses/api/courses", () => ({
  courseApi: { get },
}));

// 组件级测试没有 RouterProvider：仅把 Link 降级为普通锚点，其余 router 导出保持原样。
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    Link: ({
      to,
      children,
    }: {
      to?: unknown;
      children?: ReactNode;
      params?: unknown;
    }) => <a href={typeof to === "string" ? to : "#"}>{children}</a>,
  };
});

const SESSION_ID = "session-1";

it("创建工作稿确认卡展示明确关联的课程和对话", async () => {
  listProposals.mockResolvedValue([
    proposalFixture({
      proposal_type: "OP_DOCUMENT_CREATE",
      payload: {
        request_id: "document-linked",
        title: "关联工作稿",
        course_id: "target-course",
        session_id: "linked-session",
      },
    }),
  ]);
  get.mockImplementation((id: string) =>
    Promise.resolve({
      id,
      name: id === "target-course" ? "指定课程" : "其他课程",
    }),
  );
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/chat-sessions/linked-session`, () =>
      HttpResponse.json({ id: "linked-session", title: "指定对话" }),
    ),
  );
  renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
  expect(await screen.findByText("关联工作稿")).toBeVisible();
  expect(await screen.findByText("指定课程")).toBeVisible();
  expect(await screen.findByText("指定对话")).toBeVisible();
});

it("固定确认卡展示动作、目标和预期版本，确认后显示持久结果", async () => {
  const proposal = proposalFixture({
    proposal_type: "OP_CONTEXT_PIN",
    payload: {
      action: "ADD",
      mode: "TEXT",
      content: "固定原文",
      expected_version: 7,
    },
    snapshot: { version: 7, pins_json: "[]" },
  });
  listProposals.mockResolvedValue([proposal]);
  listOperations.mockResolvedValue([]);
  confirmProposal.mockResolvedValue({
    ...proposal,
    status: "APPLIED",
    result: { version: 8, pins: [] },
  });
  renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
  expect(await screen.findByText("固定原文")).toBeVisible();
  expect(screen.getByText("7")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "确认修改" }));
  await screen.findByText("已保存设置版本 8，从下一轮生效");
  expect(confirmProposal).toHaveBeenCalledWith("p-1", undefined);
});

it("重置确认卡显示当前会话与保留项，确认后展示新段持久结果", async () => {
  const proposal = proposalFixture({
    proposal_type: "OP_CONTEXT_RULES",
    payload: { action: "RESET", turn_ids: [], expected_version: 7 },
    snapshot: { version: 7, segment: 1, rules: {} },
  });
  listProposals.mockResolvedValue([proposal]);
  listOperations.mockResolvedValue([]);
  confirmProposal.mockResolvedValue({
    ...proposal,
    status: "APPLIED",
    result: { version: 8, segment: 2, rules: {} },
  });
  renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
  expect(await screen.findByText("当前会话")).toBeVisible();
  expect(screen.getByText("7")).toBeVisible();
  expect(screen.getByText(/独立后台任务继续运行/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "确认修改" }));
  await screen.findByText("设置已保存：第 2 段，版本 8，下一轮生效");
  expect(confirmProposal).toHaveBeenCalledWith("p-1", undefined);
});

const SCHOOL_PAYLOAD = {
  name: "高中物理",
  learning_context: "SCHOOL",
  education_stage: "HIGH_SCHOOL",
  depth: null,
  course_type: null,
  description: null,
};

function proposalFixture(
  overrides: Partial<{
    id: string;
    status: string;
    session_id: string | null;
    error_code: string | null;
    result: Record<string, unknown> | null;
    proposal_type: string;
    payload: Record<string, unknown>;
    snapshot: Record<string, unknown> | null;
  }> = {},
) {
  return {
    id: "p-1",
    proposal_type: "COURSE_CREATE",
    status: "PENDING",
    session_id: SESSION_ID,
    payload: SCHOOL_PAYLOAD,
    result: null,
    error_code: null,
    snapshot: null,
    ...overrides,
  };
}

/** 确认路径回写的 operation 行（proposal_id 关联，工单 06 补充）。 */
function operationFixture(
  overrides: Partial<{
    id: string;
    action: string;
    proposal_id: string | null;
    status: string;
    undoable: boolean;
    undo_reason: string | null;
    undone_by: string | null;
  }> = {},
) {
  return {
    id: "op-1",
    run_id: null,
    proposal_id: "p-1",
    action: "update_library_item",
    level: "L1",
    target_type: "library_item",
    target_id: null,
    payload: {},
    snapshot: null,
    authorization: null,
    status: "SUCCEEDED",
    attempts: 1,
    attempts_history: null,
    result: null,
    error_code: null,
    undoable: true,
    undo_reason: null,
    undo_of: null,
    undone_by: null,
    created_at: "2026-09-28T08:00:00.000000Z",
    updated_at: "2026-09-28T08:00:00.000000Z",
    finished_at: "2026-09-28T08:00:01.000000Z",
    ...overrides,
  };
}

beforeEach(() => {
  savedDrafts.clear();
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/:id/plan-draft/references`,
      () => HttpResponse.json({ records: [], concepts: [], truncated: false }),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/:id/plan-draft`,
      async ({ params }) => {
        const id = String(params.id);
        let draft = savedDrafts.get(id);
        if (!draft) {
          const proposals = await listProposals();
          const proposal = proposals.find(
            (item: { id: string }) => item.id === id,
          );
          const payload = structuredClone(proposal.payload) as PlanDraftContent;
          let itemIndex = 0;
          payload.phases.forEach((phase) =>
            phase.items.forEach((item) => {
              item.draft_item_id = `${id}-item-${itemIndex++}`;
            }),
          );
          draft = {
            inherited_locked_item_ids: payload.phases.flatMap((phase) =>
              phase.items
                .filter((item) => item.user_locked)
                .map((item) => item.draft_item_id ?? ""),
            ),
            id: `draft-${id}`,
            proposal_id: id,
            goal_id: payload.goal_id,
            base_plan_id: null,
            revision: 1,
            approved_revision: null,
            original_available: true,
            decision_reason: null,
            proposal_status: "PENDING",
            payload,
            saved_at: "2026-10-24T00:00:00Z",
          };
          savedDrafts.set(id, draft);
        }
        return HttpResponse.json(draft);
      },
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/:id/plan-draft`,
      async ({ params, request }) => {
        const id = String(params.id);
        const body = (await request.json()) as { payload: PlanDraftContent };
        const previous = savedDrafts.get(id)!;
        const draft = {
          ...previous,
          payload: body.payload,
          revision: previous.revision + 1,
        };
        savedDrafts.set(id, draft);
        return HttpResponse.json(draft);
      },
    ),
    http.post(
      `${TEST_SIDECAR_URL}/api/proposals/:id/confirm`,
      async ({ params, request }) => {
        const id = String(params.id);
        const result = await confirmProposal(id, await request.json());
        const draft = savedDrafts.get(id);
        if (draft && result.status === "APPLIED")
          savedDrafts.set(id, {
            ...draft,
            proposal_status: "APPLIED",
            approved_revision: draft.revision,
          });
        return HttpResponse.json(result);
      },
    ),
  );
  vi.clearAllMocks();
  listProposals.mockResolvedValue([]);
  listOperations.mockResolvedValue([]);
  get.mockResolvedValue({ id: "course-1", name: "Python 学习" });
});

describe("ChatOperationProposalCard — 开始计划练习", () => {
  const payload = {
    item_id: "plan-item-redis",
    requirements_revision: 3,
    request_id: "request-round-1",
    preparation_id: "preparation-redis",
  };
  const result = {
    round_no: 1,
    total_count: 15,
    status: "IN_PROGRESS",
    paper_path: "/spaces/course-redis/tests/test-redis",
    entry_path: "/plan-items/plan-item-redis/practice",
  };

  it.each(["preparation-redis", null])(
    "默认授权确认卡展示参数，确认后提供本轮与计划入口（题集 %s）",
    async (preparationId) => {
      const proposal = proposalFixture({
        proposal_type: "OP_PRACTICE_ROUND_START",
        payload: { ...payload, preparation_id: preparationId },
      });
      listProposals.mockResolvedValue([proposal]);
      confirmProposal.mockResolvedValue({
        ...proposal,
        status: "APPLIED",
        result,
      });
      renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);

      expect(await screen.findByText(payload.item_id)).toBeVisible();
      expect(screen.getByText("要求修订 3")).toBeVisible();
      expect(
        screen.getByText(preparationId ?? "使用本计划项最近一次准备的题集"),
      ).toBeVisible();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
      expect(confirmProposal).not.toHaveBeenCalled();
      fireEvent.click(
        screen.getByRole("button", { name: "确认开始或继续练习" }),
      );

      expect(
        await screen.findByRole("link", { name: "打开本轮练习" }),
      ).toHaveAttribute("href", result.paper_path);
      expect(
        screen.getByRole("link", { name: "返回计划练习" }),
      ).toHaveAttribute("href", result.entry_path);
      expect(screen.getByText(/第 1 轮练习/)).toBeVisible();
      expect(confirmProposal).toHaveBeenCalledWith("p-1", undefined);
    },
  );

  it("拒绝后不显示作答入口，也不执行开始操作", async () => {
    const proposal = proposalFixture({
      proposal_type: "OP_PRACTICE_ROUND_START",
      payload,
    });
    listProposals.mockResolvedValue([proposal]);
    rejectProposal.mockResolvedValue({ ...proposal, status: "REJECTED" });
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "取消本次开始" }),
    );
    expect(await screen.findByText("已取消，已有练习保持不变。")).toBeVisible();
    expect(rejectProposal).toHaveBeenCalledWith("p-1");
    expect(confirmProposal).not.toHaveBeenCalled();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("重新进入聊天从持久回执恢复轮次状态和入口，不再次执行", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        proposal_type: "OP_PRACTICE_ROUND_START",
        payload,
        status: "APPLIED",
        result: { ...result, status: "GRADING" },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText(/评分中/)).toBeVisible();
    expect(screen.getByRole("link", { name: "打开本轮练习" })).toHaveAttribute(
      "href",
      result.paper_path,
    );
    expect(screen.getByRole("link", { name: "返回计划练习" })).toHaveAttribute(
      "href",
      result.entry_path,
    );
    expect(confirmProposal).not.toHaveBeenCalled();
  });
});

describe("ChatOperationProposalCard — 评分恢复与重练", () => {
  it("已交卷轮重练确认说明保留结果，不声称会放弃旧轮", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        proposal_type: "OP_PRACTICE_PREPARE",
        payload: {
          item_id: "plan-item",
          expected_round_id: "submitted-round",
          requirements_revision: 1,
          abandon_confirmed: false,
        },
        snapshot: {
          round_id: "submitted-round",
          version: "version-1",
          answered_count: 15,
          total_count: 15,
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(
      await screen.findByText(/按最新已确认要求准备新轮，旧轮结果保留/),
    ).toBeVisible();
    expect(
      screen.queryByText(/成功启动新轮时才放弃旧轮/),
    ).not.toBeInTheDocument();
  });

  it("重练确认卡展示6/15进度及保留旧轮的准备顺序", async () => {
    const proposal = proposalFixture({
      proposal_type: "OP_PRACTICE_PREPARE",
      payload: {
        item_id: "plan-item",
        expected_round_id: "old-round",
        requirements_revision: 1,
        abandon_confirmed: true,
      },
      snapshot: {
        round_id: "old-round",
        version: "version-1",
        answered_count: 6,
        total_count: 15,
      },
    });
    listProposals.mockResolvedValue([proposal]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText(/旧轮已答 6 \/ 15 题/)).toBeVisible();
    expect(confirmProposal).not.toHaveBeenCalled();
  });

  it("默认授权重试可确认，回执按真实状态展示且可恢复查询", async () => {
    const proposal = proposalFixture({
      proposal_type: "OP_PRACTICE_GRADING_RETRY",
      payload: {
        item_id: "plan-item",
        test_id: "old-round",
        request_id: "retry-request",
      },
    });
    listProposals.mockResolvedValue([proposal]);
    confirmProposal.mockResolvedValue({
      ...proposal,
      status: "APPLIED",
      result: {
        status: "COMPLETED",
        test_id: "old-round",
        entry_path: "/plan-items/plan-item/practice",
        grading_job_id: "grading-1",
      },
    });
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    const retryButton = await screen.findByRole("button", {
      name: "确认重试未评分题",
    });
    expect(screen.getByText(/仅补齐本轮未评分题/)).toBeVisible();
    fireEvent.click(retryButton);
    expect(
      await screen.findByRole("link", { name: "查看本轮结果" }),
    ).toHaveAttribute("href", "/plan-items/plan-item/practice");
    expect(
      screen.queryByText("正在评分，可离开稍后回来查看"),
    ).not.toBeInTheDocument();
    expect(confirmProposal).toHaveBeenCalledWith("p-1", undefined);
  });
});

describe("ChatOperationProposalCard", () => {
  it("恢复查询无提案时不渲染", () => {
    const { container } = renderWithQuery(
      <ChatOperationProposalCard sessionId={SESSION_ID} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("移除共享引用确认卡展示目标空间与资料（多空间引用可核对移除哪条关系）", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        proposal_type: "OP_SHARED_REF_REMOVE",
        payload: { course_id: "course-agent", library_item_id: "item-paper" },
        snapshot: {
          ref_id: "ref-1",
          course_name: "Agent 工程",
          item_title: "梯度下降论文",
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("梯度下降论文")).toBeVisible();
    // 目标空间与资料并列呈现（快照 course_name）。
    expect(screen.getByText("Agent 工程")).toBeVisible();
  });

  it("完整参数预览：读提案 payload 并把枚举值翻译为中文", async () => {
    listProposals.mockResolvedValue([proposalFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("高中物理")).toBeVisible();
    expect(screen.getByText("学业学习")).toBeVisible();
    expect(screen.getByText("高中")).toBeVisible();
    // 可选字段缺省时不渲染空行。
    expect(screen.queryByText("课程类型（可选）")).not.toBeInTheDocument();
  });

  it("确认调用 confirm 并转回执态、提供课程入口", async () => {
    confirmProposal.mockResolvedValue({
      ...proposalFixture(),
      status: "APPLIED",
      result: { course_id: "course-9" },
    });
    listProposals.mockResolvedValue([proposalFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "确认创建课程" }),
    );
    expect(await screen.findByText("课程已创建。")).toBeVisible();
    const link = screen.getByRole("link", { name: "打开课程" });
    expect(link).toHaveAttribute("href", "/spaces/$courseId");
  });

  it("拒绝调用 reject 且不创建课程", async () => {
    rejectProposal.mockResolvedValue({
      ...proposalFixture(),
      status: "REJECTED",
    });
    listProposals.mockResolvedValue([proposalFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "拒绝创建课程" }),
    );
    await waitFor(() => {
      expect(rejectProposal).toHaveBeenCalledWith("p-1");
    });
    expect(await screen.findByText("已拒绝，未创建课程。")).toBeVisible();
    expect(confirmProposal).not.toHaveBeenCalled();
  });

  it("断线/重启后经既有提案查询恢复本会话待确认提案", async () => {
    listProposals.mockResolvedValue([proposalFixture({ id: "p-r1" })]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(
      await screen.findByRole("button", { name: "确认创建课程" }),
    ).toBeEnabled();
    expect(listProposals).toHaveBeenCalledWith({ session_id: SESSION_ID });
  });

  it("重启后恢复 APPLIED 回执与课程入口（不依赖组件内存）", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-a1",
        status: "APPLIED",
        result: { course_id: "course-7" },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("课程已创建。")).toBeVisible();
    const link = screen.getByRole("link", { name: "打开课程" });
    expect(link).toHaveAttribute("href", "/spaces/$courseId");
    expect(confirmProposal).not.toHaveBeenCalled();
  });

  it("重启后恢复 FAILED：失败原因可读且确认按钮保留（重试）", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-f1",
        status: "FAILED",
        error_code: "COURSE_EDUCATION_STAGE_REQUIRED",
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("课程创建未完成");
    expect(alert).toHaveTextContent("学业场景必须选择教育阶段");
    // FAILED 可再确认：重试成功后转回执态。
    confirmProposal.mockResolvedValue({
      ...proposalFixture({ id: "p-f1" }),
      status: "APPLIED",
      result: { course_id: "course-3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "确认创建课程" }));
    expect(await screen.findByText("课程已创建。")).toBeVisible();
  });

  it("重启后恢复 REJECTED 终态文案且无操作按钮", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({ id: "p-x1", status: "REJECTED" }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("已拒绝，未创建课程。")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "确认创建课程" }),
    ).not.toBeInTheDocument();
  });

  it("其他会话的恢复提案不渲染", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({ id: "p-r2", session_id: "session-2" }),
    ]);
    const { container } = renderWithQuery(
      <ChatOperationProposalCard sessionId={SESSION_ID} />,
    );
    await screen.findByText("课程创建提案").catch(() => undefined);
    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
  });
});

function textRecordFixture(
  overrides: Partial<{
    id: string;
    status: string;
    session_id: string | null;
    error_code: string | null;
    result: Record<string, string | null> | null;
  }> = {},
) {
  return {
    id: "p-t1",
    proposal_type: "TEXT_RECORD_ADD",
    status: "PENDING",
    session_id: SESSION_ID,
    payload: {
      course_id: "course-1",
      content: "三角函数积分变换笔记：换元法与分部积分的适用边界。",
    },
    result: null,
    error_code: null,
    ...overrides,
  };
}

describe("ChatOperationProposalCard — TEXT_RECORD_ADD（工单 03）", () => {
  it("确认卡：目标课程名（既有课程 API）+ 正文摘要 + 明示将尝试生成 AI 总结", async () => {
    get.mockResolvedValue({ id: "course-1", name: "Python 学习" });
    listProposals.mockResolvedValue([textRecordFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("Python 学习")).toBeVisible();
    expect(
      screen.getByText("三角函数积分变换笔记：换元法与分部积分的适用边界。"),
    ).toBeVisible();
    expect(screen.getByText("保存后将尝试生成 AI 总结。")).toBeVisible();
    expect(screen.getByRole("button", { name: "确认保存记录" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "拒绝保存记录" })).toBeEnabled();
  });

  it("确认调用 confirm 转回执态：记录入口 + 总结任务已提交", async () => {
    get.mockResolvedValue({ id: "course-1", name: "Python 学习" });
    confirmProposal.mockResolvedValue({
      ...textRecordFixture(),
      status: "APPLIED",
      result: {
        record_id: "rec-9",
        summary_job_id: "job-1",
        summary_error_code: null,
      },
    });
    listProposals.mockResolvedValue([textRecordFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "确认保存记录" }),
    );
    expect(await screen.findByText("记录已保存。")).toBeVisible();
    expect(screen.getByText("总结任务已提交，正在生成。")).toBeVisible();
    const link = screen.getByRole("link", { name: "打开记录" });
    expect(link).toHaveAttribute("href", "/records/$recordId");
  });

  it("回执三态如实区分：未触发 ≠ 提交失败（恢复视图读 result 投影）", async () => {
    listProposals.mockResolvedValue([
      textRecordFixture({
        id: "p-n1",
        status: "APPLIED",
        result: {
          record_id: "rec-1",
          summary_job_id: null,
          summary_error_code: null,
        },
      }),
      textRecordFixture({
        id: "p-n2",
        status: "APPLIED",
        result: {
          record_id: "rec-2",
          summary_job_id: null,
          summary_error_code: "TEXT_RECORD_ADD_SUMMARY_ENQUEUE_FAILED",
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findAllByText("记录已保存。")).toHaveLength(2);
    expect(
      screen.getByText("未触发 AI 总结（AI 服务未配置或未同意外发）。"),
    ).toBeVisible();
    expect(
      screen.getByText(
        "总结任务提交失败（文本记录的总结任务提交失败），可在记录页重试。",
      ),
    ).toBeVisible();
  });

  it("重启后恢复 FAILED：失败原因可读且确认按钮保留（重试）", async () => {
    get.mockResolvedValue({ id: "course-1", name: "Python 学习" });
    listProposals.mockResolvedValue([
      textRecordFixture({
        id: "p-f1",
        status: "FAILED",
        error_code: "COURSE_ARCHIVED",
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("记录保存未完成");
    expect(alert).toHaveTextContent("归档课程不能接受新资料");
    expect(screen.getByRole("button", { name: "确认保存记录" })).toBeEnabled();
  });

  it("目标课程已不可读时确认卡如实提示", async () => {
    get.mockRejectedValue(new Error("404"));
    listProposals.mockResolvedValue([textRecordFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("课程已不可用")).toBeVisible();
  });
});

function courseUpdateFixture(
  overrides: Partial<{
    id: string;
    proposal_type: string;
    status: string;
    session_id: string | null;
    error_code: string | null;
    payload: Record<string, unknown>;
    snapshot: Record<string, unknown> | null;
    result: Record<string, unknown> | null;
  }> = {},
) {
  return {
    id: "p-u1",
    proposal_type: "OP_COURSE_UPDATE",
    status: "PENDING",
    session_id: SESSION_ID,
    payload: {
      course_id: "course-1",
      name: "Python 进阶",
      learning_context: null,
      education_stage: null,
      depth: null,
      course_type: null,
      description: null,
    },
    snapshot: {
      updated_at: "2026-09-21T08:00:00",
      name: "Python 学习",
      status: "ACTIVE",
      learning_context: "INTEREST",
      education_stage: null,
      depth: "INTERMEDIATE",
      course_type: null,
      description: null,
    },
    result: null,
    error_code: null,
    ...overrides,
  };
}

describe("ChatOperationProposalCard — 修改与归档动作（工单 03'）", () => {
  it("OP_COURSE_UPDATE 预览：目标课程 + before/after（旧值删除线）", async () => {
    listProposals.mockResolvedValue([courseUpdateFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("Python 进阶")).toBeVisible();
    // 目标行与 before 旧值同文本（快照名）：各出现一次，其中旧值带删除线。
    const mentions = screen.getAllByText("Python 学习");
    expect(mentions).toHaveLength(2);
    expect(mentions[1]).toHaveClass("line-through");
    expect(screen.getByText("目标课程")).toBeVisible();
  });

  it("OP_COURSE_UPDATE 确认转回执：修改结果 + 课程入口", async () => {
    confirmProposal.mockResolvedValue({
      ...courseUpdateFixture(),
      status: "APPLIED",
      result: {
        course_id: "course-1",
        before: { name: "Python 学习" },
        after: { name: "Python 进阶" },
      },
    });
    listProposals.mockResolvedValue([courseUpdateFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "确认修改课程" }),
    );
    expect(await screen.findByText("课程已修改。")).toBeVisible();
    expect(screen.getByRole("link", { name: "打开课程" })).toBeVisible();
  });

  it("快照失效 FAILED：提示重新提案，不允许确认原提案", async () => {
    listProposals.mockResolvedValue([
      courseUpdateFixture({
        status: "FAILED",
        error_code: "OPERATION_SNAPSHOT_STALE",
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("课程修改未完成");
    expect(alert).toHaveTextContent("目标已发生变化，提案已失效");
    expect(alert).toHaveTextContent("请在对话中重新提出操作并预览新提案");
    expect(alert).not.toHaveTextContent("可重新确认");
    expect(
      screen.queryByRole("button", { name: "确认修改课程" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "拒绝修改课程" })).toBeEnabled();
  });

  it("OP_COURSE_ARCHIVE 预览：目标课程 + 影响提示行", async () => {
    listProposals.mockResolvedValue([
      courseUpdateFixture({
        id: "p-a1",
        proposal_type: "OP_COURSE_ARCHIVE",
        payload: { course_id: "course-1" },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("Python 学习")).toBeVisible();
    expect(
      screen.getByText(
        "归档后课程保留全部数据，但不再接受新资料；之后可恢复。",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "确认归档课程" })).toBeEnabled();
  });

  it("OP_LIBRARY_ITEM_UPDATE 预览：目标条目 + 标题 before/after + 归类课程名", async () => {
    get.mockResolvedValue({ id: "course-2", name: "目标课程" });
    listProposals.mockResolvedValue([
      courseUpdateFixture({
        id: "p-i1",
        proposal_type: "OP_LIBRARY_ITEM_UPDATE",
        payload: {
          item_id: "item-1",
          title: "新标题",
          course_id: "course-2",
        },
        snapshot: {
          updated_at: "2026-09-21T08:00:00",
          title: "生命周期条目",
          course_id: null,
          status: "ACTIVE",
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    // 目标行与标题 before 旧值同文本：各一次，其中旧值带删除线。
    const mentions = await screen.findAllByText("生命周期条目");
    expect(mentions).toHaveLength(2);
    expect(mentions[1]).toHaveClass("line-through");
    expect(screen.getByText("新标题")).toBeVisible();
    expect(await screen.findByText("目标课程")).toBeVisible();
    expect(screen.getByRole("button", { name: "确认修改条目" })).toBeEnabled();
  });
});

function deleteMoveFixture(
  overrides: Partial<{
    id: string;
    proposal_type: string;
    status: string;
    session_id: string | null;
    error_code: string | null;
    payload: Record<string, unknown>;
    snapshot: Record<string, unknown> | null;
    result: Record<string, unknown> | null;
  }> = {},
) {
  return {
    id: "p-d1",
    proposal_type: "OP_RECORD_SOFT_DELETE",
    status: "PENDING",
    session_id: SESSION_ID,
    payload: { record_id: "rec-1" },
    snapshot: {
      updated_at: "2026-09-21T08:00:00",
      title: "第 1 讲 一致性哈希",
      status: "COMPLETED",
      course_id: "course-1",
      knowledge_point_count: 2,
      quiz_count: 1,
      todo_count: 0,
      review_material_count: 0,
      has_summary: true,
    },
    result: null,
    error_code: null,
    ...overrides,
  };
}

describe("ChatOperationProposalCard — 删除与跨课迁移（工单 04）", () => {
  it("计划删除预览绑定课程目标和版本，确认后展示回执", async () => {
    const proposal = {
      ...deleteMoveFixture(),
      proposal_type: "OP_PLAN_DELETE",
      payload: { plan_id: "plan-1" },
      snapshot: {
        course_name: "操作系统",
        title: "掌握进程调度",
        plan_version: 3,
        item_versions: { "item-1": "2026-10-25T08:00:00Z" },
      },
    };
    listProposals.mockResolvedValue([proposal]);
    confirmProposal.mockResolvedValue({
      ...proposal,
      status: "APPLIED",
      result: { plan_id: "plan-1", plan_version: 3 },
    });
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("操作系统 / 掌握进程调度")).toBeVisible();
    expect(screen.getByText("第 3 版，1 个计划项")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "确认删除此版本" }));
    const receipt = await screen.findByText("学习计划版本已删除。");
    expect(receipt).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "最小化操作提案" }));
    expect(receipt).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "展开操作提案" }));
    expect(receipt).toBeVisible();
    expect(confirmProposal).toHaveBeenCalledTimes(1);
    expect(confirmProposal).toHaveBeenCalledWith("p-d1", undefined);
  });

  it("OP_RECORD_SOFT_DELETE 预览：目标记录 + 资产计数 + 不可逆警告", async () => {
    listProposals.mockResolvedValue([deleteMoveFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("第 1 讲 一致性哈希")).toBeVisible();
    expect(screen.getByText("有总结 · 知识点 2 条 · 习题 1 道")).toBeVisible();
    expect(
      screen.getByText(
        "删除后该记录及其全部记录级资产（总结、知识点、习题、Todo、复习资料）将一并移除，不可恢复。",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "确认删除记录" })).toBeEnabled();
  });

  it("OP_RECORD_SOFT_DELETE 预览：没有总结时明确显示", async () => {
    listProposals.mockResolvedValue([
      deleteMoveFixture({
        snapshot: {
          title: "无总结记录",
          has_summary: false,
          knowledge_point_count: 0,
          quiz_count: 0,
          todo_count: 0,
          review_material_count: 0,
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("无总结")).toBeVisible();
  });

  it("OP_RECORD_SOFT_DELETE 确认转回执：无目标入口（记录已删除）", async () => {
    confirmProposal.mockResolvedValue({
      ...deleteMoveFixture(),
      status: "APPLIED",
      result: { record_id: "rec-1", title: "第 1 讲 一致性哈希" },
    });
    listProposals.mockResolvedValue([deleteMoveFixture()]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "确认删除记录" }),
    );
    expect(await screen.findByText("记录已删除。")).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("OP_COURSE_SOFT_DELETE 预览：完整记录清单 + 级联警告", async () => {
    listProposals.mockResolvedValue([
      deleteMoveFixture({
        id: "p-c1",
        proposal_type: "OP_COURSE_SOFT_DELETE",
        payload: { course_id: "course-1" },
        snapshot: {
          updated_at: "2026-09-21T08:00:00",
          name: "Python 学习",
          status: "ACTIVE",
          records: Array.from({ length: 6 }, (_, index) => ({
            record_id: `rec-${index + 1}`,
            title: `第 ${index + 1} 讲`,
          })),
          record_count: 6,
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("Python 学习")).toBeVisible();
    expect(
      screen.getByText(
        "将一并删除 6 条记录：第 1 讲、第 2 讲、第 3 讲、第 4 讲、第 5 讲、第 6 讲",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "确认删除课程" })).toBeEnabled();
  });

  it("OP_COURSE_SOFT_DELETE 确认转回执：计数如实呈现", async () => {
    confirmProposal.mockResolvedValue({
      ...deleteMoveFixture({
        id: "p-c1",
        proposal_type: "OP_COURSE_SOFT_DELETE",
        payload: { course_id: "course-1" },
      }),
      status: "APPLIED",
      result: { course_id: "course-1", record_count: 2 },
    });
    listProposals.mockResolvedValue([
      deleteMoveFixture({
        id: "p-c1",
        proposal_type: "OP_COURSE_SOFT_DELETE",
        payload: { course_id: "course-1" },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "确认删除课程" }),
    );
    expect(
      await screen.findByText("课程已删除（含 2 条记录）。"),
    ).toBeVisible();
  });

  it("OP_RECORD_MOVE_COURSE 预览：记录 + 课程 before/after + 语义提示", async () => {
    get.mockResolvedValue({ id: "course-9", name: "分布式系统" });
    listProposals.mockResolvedValue([
      deleteMoveFixture({
        id: "p-m1",
        proposal_type: "OP_RECORD_MOVE_COURSE",
        payload: { record_id: "rec-1", target_course_id: "course-9" },
        snapshot: {
          updated_at: "2026-09-21T08:00:00",
          title: "第 1 讲 一致性哈希",
          status: "COMPLETED",
          course_id: "course-1",
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("第 1 讲 一致性哈希")).toBeVisible();
    expect(await screen.findByText("分布式系统")).toBeVisible();
    expect(screen.getByText("所属课程")).toBeVisible();
    expect(screen.getByRole("button", { name: "确认迁移记录" })).toBeEnabled();
  });

  it("OP_RECORD_MOVE_COURSE 确认转回执：记录入口跳转", async () => {
    get.mockResolvedValue({ id: "course-9", name: "分布式系统" });
    confirmProposal.mockResolvedValue({
      ...deleteMoveFixture({
        id: "p-m1",
        proposal_type: "OP_RECORD_MOVE_COURSE",
        payload: { record_id: "rec-1", target_course_id: "course-9" },
      }),
      status: "APPLIED",
      result: {
        record_id: "rec-1",
        before_course_id: "course-1",
        after_course_id: "course-9",
      },
    });
    listProposals.mockResolvedValue([
      deleteMoveFixture({
        id: "p-m1",
        proposal_type: "OP_RECORD_MOVE_COURSE",
        payload: { record_id: "rec-1", target_course_id: "course-9" },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "确认迁移记录" }),
    );
    expect(await screen.findByText("记录已迁移。")).toBeVisible();
    const link = screen.getByRole("link", { name: "打开记录" });
    expect(link).toHaveAttribute("href", "/records/$recordId");
  });

  it("APPLIED 回执行呈现撤销入口：点击调撤销端点（工单 06 补充）", async () => {
    listProposals.mockResolvedValue([
      deleteMoveFixture({
        id: "p-u1",
        proposal_type: "OP_LIBRARY_ITEM_UPDATE",
        payload: { item_id: "item-1", title: "java 高级教程928" },
        status: "APPLIED",
        result: { item_id: "item-1" },
      }),
    ]);
    listOperations.mockResolvedValue([
      operationFixture({ id: "op-u1", proposal_id: "p-u1" }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);

    expect(await screen.findByText("条目已修改。")).toBeVisible();
    const undoButton = screen.getByRole("button", { name: "撤销" });
    expect(undoButton).toBeVisible();
    undoOperation.mockResolvedValue(operationFixture({ id: "comp-1" }));
    fireEvent.click(undoButton);
    await waitFor(() => expect(undoOperation).toHaveBeenCalledWith("op-u1"));
  });

  it("已撤销的回执行显示标记不显示按钮；无关联 operation 行不渲染入口", async () => {
    listProposals.mockResolvedValue([
      deleteMoveFixture({
        id: "p-u1",
        proposal_type: "OP_LIBRARY_ITEM_UPDATE",
        payload: { item_id: "item-1", title: "java 高级教程928" },
        status: "APPLIED",
        result: { item_id: "item-1" },
      }),
      deleteMoveFixture({
        id: "p-u2",
        proposal_type: "OP_LIBRARY_ITEM_ARCHIVE",
        payload: { item_id: "item-2" },
        status: "APPLIED",
        result: { item_id: "item-2" },
      }),
    ]);
    // p-u1 已撤销（undone_by 非空）；p-u2 无关联行（历史数据/查询缺席）。
    listOperations.mockResolvedValue([
      operationFixture({
        id: "op-u1",
        proposal_id: "p-u1",
        undone_by: "comp-1",
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);

    expect(await screen.findByText("条目已修改。")).toBeVisible();
    expect(screen.getByText("该操作已撤销。")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "撤销" }),
    ).not.toBeInTheDocument();
  });

  it("不可撤销的回执行就地呈现原因（spec 用户故事 28，创建类无按钮）", async () => {
    listProposals.mockResolvedValue([
      deleteMoveFixture({
        id: "p-text",
        proposal_type: "TEXT_RECORD_ADD",
        payload: { course_id: "c-1", content: "新特性" },
        status: "APPLIED",
        result: { record_id: "r-1" },
      }),
    ]);
    // 保存文本记录＝创建类动作：undoable=false＋注册项声明的原因。
    listOperations.mockResolvedValue([
      operationFixture({
        id: "op-text",
        action: "add_text_record_to_course",
        proposal_id: "p-text",
        undoable: false,
        undo_reason: "创建类动作不在首批撤销范围，如需移除请在记录页手动删除",
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);

    expect(
      await screen.findByText(
        "不可撤销：创建类动作不在首批撤销范围，如需移除请在记录页手动删除",
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "撤销" }),
    ).not.toBeInTheDocument();
  });
});

describe("ChatOperationProposalCard — 学习目标（第三阶段工单 01）", () => {
  it("OP_GOAL_CREATE 预览：目标课程（快照名）+ 类型/标题/期限/投入与单 ACTIVE 提示", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-g1",
        proposal_type: "OP_GOAL_CREATE",
        payload: {
          course_id: "course-1",
          goal_type: "SKILL",
          title: "四周内学会 Agent 工程",
          target_date: "2026-10-27",
          daily_minutes: 60,
          target_score: null,
        },
        snapshot: { updated_at: "2026-09-29T00:00:00Z", name: "Agent 工程" },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("Agent 工程")).toBeVisible();
    expect(screen.getByText("技能掌握")).toBeVisible();
    expect(screen.getByText("四周内学会 Agent 工程")).toBeVisible();
    expect(screen.getByText("2026-10-27")).toBeVisible();
    expect(screen.getByText("每天 60 分钟")).toBeVisible();
    expect(
      screen.getByText("确认后目标生效；同一课程同时只有一个进行中目标。"),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "确认创建目标" })).toBeEnabled();
  });

  it("OP_GOAL_CREATE 确认转回执：课程入口（course_id 在结果投影里）", async () => {
    confirmProposal.mockResolvedValue({
      ...proposalFixture({
        id: "p-g1",
        proposal_type: "OP_GOAL_CREATE",
        payload: { course_id: "course-1", goal_type: "SKILL", title: "目标" },
      }),
      status: "APPLIED",
      result: { goal_id: "goal-1", course_id: "course-1" },
    });
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-g1",
        proposal_type: "OP_GOAL_CREATE",
        payload: { course_id: "course-1", goal_type: "SKILL", title: "目标" },
        snapshot: { updated_at: "2026-09-29T00:00:00Z", name: "Agent 工程" },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "确认创建目标" }),
    );
    expect(await screen.findByText("学习目标已创建。")).toBeVisible();
    expect(screen.getByRole("link", { name: "打开课程" })).toBeVisible();
  });

  it("OP_GOAL_UPDATE 预览：目标标题 + 期限/投入 before/after + 状态流转终态提示", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-g2",
        proposal_type: "OP_GOAL_UPDATE",
        payload: {
          goal_id: "goal-1",
          title: null,
          target_date: "2026-11-30",
          daily_minutes: 90,
          target_score: null,
          status: null,
        },
        snapshot: {
          updated_at: "2026-09-29T00:00:00Z",
          title: "四周内学会 Agent 工程",
          goal_type: "SKILL",
          status: "ACTIVE",
          target_date: "2026-10-27",
          daily_minutes: 60,
          target_score: null,
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("四周内学会 Agent 工程")).toBeVisible();
    // before 旧值删除线 + after 新值。
    expect(screen.getByText("2026-11-30")).toBeVisible();
    const oldDate = screen.getByText("2026-10-27");
    expect(oldDate).toHaveClass("line-through");
    const oldMinutes = screen.getByText("每天 60 分钟");
    expect(oldMinutes).toHaveClass("line-through");
    expect(screen.getByText("每天 90 分钟")).toBeVisible();
    expect(screen.getByRole("button", { name: "确认更新目标" })).toBeEnabled();
  });

  it("OP_GOAL_UPDATE 状态流转预览：完成行 + 终态提示", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-g3",
        proposal_type: "OP_GOAL_UPDATE",
        payload: {
          goal_id: "goal-1",
          title: null,
          target_date: null,
          daily_minutes: null,
          target_score: null,
          status: "COMPLETED",
        },
        snapshot: {
          updated_at: "2026-09-29T00:00:00Z",
          title: "四周内学会 Agent 工程",
          goal_type: "SKILL",
          status: "ACTIVE",
          target_date: null,
          daily_minutes: 60,
          target_score: null,
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("四周内学会 Agent 工程")).toBeVisible();
    expect(screen.getByText("状态变更")).toBeVisible();
    expect(screen.getByText("标记完成")).toBeVisible();
    expect(
      screen.getByText("完成与归档是终态：确认后目标不再接受修改。"),
    ).toBeVisible();
  });
});

describe("ChatOperationProposalCard — 学习计划确认（第三阶段工单 02）", () => {
  const PLAN_PAYLOAD = {
    goal_id: "goal-1",
    phases: [
      {
        title: "第一阶段",
        items: [
          {
            action_type: "STUDY_RECORD",
            content: "精读第 1 讲",
            estimated_minutes: 60,
            reason: "建立基础",
            record_id: "record-1",
            concept_id: null,
            scheduled_date: "2026-01-05",
          },
          {
            action_type: "CUSTOM",
            content: "整理笔记",
            estimated_minutes: 30,
            reason: "巩固记忆",
            record_id: null,
            concept_id: null,
            scheduled_date: "2026-01-06",
          },
        ],
      },
    ],
  };
  const PLAN_SNAPSHOT = {
    updated_at: "2026-09-29T00:00:00Z",
    title: "四周内学会 Agent 工程",
    target_date: "2026-10-27",
    daily_minutes: 60,
    course_name: "Agent 工程",
  };

  it("OP_PLAN_CONFIRM 预览：目标 / 课程 / 排期概览 + 分阶段计划项（可编辑草案，工单 03）", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: PLAN_PAYLOAD,
        snapshot: PLAN_SNAPSHOT,
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("四周内学会 Agent 工程")).toBeVisible();
    expect(screen.getByText("Agent 工程")).toBeVisible();
    expect(
      screen.getByText("共 2 项，约 90 分钟，排期 2026-01-05 ~ 2026-01-06"),
    ).toBeVisible();
    expect(screen.getAllByDisplayValue("第一阶段")[0]).toBeVisible();
    expect(screen.getAllByRole("textbox", { name: "计划内容" })[0]).toHaveValue(
      "精读第 1 讲",
    );
    expect(screen.getAllByRole("textbox", { name: "计划内容" })[1]).toHaveValue(
      "整理笔记",
    );
    expect(screen.getByText("学资料")).toBeVisible();
    expect(screen.getByText("自由任务")).toBeVisible();
    // spec 用户故事 10：逐项生成理由在确认位置可见。
    expect(screen.getByText("理由：建立基础")).toBeVisible();
    expect(screen.getByText("理由：巩固记忆")).toBeVisible();
    // 工单 03：草案卡可编辑（日期 / 时长 / 删项 / 排序）。
    const dates = screen.getAllByLabelText("排期日期");
    expect(dates).toHaveLength(2);
    expect(dates[0]).toHaveValue("2026-01-05");
    expect(screen.getAllByLabelText("预估时长（分钟）")[0]).toHaveValue(60);
    const moveUp = screen.getAllByRole("button", { name: "上移" });
    const moveDown = screen.getAllByRole("button", { name: "下移" });
    expect(moveUp[0]).toBeDisabled();
    expect(moveUp[1]).toBeEnabled();
    expect(moveDown[0]).toBeEnabled();
    expect(moveDown[1]).toBeDisabled();
    expect(screen.getByRole("button", { name: "确认学习计划" })).toBeEnabled();
  });

  it("旧修订确认失败后就地读取新稿，再次确认使用新修订", async () => {
    const proposal = proposalFixture({
      id: "p-p1",
      proposal_type: "OP_PLAN_CONFIRM",
      payload: PLAN_PAYLOAD,
      snapshot: PLAN_SNAPSHOT,
    });
    listProposals.mockResolvedValue([proposal]);
    const approvals: DraftApproval[] = [];
    server.use(
      http.post(
        `${TEST_SIDECAR_URL}/api/proposals/p-p1/confirm`,
        async ({ request }) => {
          const approval = (await request.json()) as DraftApproval;
          approvals.push(approval);
          if (approval.draft_revision !== 2)
            return HttpResponse.json(
              {
                code: "PLAN_DRAFT_REVISION_CONFLICT",
                detail: "草稿修订已变化",
              },
              { status: 409 },
            );
          const draft = savedDrafts.get(proposal.id);
          if (draft)
            savedDrafts.set(proposal.id, {
              ...draft,
              proposal_status: "APPLIED",
              approved_revision: 2,
            });
          return HttpResponse.json({
            ...proposal,
            status: "APPLIED",
            result: { plan_version: 1, item_count: 2 },
          });
        },
      ),
    );
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    await screen.findByText("已保存，修订 1");
    const draft = savedDrafts.get(proposal.id);
    if (!draft) throw new Error("初始编辑稿未读取");
    const payload = structuredClone(draft.payload);
    payload.phases[0].items[0].estimated_minutes = 90;
    savedDrafts.set(proposal.id, { ...draft, revision: 2, payload });
    fireEvent.click(screen.getByRole("button", { name: "确认学习计划" }));
    await screen.findByText("已保存，修订 2");
    expect(
      screen.getAllByRole("spinbutton", { name: "预估时长（分钟）" })[0],
    ).toHaveValue(90);
    fireEvent.click(screen.getByRole("button", { name: "确认学习计划" }));
    await screen.findByText("学习计划已生效（第 1 版，2 项）。");
    expect(approvals).toEqual([
      { draft_id: "draft-p-p1", draft_revision: 1 },
      { draft_id: "draft-p-p1", draft_revision: 2 },
    ]);
  });

  it("确认途中切换返回后留下的未保存输入，在失败回查时保留", async () => {
    const proposal = proposalFixture({
      id: "p-p1",
      proposal_type: "OP_PLAN_CONFIRM",
      payload: PLAN_PAYLOAD,
      snapshot: PLAN_SNAPSHOT,
    });
    listProposals.mockResolvedValue([proposal]);
    let confirming = false;
    let reads = 0;
    let releaseConfirm: (() => void) | undefined;
    const confirmGate = new Promise<void>((resolve) => {
      releaseConfirm = resolve;
    });
    server.use(
      http.post(`${TEST_SIDECAR_URL}/api/proposals/p-p1/confirm`, async () => {
        confirming = true;
        await confirmGate;
        return HttpResponse.json(
          { code: "PLAN_DRAFT_REVISION_CONFLICT", detail: "草稿修订已变化" },
          { status: 409 },
        );
      }),
      http.put(`${TEST_SIDECAR_URL}/api/proposals/p-p1/plan-draft`, () =>
        HttpResponse.json({ code: "INTERNAL_ERROR" }, { status: 500 }),
      ),
    );
    const view = <ChatOperationProposalCard sessionId={SESSION_ID} />;
    const { unmount, queryClient } = renderWithQuery(view);
    await screen.findByText("已保存，修订 1");
    fireEvent.click(screen.getByRole("button", { name: "确认学习计划" }));
    await waitFor(() => expect(confirming).toBe(true));
    const draft = savedDrafts.get(proposal.id);
    if (!draft) throw new Error("初始编辑稿未读取");
    const latest = { ...draft, revision: 2 };
    savedDrafts.set(proposal.id, latest);
    server.use(
      http.get(`${TEST_SIDECAR_URL}/api/proposals/p-p1/plan-draft`, () => {
        reads += 1;
        return HttpResponse.json(latest);
      }),
    );
    unmount();
    render(
      <QueryClientProvider client={queryClient}>{view}</QueryClientProvider>,
    );
    await screen.findByText("已保存，修订 2");
    fireEvent.change(
      screen.getAllByRole("spinbutton", { name: "预估时长（分钟）" })[0],
      {
        target: { value: "75" },
      },
    );
    await screen.findByText("保存失败，编辑已保留");
    const readsBeforeFailure = reads;
    releaseConfirm?.();
    await waitFor(() => expect(reads).toBeGreaterThan(readsBeforeFailure));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(
      screen.getAllByRole("spinbutton", { name: "预估时长（分钟）" })[0],
    ).toHaveValue(75);
    expect(screen.getByText("保存失败，编辑已保留")).toBeVisible();
    expect(screen.getByRole("button", { name: "确认学习计划" })).toBeDisabled();
  });

  it.each([
    ["OP_PLAN_CONFIRM", "确认学习计划"],
    ["OP_PLAN_REGENERATE", "确认重排学习计划"],
  ])(
    "%s 草案编辑：改日期 / 改时长后按保存修订确认",
    async (proposalType, acceptLabel) => {
      confirmProposal.mockResolvedValue({
        ...proposalFixture({
          id: "p-p1",
          proposal_type: proposalType,
          payload: PLAN_PAYLOAD,
        }),
        status: "APPLIED",
        result: { plan_version: 1, item_count: 2, course_id: "course-9" },
      });
      listProposals.mockResolvedValue([
        proposalFixture({
          id: "p-p1",
          proposal_type: proposalType,
          payload: PLAN_PAYLOAD,
          snapshot: PLAN_SNAPSHOT,
        }),
      ]);
      renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
      const dateInputs = await screen.findAllByLabelText("排期日期");
      fireEvent.change(dateInputs[0], {
        target: { value: "2026-01-07" },
      });
      fireEvent.change(screen.getAllByLabelText("预估时长（分钟）")[1], {
        target: { value: "45" },
      });
      await waitFor(() =>
        expect(screen.getByRole("button", { name: acceptLabel })).toBeEnabled(),
      );
      fireEvent.click(screen.getByRole("button", { name: acceptLabel }));
      await waitFor(() => {
        expect(confirmProposal).toHaveBeenCalledWith("p-p1", {
          draft_id: "draft-p-p1",
          draft_revision: 3,
        });
      });
      const saved = savedDrafts.get("p-p1")!;
      expect(saved.payload.phases[0].items[0].scheduled_date).toBe(
        "2026-01-07",
      );
      expect(saved.payload.phases[0].items[1].estimated_minutes).toBe(45);
    },
  );

  it.each([
    ["OP_PLAN_CONFIRM", "确认学习计划"],
    ["OP_PLAN_REGENERATE", "确认重排学习计划"],
  ])(
    "%s 草案编辑：排序删项自动保存，重开恢复后确认",
    async (proposalType, acceptLabel) => {
      confirmProposal.mockResolvedValue({
        ...proposalFixture({
          id: "p-p1",
          proposal_type: proposalType,
          payload: PLAN_PAYLOAD,
        }),
        status: "APPLIED",
        result: { plan_version: 1, item_count: 1 },
      });
      listProposals.mockResolvedValue([
        proposalFixture({
          id: "p-p1",
          proposal_type: proposalType,
          payload: PLAN_PAYLOAD,
          snapshot: PLAN_SNAPSHOT,
        }),
      ]);
      const view = <ChatOperationProposalCard sessionId={SESSION_ID} />;
      const { unmount, queryClient } = renderWithQuery(view);
      // 下移首项（顺序交换为 整理笔记 → 精读第 1 讲）+ 删除当前末项（精读第 1 讲）。
      fireEvent.click(
        (await screen.findAllByRole("button", { name: "下移" }))[0],
      );
      fireEvent.click(screen.getAllByRole("button", { name: "删除此项" })[1]);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: acceptLabel })).toBeEnabled(),
      );
      unmount();
      render(
        <QueryClientProvider client={queryClient}>{view}</QueryClientProvider>,
      );
      expect(
        (await screen.findAllByRole("textbox", { name: "计划内容" }))[0],
      ).toHaveValue("整理笔记");
      expect(screen.queryByText("精读第 1 讲")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: acceptLabel }));
      await waitFor(() => {
        const call = confirmProposal.mock.calls[0];
        expect(call?.[0]).toBe("p-p1");
        expect(call?.[1]).toEqual({
          draft_id: "draft-p-p1",
          draft_revision: 3,
        });
        const items = savedDrafts.get("p-p1")!.payload.phases[0].items;
        expect(items).toHaveLength(1);
        expect(items[0]?.content).toBe("整理笔记");
      });
    },
  );

  it("草案编辑：删光计划项后确认被禁用并提示（服务端 schema 同口径兜底）", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: PLAN_PAYLOAD,
        snapshot: PLAN_SNAPSHOT,
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    // 逐次重查询点击（删除后列表重渲染，旧按钮引用会失效）。
    for (let index = 0; index < 2; index += 1) {
      fireEvent.click(
        (await screen.findAllByRole("button", { name: "删除此项" }))[0],
      );
    }
    expect(
      await screen.findByText("至少保留一个计划项才能确认。"),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "确认学习计划" })).toBeDisabled();
    expect(confirmProposal).not.toHaveBeenCalled();
  });

  it("OP_PLAN_ITEM_UPDATE 预览：目标项 + 修改字段 before/after", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-u1",
        proposal_type: "OP_PLAN_ITEM_UPDATE",
        payload: {
          item_id: "item-1",
          scheduled_date: "2026-01-08",
          estimated_minutes: 90,
        },
        snapshot: {
          item_id: "item-1",
          plan_id: "plan-1",
          plan_version: 1,
          plan_status: "ACTIVE",
          goal_status: "ACTIVE",
          phase_title: "第一阶段",
          content: "精读第 1 讲",
          scheduled_date: "2026-01-05",
          estimated_minutes: 60,
          status: "PENDING",
          user_locked: false,
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("精读第 1 讲")).toBeVisible();
    expect(screen.getByText("2026-01-05")).toHaveClass("line-through");
    expect(screen.getByText("2026-01-08")).toBeVisible();
    expect(screen.getByText("60 分钟")).toHaveClass("line-through");
    expect(screen.getByText("90 分钟")).toBeVisible();
    expect(
      screen.getByText("修改确认后立即生效，保留状态按明确选择执行。"),
    ).toBeVisible();
  });

  it("OP_PLAN_ITEM_COMPLETE 预览：目标项 + 完成语义提示", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-c1",
        proposal_type: "OP_PLAN_ITEM_COMPLETE",
        payload: { item_id: "item-1" },
        snapshot: {
          item_id: "item-1",
          plan_id: "plan-1",
          plan_version: 1,
          plan_status: "ACTIVE",
          goal_status: "ACTIVE",
          phase_title: "第一阶段",
          content: "精读第 1 讲",
          scheduled_date: "2026-01-05",
          estimated_minutes: 60,
          status: "PENDING",
          user_locked: false,
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(await screen.findByText("精读第 1 讲")).toBeVisible();
    expect(
      screen.getByText("完成只记录执行事实，不会直接提高概念掌握度。"),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "确认完成计划项" }),
    ).toBeEnabled();
  });

  it("OP_PLAN_REGENERATE 编辑保留锁定项与相邻同名阶段边界", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-g1",
        proposal_type: "OP_PLAN_REGENERATE",
        payload: {
          goal_id: "goal-1",
          phases: [
            {
              title: "第一阶段",
              items: Array.from({ length: 15 }, (_, index) => ({
                action_type: "STUDY_RECORD",
                content: `精读第 ${index + 1} 讲`,
                estimated_minutes: 60,
                reason: "建立基础",
                record_id: "record-1",
                concept_id: null,
                scheduled_date: "2026-01-05",
                user_locked: true,
              })),
            },
            {
              title: "第一阶段",
              items: [
                { ...PLAN_PAYLOAD.phases[0].items[1], user_locked: false },
              ],
            },
          ],
        },
        snapshot: {
          ...PLAN_SNAPSHOT,
          active_plan_version: 1,
          active_plan_updated_at: "2026-09-29T00:00:00Z",
        },
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(
      (await screen.findAllByRole("textbox", { name: "计划内容" }))[0],
    ).toHaveValue("精读第 1 讲");
    expect(
      screen.getAllByRole("spinbutton", { name: "预估时长（分钟）" })[0],
    ).toBeVisible();
    expect(
      screen.getAllByRole("spinbutton", { name: "预估时长（分钟）" })[0],
    ).toBeDisabled();
    expect(
      screen.getAllByRole("button", { name: "删除此项" })[0],
    ).toBeDisabled();
    expect(
      screen
        .getAllByRole("checkbox", { name: "保留此安排" })
        .filter((box) => box.getAttribute("aria-checked") === "true"),
    ).toHaveLength(15);
    fireEvent.change(
      screen.getAllByRole("spinbutton", { name: "预估时长（分钟）" })[15],
      {
        target: { value: "25" },
      },
    );
    await waitFor(() =>
      expect(screen.getByText("已保存，修订 2")).toBeVisible(),
    );
    expect(
      savedDrafts
        .get("p-g1")
        ?.payload.phases.map((phase) => phase.items.length),
    ).toEqual([15, 1]);
    expect(
      screen.getByText(
        "确认后新版本生效、旧版本只读保留；带「保留」标记的是你手动锁定过的项，原样带入不被重排。",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "确认重排学习计划" }),
    ).toBeEnabled();
  });

  it("OP_PLAN_CONFIRM 重新生成：放弃旧草案（REJECTED 终态）+ 代发重排指令", async () => {
    const onSendMessage = vi.fn();
    rejectProposal.mockResolvedValue(
      proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: PLAN_PAYLOAD,
      }),
    );
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: PLAN_PAYLOAD,
        snapshot: PLAN_SNAPSHOT,
      }),
    ]);
    renderWithQuery(
      <ChatOperationProposalCard
        sessionId={SESSION_ID}
        onSendMessage={onSendMessage}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "重新生成草案" }),
    );
    await waitFor(() => {
      expect(rejectProposal).toHaveBeenCalledWith("p-p1", true);
      expect(onSendMessage).toHaveBeenCalledWith(
        "请基于课程资料为目标 goal-1 重新生成一份学习计划草案",
      );
    });
    // 旧草案以 REJECTED 终态失效，回执如实呈现「已放弃」。
    expect(await screen.findByText("已放弃，编辑稿已保留。")).toBeVisible();
    expect(confirmProposal).not.toHaveBeenCalled();
  });

  it("OP_PLAN_CONFIRM 重新生成按钮：未传发送回调时不渲染（prop 门控）", async () => {
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: PLAN_PAYLOAD,
        snapshot: PLAN_SNAPSHOT,
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    expect(
      await screen.findByRole("button", { name: "确认学习计划" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "重新生成草案" }),
    ).not.toBeInTheDocument();
  });

  it("OP_PLAN_CONFIRM 预览：计划项内容与理由展示全文，不截断", async () => {
    const longContent =
      "通读官方文档的快速入门与核心概念章节并整理思维导图".repeat(4);
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: {
          ...PLAN_PAYLOAD,
          phases: [
            {
              title: "第一阶段",
              items: [
                {
                  action_type: "CUSTOM",
                  content: longContent,
                  estimated_minutes: 45,
                  reason: "先建立整体框架再深入细节，避免一开始陷入局部。",
                  record_id: null,
                  concept_id: null,
                  scheduled_date: "2026-01-05",
                },
              ],
            },
          ],
        },
        snapshot: PLAN_SNAPSHOT,
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    // 超过旧截断上限（60 字）的内容全文可见（含尾部文字、无省略号截断）。
    expect(
      (await screen.findAllByRole("textbox", { name: "计划内容" }))[0],
    ).toHaveValue(longContent);
    expect(
      screen.getByText("理由：先建立整体框架再深入细节，避免一开始陷入局部。"),
    ).toBeVisible();
  });

  it("OP_PLAN_CONFIRM 确认转回执：版本与项数 + 课程入口", async () => {
    confirmProposal.mockResolvedValue({
      ...proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: PLAN_PAYLOAD,
      }),
      status: "APPLIED",
      result: {
        plan_id: "plan-1",
        goal_id: "goal-1",
        course_id: "course-1",
        plan_version: 1,
        item_count: 2,
        first_date: "2026-01-05",
        last_date: "2026-01-06",
      },
    });
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: PLAN_PAYLOAD,
        snapshot: PLAN_SNAPSHOT,
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "确认学习计划" }),
    );
    expect(
      await screen.findByText("学习计划已生效（第 1 版，2 项）。"),
    ).toBeVisible();
    expect(screen.getByText("打开课程")).toBeVisible();
  });

  it("OP_PLAN_CONFIRM 拒绝转回执：未保存文案", async () => {
    rejectProposal.mockResolvedValue({
      ...proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: PLAN_PAYLOAD,
      }),
      status: "REJECTED",
      result: null,
    });
    listProposals.mockResolvedValue([
      proposalFixture({
        id: "p-p1",
        proposal_type: "OP_PLAN_CONFIRM",
        payload: PLAN_PAYLOAD,
        snapshot: PLAN_SNAPSHOT,
      }),
    ]);
    renderWithQuery(<ChatOperationProposalCard sessionId={SESSION_ID} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "放弃学习计划" }),
    );
    expect(await screen.findByText("已放弃，编辑稿已保留。")).toBeVisible();
  });
});
