// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { renderWithQuery } from "@/test/test-utils";
import type { AgentProposalOut } from "@/features/library/api/library";
import { DurablePlanDraft } from "@/features/workbench/DurablePlanDraft";
import type { PlanDraft } from "@/features/workbench/planDraftApi";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

function draftFixture() {
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/:id/plan-draft/references`,
      () => HttpResponse.json({ records: [], concepts: [], truncated: false }),
    ),
  );
  const content = {
    clear_daily_limit: false,
    goal_id: "goal-1",
    phases: [
      {
        title: "学习",
        items: [
          {
            draft_item_id: "item-A",
            action_type: "CUSTOM" as const,
            content: "A",
            reason: "学习",
            estimated_minutes: 30,
            scheduled_date: "2026-10-24",
            user_locked: false,
          },
        ],
      },
    ],
  };
  const proposal: AgentProposalOut = {
    id: "proposal-1",
    session_id: "chat-1",
    message_id: null,
    proposal_type: "OP_PLAN_CONFIRM",
    target_type: "goal",
    target_id: "goal-1",
    status: "PENDING",
    payload: content,
    error_code: null,
    created_at: "2026-10-24T00:00:00Z",
    decided_at: null,
  };
  const draft: PlanDraft = {
    inherited_locked_item_ids: [],
    id: "draft-1",
    proposal_id: proposal.id,
    goal_id: content.goal_id,
    base_plan_id: null,
    revision: 1,
    approved_revision: null,
    original_available: true,
    decision_reason: null,
    proposal_status: "PENDING",
    payload: content,
    saved_at: "2026-10-24T00:00:00Z",
  };
  const view = (
    <DurablePlanDraft
      proposal={proposal}
      busy={false}
      onConfirm={vi.fn()}
      onReject={() => {}}
    />
  );
  return { proposal, draft, view };
}

it("每项只显示一个描述框，独立保存并同步名称，重开后保留修改", async () => {
  const { proposal, draft: initial, view } = draftFixture();
  const item = initial.payload.phases[0].items[0];
  initial.payload.phases[0].items = ["A", "B", "C"].map((name) => ({
    ...item,
    content: name,
    draft_item_id: `item-${name}`,
  }));
  let draft = initial;
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      () => HttpResponse.json(draft),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async ({ request }) => {
        const body = (await request.json()) as {
          payload: PlanDraft["payload"];
        };
        draft = {
          ...draft,
          payload: body.payload,
          revision: draft.revision + 1,
        };
        return HttpResponse.json(draft);
      },
    ),
  );
  const { unmount, queryClient } = renderWithQuery(view);
  const names = await screen.findAllByRole("textbox", { name: "计划内容" });
  expect(screen.queryByRole("textbox", { name: "任务名称" })).toBeNull();
  expect(names).toHaveLength(3);
  expect(names.map((field) => (field as HTMLInputElement).value)).toEqual([
    "A",
    "B",
    "C",
  ]);
  expect(screen.getAllByRole("textbox", { name: "阶段名称" })).toHaveLength(1);
  fireEvent.change(names[0], { target: { value: "只修改 A" } });
  await screen.findByText("已保存，修订 2");
  expect(names[0]).toHaveValue("只修改 A");
  expect(names[1]).toHaveValue("B");
  expect(names[2]).toHaveValue("C");
  expect(screen.getByRole("textbox", { name: "阶段名称" })).toHaveValue("学习");
  expect(draft.payload.phases[0].items.map((entry) => entry.content)).toEqual([
    "只修改 A",
    "B",
    "C",
  ]);
  expect(draft.payload.phases[0].items[0].title).toBe("只修改 A");
  unmount();
  render(
    <QueryClientProvider client={queryClient}>{view}</QueryClientProvider>,
  );
  expect(
    (await screen.findAllByRole("textbox", { name: "计划内容" }))[0],
  ).toHaveValue("只修改 A");
  expect(screen.getAllByRole("textbox", { name: "计划内容" })[1]).toHaveValue(
    "B",
  );
});

it("编辑内容、阶段与明确保留后保存，上限超量只提示而不丢稿", async () => {
  const { proposal, draft: initial, view } = draftFixture();
  let draft = initial;
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      () => HttpResponse.json(draft),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async ({ request }) => {
        const body = (await request.json()) as {
          payload: PlanDraft["payload"];
        };
        draft = {
          ...draft,
          payload: body.payload,
          revision: draft.revision + 1,
        };
        return HttpResponse.json(draft);
      },
    ),
  );
  const { rerender, queryClient } = renderWithQuery(view);
  fireEvent.change(await screen.findByRole("textbox", { name: "计划内容" }), {
    target: { value: "重新整理缓存知识" },
  });
  await screen.findByText("已保存，修订 2");
  fireEvent.change(screen.getByRole("textbox", { name: "阶段名称" }), {
    target: { value: "巩固阶段" },
  });
  await screen.findByText("已保存，修订 3");
  fireEvent.click(screen.getByRole("checkbox", { name: "保留此安排" }));
  await screen.findByText("已保存，修订 4");
  fireEvent.change(
    screen.getByRole("spinbutton", { name: "此计划每日上限（分钟）" }),
    { target: { value: "20" } },
  );
  await screen.findByText("已保存，修订 5");
  expect(screen.getByText(/超过每日上限 20 分钟/)).toBeVisible();
  expect(draft.payload.phases[0].title).toBe("巩固阶段");
  expect(draft.payload.phases[0].items[0]).toMatchObject({
    content: "重新整理缓存知识",
    user_locked: true,
    draft_item_id: "item-A",
  });
  expect(draft.payload.daily_limit_minutes).toBe(20);
  fireEvent.change(
    screen.getByRole("spinbutton", { name: "此计划每日上限（分钟）" }),
    { target: { value: "45" } },
  );
  await screen.findByText("已保存，修订 6");
  draft = {
    ...draft,
    proposal_status: "APPLIED",
    approved_revision: draft.revision,
  };
  rerender(
    <QueryClientProvider client={queryClient}>
      <DurablePlanDraft
        proposal={{ ...proposal, status: "APPLIED" }}
        busy={false}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
      />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("此计划每日上限 45 分钟")).toBeVisible();
});

it.each([
  ["计划内容", "Learn ", "Redis", "Learn Redis"],
  ["计划内容", "Learn\n", "Redis", "Learn\nRedis"],
  ["阶段名称", "Learn ", "Redis", "Learn Redis"],
])("%s 的保存回执保留正在输入的 %j", async (name, first, next, expected) => {
  const { proposal, draft: initial, view } = draftFixture();
  let draft = initial;
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      () => HttpResponse.json(draft),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async ({ request }) => {
        const body = (await request.json()) as {
          payload: PlanDraft["payload"];
        };
        draft = {
          ...draft,
          revision: draft.revision + 1,
          payload: {
            ...body.payload,
            phases: body.payload.phases.map((phase) => ({
              ...phase,
              title: phase.title.trim(),
              items: phase.items.map((item) => ({
                ...item,
                content: item.content.trim(),
                title: item.title?.trim() ?? null,
              })),
            })),
          },
        };
        return HttpResponse.json(draft);
      },
    ),
  );
  renderWithQuery(view);
  const field = await screen.findByRole<HTMLInputElement | HTMLTextAreaElement>(
    "textbox",
    { name },
  );
  field.focus();
  fireEvent.change(field, { target: { value: first } });
  await screen.findByText("已保存，修订 2");
  expect(field).toHaveValue(first);
  fireEvent.change(field, { target: { value: field.value + next } });
  await screen.findByText("已保存，修订 3");
  expect(field).toHaveValue(expected);
  fireEvent.change(field, { target: { value: expected + " " } });
  await screen.findByText("已保存，修订 4");
  expect(field).toHaveValue(expected + " ");
  act(() => field.blur());
  expect(field).toHaveValue(expected);
  expect(
    name === "阶段名称"
      ? draft.payload.phases[0].title
      : draft.payload.phases[0].items[0].content,
  ).toBe(expected);
});

it.each([8, 16])(
  "独立中间项时保留原分组，并按实际 %i 阶段上限限制后续结构操作",
  async (maxPhases) => {
    const { proposal, draft: initial, view } = draftFixture();
    proposal.proposal_type =
      maxPhases === 16 ? "OP_PLAN_REGENERATE" : "OP_PLAN_CONFIRM";
    const item = initial.payload.phases[0].items[0];
    initial.payload.phases = Array.from(
      { length: maxPhases - 1 },
      (_, phaseIndex) => ({
        title: phaseIndex < 2 ? "同名阶段" : `阶段 ${phaseIndex + 1}`,
        items: (phaseIndex === 0 ? ["A", "B", "C"] : [`D${phaseIndex}`]).map(
          (content) => ({ ...item, content, draft_item_id: `item-${content}` }),
        ),
      }),
    );
    let draft = initial;
    const requests: PlanDraft["payload"][] = [];
    server.use(
      http.get(
        `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
        () => HttpResponse.json(draft),
      ),
      http.put(
        `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
        async ({ request }) => {
          const body = (await request.json()) as {
            payload: PlanDraft["payload"];
          };
          requests.push(body.payload);
          if (body.payload.phases.length > maxPhases)
            return HttpResponse.json(
              { code: "PLAN_DRAFT_INVALID" },
              { status: 422 },
            );
          draft = {
            ...draft,
            revision: draft.revision + 1,
            payload: body.payload,
          };
          return HttpResponse.json(draft);
        },
      ),
    );
    renderWithQuery(view);
    fireEvent.click(
      (await screen.findAllByRole("button", { name: "独立阶段" }))[1],
    );
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].phases).toHaveLength(maxPhases);
    await screen.findByText("已保存，修订 2");
    expect(draft.payload.phases[0].items.map((entry) => entry.content)).toEqual(
      ["A", "C"],
    );
    expect(draft.payload.phases[1].items[0]).toMatchObject({
      content: "B",
      draft_item_id: "item-B",
    });
    expect(draft.payload.phases[2].title).toBe("同名阶段");
    expect(screen.getByRole("button", { name: "添加阶段" })).toBeDisabled();
    expect(
      screen.getAllByRole("button", { name: "独立阶段" })[0],
    ).toBeDisabled();
    const down = screen.getAllByRole("button", { name: "下移" });
    expect(down[1]).toBeDisabled();
    fireEvent.click(down[1]);
    fireEvent.click(down[0]);
    await screen.findByText("已保存，修订 3");
    expect(requests).toHaveLength(2);
    expect(draft.payload.phases).toHaveLength(maxPhases);
    expect(draft.payload.phases[0].items.map((entry) => entry.content)).toEqual(
      ["C", "A"],
    );
  },
);

it("保存失败保留编辑，切换后可重试，确认只提交实际保存的修订", async () => {
  const { proposal, draft: initial } = draftFixture();
  let draft = initial;
  let fail = true;
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      () => HttpResponse.json(draft),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async ({ request }) => {
        if (fail)
          return HttpResponse.json(
            { code: "INTERNAL_ERROR", detail: "save failed" },
            { status: 500 },
          );
        const body = (await request.json()) as {
          base_revision: number;
          payload: PlanDraft["payload"];
        };
        expect(body.base_revision).toBe(1);
        draft = { ...draft, payload: body.payload, revision: 2 };
        return HttpResponse.json(draft);
      },
    ),
  );
  const confirm = vi.fn();
  const view = (
    <DurablePlanDraft
      proposal={proposal}
      busy={false}
      onConfirm={confirm}
      onReject={() => {}}
    />
  );
  const { unmount, queryClient } = renderWithQuery(view);
  const minutes = await screen.findByRole("spinbutton", {
    name: "预估时长（分钟）",
  });
  fireEvent.change(minutes, { target: { value: "45" } });
  await screen.findByText("保存失败，编辑已保留");
  expect(minutes).toHaveValue(45);
  expect(screen.getByRole("button", { name: "确认学习计划" })).toBeDisabled();
  unmount();
  render(
    <QueryClientProvider client={queryClient}>{view}</QueryClientProvider>,
  );
  expect(
    await screen.findByRole("spinbutton", { name: "预估时长（分钟）" }),
  ).toHaveValue(45);
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "重试保存" }));
  await screen.findByText("已保存，修订 2");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "确认学习计划" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "确认学习计划" }));
  expect(confirm).toHaveBeenCalledWith({
    draft_id: "draft-1",
    draft_revision: 2,
  });
  expect(draft.payload.phases[0].items[0].estimated_minutes).toBe(45);
});

it("保存期间迟到的旧读取不会覆盖已保存修订", async () => {
  const { proposal, draft: original, view } = draftFixture();
  let draft = original;
  let hold = false;
  let reading = false;
  let responded = false;
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async () => {
        const snapshot = draft;
        if (hold) {
          reading = true;
          await gate;
          responded = true;
        }
        return HttpResponse.json(snapshot);
      },
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async ({ request }) => {
        const body = (await request.json()) as {
          payload: PlanDraft["payload"];
        };
        draft = { ...draft, payload: body.payload, revision: 2 };
        return HttpResponse.json(draft);
      },
    ),
  );
  const { unmount, queryClient } = renderWithQuery(view);
  await screen.findByText("已保存，修订 1");
  unmount();
  hold = true;
  render(
    <QueryClientProvider client={queryClient}>{view}</QueryClientProvider>,
  );
  await waitFor(() => expect(reading).toBe(true));
  fireEvent.change(
    screen.getByRole("spinbutton", { name: "预估时长（分钟）" }),
    { target: { value: "45" } },
  );
  await screen.findByText("已保存，修订 2");
  release?.();
  await waitFor(() => expect(responded).toBe(true));
  expect(
    screen.getByRole("spinbutton", { name: "预估时长（分钟）" }),
  ).toHaveValue(45);
  expect(screen.getByText("已保存，修订 2")).toBeVisible();
});

it("保存开始后切换返回，迟到的旧读取不会覆盖保存结果或确认修订", async () => {
  const { proposal, draft: original } = draftFixture();
  let draft = original;
  let saving = false;
  let reading = false;
  let responded = false;
  let releaseSave: (() => void) | undefined;
  let releaseRead: (() => void) | undefined;
  const saveGate = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  const readGate = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async () => {
        const snapshot = draft;
        if (saving) {
          reading = true;
          await readGate;
          responded = true;
        }
        return HttpResponse.json(snapshot);
      },
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async ({ request }) => {
        const body = (await request.json()) as {
          payload: PlanDraft["payload"];
        };
        saving = true;
        await saveGate;
        draft = { ...draft, payload: body.payload, revision: 2 };
        return HttpResponse.json(draft);
      },
    ),
  );
  const confirm = vi.fn();
  const view = (
    <DurablePlanDraft
      proposal={proposal}
      busy={false}
      onConfirm={confirm}
      onReject={() => {}}
    />
  );
  const { unmount, queryClient } = renderWithQuery(view);
  fireEvent.change(
    await screen.findByRole("spinbutton", { name: "预估时长（分钟）" }),
    {
      target: { value: "45" },
    },
  );
  await waitFor(() => expect(saving).toBe(true));
  unmount();
  render(
    <QueryClientProvider client={queryClient}>{view}</QueryClientProvider>,
  );
  await waitFor(() => expect(reading).toBe(true));
  releaseSave?.();
  await screen.findByText("已保存，修订 2");
  releaseRead?.();
  await waitFor(() => expect(responded).toBe(true));
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(
    screen.getByRole("spinbutton", { name: "预估时长（分钟）" }),
  ).toHaveValue(45);
  expect(screen.getByText("已保存，修订 2")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "确认学习计划" }));
  expect(confirm).toHaveBeenCalledWith({
    draft_id: "draft-1",
    draft_revision: 2,
  });
});

it("使用已保存版本的读取期间保留后续输入", async () => {
  const { proposal, draft, view } = draftFixture();
  let hold = false;
  let reading = false;
  let responded = false;
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      async () => {
        if (hold) {
          reading = true;
          await gate;
          responded = true;
        }
        return HttpResponse.json(draft);
      },
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      () => HttpResponse.json({ code: "INTERNAL_ERROR" }, { status: 500 }),
    ),
  );
  renderWithQuery(view);
  const input = await screen.findByRole("spinbutton", {
    name: "预估时长（分钟）",
  });
  fireEvent.change(input, { target: { value: "45" } });
  await screen.findByText("保存失败，编辑已保留");
  hold = true;
  fireEvent.click(screen.getByRole("button", { name: "使用已保存版本" }));
  await waitFor(() => expect(reading).toBe(true));
  fireEvent.change(input, { target: { value: "60" } });
  release?.();
  await waitFor(() => expect(responded).toBe(true));
  expect(
    screen.getByRole("spinbutton", { name: "预估时长（分钟）" }),
  ).toHaveValue(60);
  expect(screen.getByRole("button", { name: "确认学习计划" })).toBeDisabled();
});

it("外部窗口批准后重新读取实际批准修订，不把本地未保存稿当作批准稿", async () => {
  const { proposal, draft: original } = draftFixture();
  let draft = original;
  server.use(
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      () => HttpResponse.json(draft),
    ),
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposal.id}/plan-draft`,
      () => HttpResponse.json({ code: "INTERNAL_ERROR" }, { status: 500 }),
    ),
  );
  const props = {
    proposal,
    busy: false,
    onConfirm: vi.fn(),
    onReject: vi.fn(),
  };
  const { rerender, queryClient } = renderWithQuery(
    <DurablePlanDraft {...props} />,
  );
  fireEvent.change(
    await screen.findByRole("spinbutton", { name: "预估时长（分钟）" }),
    {
      target: { value: "45" },
    },
  );
  await screen.findByText("保存失败，编辑已保留");
  draft = {
    ...original,
    revision: 2,
    approved_revision: 2,
    proposal_status: "APPLIED",
    payload: {
      ...original.payload,
      phases: [
        {
          ...original.payload.phases[0],
          items: [
            { ...original.payload.phases[0].items[0], content: "实际批准内容" },
          ],
        },
      ],
    },
  };
  rerender(
    <QueryClientProvider client={queryClient}>
      <DurablePlanDraft
        {...props}
        proposal={{ ...proposal, status: "APPLIED" }}
      />
    </QueryClientProvider>,
  );
  await screen.findByText("已批准，修订 2");
  expect(screen.getByText("实际批准内容")).toBeVisible();
  expect(screen.queryByText("已批准，修订 1")).toBeNull();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(
    screen.getByText("此提案已处理，本窗口未保存的编辑仍保留"),
  ).toBeVisible();
});
