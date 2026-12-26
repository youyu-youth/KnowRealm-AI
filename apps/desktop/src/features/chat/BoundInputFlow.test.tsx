// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  act,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/test/test-utils";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { ChatComposer } from "@/features/chat/ChatComposer";
import { BoundInputBar } from "@/features/chat/BoundInputBar";
import { useBoundInputStore } from "@/features/chat/boundInputStore";
import { useChatTurns } from "@/features/chat/useChatTurns";
import { DurablePlanDraft } from "@/features/workbench/DurablePlanDraft";
import { WorkbenchContext } from "@/features/workbench/WorkbenchContext";
import type { PlanDraft } from "@/features/workbench/planDraftApi";
import type { AgentProposalOut } from "@/features/library/api/library";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

const proposalId = "00000000-0000-4000-8000-000000000001";
const draftId = "00000000-0000-4000-8000-000000000002";
const sessionId = "00000000-0000-4000-8000-000000000003";
const turnId = "00000000-0000-4000-8000-000000000004";

function fixture() {
  const draft: PlanDraft = {
    id: draftId,
    proposal_id: proposalId,
    goal_id: draftId,
    base_plan_id: null,
    revision: 1,
    approved_revision: null,
    original_available: true,
    decision_reason: null,
    inherited_locked_item_ids: [],
    proposal_status: "PENDING",
    saved_at: "2026-10-26T00:00:00Z",
    payload: {
      goal_id: draftId,
      clear_daily_limit: false,
      phases: [
        {
          title: "阶段A",
          items: [
            {
              draft_item_id: "00000000-0000-4000-8000-000000000005",
              content: "任务A",
              title: "任务A",
              action_type: "CUSTOM",
              reason: "基础",
              estimated_minutes: 20,
              scheduled_date: "2026-10-26",
              user_locked: false,
            },
          ],
        },
      ],
    },
  };
  const proposal: AgentProposalOut = {
    id: proposalId,
    session_id: sessionId,
    message_id: null,
    proposal_type: "OP_PLAN_CONFIRM",
    target_type: "goal",
    target_id: draftId,
    status: "PENDING",
    payload: draft.payload,
    error_code: null,
    created_at: "2026-10-26T00:00:00Z",
    decided_at: null,
  };
  return { draft, proposal };
}

function Flow({ proposal }: { proposal: AgentProposalOut }) {
  const [text, setText] = useState("解释这个安排");
  const [show, setShow] = useState(true);
  const turns = useChatTurns(sessionId);
  return (
    <WorkbenchContext.Provider
      value={{
        sessionId,
        items: [],
        openItem: () => {},
        sendMessage: () => {},
        canSend: true,
        registerSend: () => () => {},
      }}
    >
      <button onClick={() => setShow((value) => !value)}>切换对象</button>
      {show ? (
        <DurablePlanDraft
          proposal={proposal}
          busy={false}
          onConfirm={() => {}}
          onReject={() => {}}
        />
      ) : null}
      <BoundInputBar sessionId={sessionId} disabled={false} />
      <ChatComposer
        value={text}
        disabled={false}
        isStreaming={false}
        webSearchEnabled={false}
        webSearchAvailable={false}
        onToggleWebSearch={() => {}}
        onValueChange={setText}
        onSend={(content) => turns.send(content, false)}
        onStop={() => {}}
      />
      {turns.streamError ? <p role="alert">{turns.streamError}</p> : null}
    </WorkbenchContext.Provider>
  );
}

beforeEach(() => {
  useBoundInputStore.setState({ sessions: {}, pending: {} });
});

function mount(proposal: AgentProposalOut) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Flow proposal={proposal} />
    </QueryClientProvider>,
  );
}

function handlers(getDraft: () => PlanDraft) {
  server.use(
    http.get(`${TEST_SIDECAR_URL}/api/proposals/${proposalId}/plan-draft`, () =>
      HttpResponse.json(getDraft()),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/proposals/${proposalId}/plan-draft/references`,
      () => HttpResponse.json({ records: [], concepts: [], truncated: false }),
    ),
    http.get(`${TEST_SIDECAR_URL}/api/chat-sessions/${sessionId}/turns`, () =>
      HttpResponse.json({ turns: [], next_before: null }),
    ),
    http.get(
      `${TEST_SIDECAR_URL}/api/chat-turns/${turnId}/events`,
      () =>
        new HttpResponse('event: done\ndata: {"content":"完成"}\n\n', {
          headers: { "Content-Type": "text/event-stream" },
        }),
    ),
  );
}

it("保存完成前不发送，切换对象保持绑定，受理后解除并清空输入", async () => {
  const { draft: initial, proposal } = fixture();
  let draft = initial;
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requests: Record<string, unknown>[] = [];
  handlers(() => draft);
  server.use(
    http.put(
      `${TEST_SIDECAR_URL}/api/proposals/${proposalId}/plan-draft`,
      async ({ request }) => {
        const body = (await request.json()) as {
          payload: PlanDraft["payload"];
        };
        await gate;
        draft = { ...draft, payload: body.payload, revision: 2 };
        return HttpResponse.json(draft);
      },
    ),
    http.post(
      `${TEST_SIDECAR_URL}/api/chat-sessions/${sessionId}/turns`,
      async ({ request }) => {
        requests.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(
          { id: turnId, status: "COMPLETED", last_seq: 0 },
          { status: 202 },
        );
      },
    ),
  );
  mount(proposal);
  fireEvent.click(await screen.findByRole("button", { name: "追问此草稿" }));
  fireEvent.change(screen.getByRole("textbox", { name: "计划内容" }), {
    target: { value: "修改后的任务" },
  });
  fireEvent.click(screen.getByRole("button", { name: "切换对象" }));
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  expect(requests).toHaveLength(0);
  expect(screen.getByRole("button", { name: "发送" })).toBeDisabled();
  await act(async () => {
    release?.();
  });
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(requests[0].bound_input).toMatchObject({
    target: { object_id: draftId, revision: 2 },
  });
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "取消目标" })).toBeNull(),
  );
  expect(screen.getByRole("textbox", { name: "提问输入框" })).toHaveValue("");
});

it("保存失败不发旧稿，输入和绑定保留", async () => {
  const { draft, proposal } = fixture();
  handlers(() => draft);
  let sent = false;
  server.use(
    http.put(`${TEST_SIDECAR_URL}/api/proposals/${proposalId}/plan-draft`, () =>
      HttpResponse.json(
        { code: "PLAN_DRAFT_REVISION_CONFLICT", detail: "保存冲突" },
        { status: 409 },
      ),
    ),
    http.post(
      `${TEST_SIDECAR_URL}/api/chat-sessions/${sessionId}/turns`,
      () => {
        sent = true;
        return HttpResponse.error();
      },
    ),
  );
  mount(proposal);
  fireEvent.click(await screen.findByRole("button", { name: "追问此草稿" }));
  fireEvent.change(screen.getByRole("textbox", { name: "计划内容" }), {
    target: { value: "不能丢失" },
  });
  await screen.findByRole("button", { name: "重试保存" });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "提问输入框" })).toBeEnabled(),
  );
  expect(sent).toBe(false);
  expect(screen.getByRole("textbox", { name: "提问输入框" })).toHaveValue(
    "解释这个安排",
  );
  expect(screen.getByRole("button", { name: "取消目标" })).toBeVisible();
});

it("网络重试复用原始修订及请求身份，明确持续绑定在受理后保留", async () => {
  const { draft, proposal } = fixture();
  handlers(() => draft);
  const requests: Record<string, unknown>[] = [];
  server.use(
    http.post(
      `${TEST_SIDECAR_URL}/api/chat-sessions/${sessionId}/turns`,
      async ({ request }) => {
        requests.push((await request.json()) as Record<string, unknown>);
        if (requests.length === 1) return HttpResponse.error();
        return HttpResponse.json(
          { id: turnId, status: "COMPLETED", last_seq: 0 },
          { status: 202 },
        );
      },
    ),
  );
  mount(proposal);
  fireEvent.click(await screen.findByRole("button", { name: "追问此草稿" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "后续消息继续使用" }));
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() => expect(requests).toHaveLength(1));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "发送" })).toBeEnabled(),
  );
  expect(screen.getByRole("textbox", { name: "提问输入框" })).toHaveValue(
    "解释这个安排",
  );
  draft.revision = 3;
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(requests[1]).toEqual(requests[0]);
  expect(screen.getByRole("button", { name: "取消目标" })).toBeVisible();
});

it("受理响应丢失后离开聊天再返回，仍用原请求身份回查", async () => {
  const { draft, proposal } = fixture();
  handlers(() => draft);
  const requests: Record<string, unknown>[] = [];
  server.use(
    http.post(
      `${TEST_SIDECAR_URL}/api/chat-sessions/${sessionId}/turns`,
      async ({ request }) => {
        requests.push((await request.json()) as Record<string, unknown>);
        if (requests.length === 1) return HttpResponse.error();
        return HttpResponse.json(
          { id: turnId, status: "COMPLETED", last_seq: 0 },
          { status: 202 },
        );
      },
    ),
  );
  const first = mount(proposal);
  fireEvent.click(await screen.findByRole("button", { name: "追问此草稿" }));
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() => expect(requests).toHaveLength(1));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "发送" })).toBeEnabled(),
  );
  first.unmount();
  mount(proposal);
  await screen.findByRole("button", { name: "追问此草稿" });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(requests[1]).toEqual(requests[0]);
});

it.each([false, true])(
  "长材料续读重试后可选择后半段或跨段片段，跨段=%s",
  async (crossPage) => {
    const { draft, proposal } = fixture();
    handlers(() => draft);
    const requests: Record<string, unknown>[] = [];
    const firstPage = "😀" + "前".repeat(2399);
    const nextPage = "😀所选片段额外内容";
    const reads: Record<string, unknown>[] = [];
    let nextAttempts = 0;
    server.use(
      http.get(`${TEST_SIDECAR_URL}/api/library/items`, () =>
        HttpResponse.json({
          items: [{ id: "material-1", title: "补充资料" }],
          total: 1,
        }),
      ),
      http.get(`${TEST_SIDECAR_URL}/api/library/records`, () =>
        HttpResponse.json([]),
      ),
      http.post(
        `${TEST_SIDECAR_URL}/api/chat-sessions/${sessionId}/context/materials/read`,
        async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>;
          reads.push(body);
          if (body.cursor && ++nextAttempts === 1) {
            return HttpResponse.json(
              {
                code: "INTERNAL_ERROR",
                detail: "后续材料读取失败",
                params: { request_id: "read-more-test" },
              },
              { status: 500 },
            );
          }
          return HttpResponse.json({
            source: {
              source_id: "library:material-1",
              kind: "library",
              title: "补充资料",
              version: "v1",
              locator: {},
            },
            content: body.cursor ? nextPage : firstPage,
            offset: body.cursor ? 2400 : 0,
            next_cursor: body.cursor ? null : "next-v1-2400",
            remaining: body.cursor ? 0 : [...nextPage].length,
          });
        },
      ),
      http.post(
        `${TEST_SIDECAR_URL}/api/chat-sessions/${sessionId}/turns`,
        async ({ request }) => {
          requests.push((await request.json()) as Record<string, unknown>);
          return HttpResponse.json(
            { id: turnId, status: "COMPLETED", last_seq: 0 },
            { status: 202 },
          );
        },
      ),
    );
    mount(proposal);
    fireEvent.click(screen.getByRole("button", { name: "添加本轮材料" }));
    fireEvent.click(await screen.findByRole("button", { name: "补充资料" }));
    const text = await screen.findByRole("textbox", { name: "材料预览" });
    expect(text).toHaveValue(firstPage);
    fireEvent.click(screen.getByRole("button", { name: /继续读取/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "服务器内部错误",
    );
    expect(text).toHaveValue(firstPage);
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await waitFor(() => expect(text).toHaveValue(firstPage + nextPage));
    expect(reads.map((body) => body.cursor)).toEqual([
      undefined,
      "next-v1-2400",
      "next-v1-2400",
    ]);
    expect(
      screen.queryByRole("button", { name: /继续读取/ }),
    ).not.toBeInTheDocument();
    fireEvent.select(text, {
      target: {
        selectionStart: firstPage.length + (crossPage ? -1 : 2),
        selectionEnd: firstPage.length + 6,
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "使用所选片段" }));
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].bound_input).toMatchObject({
      materials: [
        {
          source_id: "library:material-1",
          content: crossPage ? "前😀所选片段" : "所选片段",
          offset: crossPage ? 2399 : 2401,
        },
      ],
    });
  },
);
