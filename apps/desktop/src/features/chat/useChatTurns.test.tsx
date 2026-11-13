// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { libraryKeys } from "@/features/library/api/keys";
import { chatKeys } from "@/features/chat/api/keys";
import { ApiError } from "@/services/http/client";
import { useBoundInputStore } from "@/features/chat/boundInputStore";
import { documentKey } from "@/features/documents/api";
import type { ChatResponseProcess, ChatTurn } from "./api/types";
import { useChatTurns } from "./useChatTurns";

const { chatApi } = vi.hoisted(() => ({
  chatApi: {
    submitTurn: vi.fn(),
    turnEvents: vi.fn(),
    getTurn: vi.fn(),
    findTurnByRequest: vi.fn(),
    activeTurn: vi.fn(),
    cancelTurn: vi.fn(),
    resumeTurn: vi.fn(),
  },
}));

vi.mock("@/features/chat/api/chatSessions", () => ({ chatApi }));

type StreamHandlers = {
  onStatus: (payload: {
    phase: string;
    process?: ChatResponseProcess;
    replacesSegment?: string | null;
    baseline?: string | null;
  }) => void;
  onToken: (text: string, segmentId?: string) => void;
  onToolCall: (payload: {
    tool: string;
    query: string;
    segmentId?: string;
    process?: ChatResponseProcess;
  }) => void;
  onToolResult: (payload: { hits: number; ok: boolean }) => void;
  onDone: (payload: Record<string, unknown>) => void;
  onError: (payload: { code: string; detail: string }) => void;
};

// 全部流结束路径（done / error / 断开）都要失效提案查询：
// 断线后已落库的提案经查询恢复（工单 02 review 先例）。
const PROPOSALS_KEY = [...libraryKeys.all, "proposals"];

const TURN_ID = "turn-1";

function turnSnapshot(overrides: Partial<ChatTurn> = {}): ChatTurn {
  return {
    id: TURN_ID,
    session_id: "s-1",
    user_message_id: "u-1",
    final_message_id: null,
    status: "RUNNING",
    cancel_requested: false,
    attempt: 1,
    output_revision: 1,
    last_seq: 0,
    error_code: null,
    error_message: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    started_at: null,
    finished_at: null,
    output_text: "",
    process: null,
    ...overrides,
  } as ChatTurn;
}

async function setup(impl: (handlers: StreamHandlers) => Promise<void>) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  chatApi.activeTurn.mockResolvedValue(null);
  chatApi.submitTurn.mockResolvedValue(turnSnapshot());
  // 默认快照在途：断线重连测试按需覆盖为终态。
  chatApi.getTurn.mockResolvedValue(turnSnapshot());
  chatApi.turnEvents.mockImplementation(
    (_turnId: string, _afterSeq: number, handlers: StreamHandlers) =>
      impl(handlers),
  );
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useChatTurns("s-1"), { wrapper });
  await act(async () => {
    await result.current.send("你好", false);
  });
  return { invalidate, result };
}

beforeEach(() => {
  // resetAllMocks 连实现一起清：对账/快照 mock 不跨用例泄漏。
  vi.resetAllMocks();
  useBoundInputStore.setState({ sessions: {}, pending: {} });
});

describe("useChatTurns 订阅与失效", () => {
  it("网络失败后文稿变动，重试只回查原请求", async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    chatApi.activeTurn.mockResolvedValue(null);
    chatApi.submitTurn.mockRejectedValueOnce(new Error("network offline"));
    chatApi.findTurnByRequest.mockResolvedValue(undefined);
    useBoundInputStore.getState().set("s-1", {
      persistent: false,
      input: { document_target: { document_id: "doc-1", revision: 2 } },
    });
    const { result } = renderHook(() => useChatTurns("s-1"), { wrapper });
    await act(async () => {
      expect(await result.current.send("精简", false)).toBe(false);
    });
    const request =
      useBoundInputStore.getState().pending["s-1"]?.body.requestId;
    client.setQueryData([...documentKey("doc-1"), "unsaved"], {
      payload: { title: "人工修改" },
    });
    await act(async () => {
      expect(await result.current.send("精简", false)).toBe(false);
    });
    expect(request).toBeTruthy();
    expect(chatApi.findTurnByRequest).toHaveBeenCalledWith("s-1", request);
    expect(chatApi.submitTurn).toHaveBeenCalledTimes(1);
    expect(useBoundInputStore.getState().pending["s-1"]?.body.requestId).toBe(
      request,
    );
  });

  it("等待快照迟到不能覆盖已接续的轮次", async () => {
    let handlers: StreamHandlers | undefined;
    const { result } = await setup((callbacks) => {
      handlers = callbacks;
      return new Promise(() => {});
    });
    let resolveSnapshot!: (snapshot: ChatTurn) => void;
    chatApi.getTurn.mockReturnValue(
      new Promise<ChatTurn>((resolve) => {
        resolveSnapshot = resolve;
      }),
    );
    act(() => handlers?.onStatus({ phase: "waiting_job" }));
    act(() => handlers?.onStatus({ phase: "generating" }));
    await act(async () => {
      resolveSnapshot(turnSnapshot({ status: "WAITING_JOB" }));
    });
    expect(result.current.turn?.status).toBe("RUNNING");
  });
  it("后台等待从快照恢复，压缩重置替换旧正文，接续后解除等待展示", async () => {
    let handlers: StreamHandlers | undefined;
    const { result } = await setup((callbacks) => {
      handlers = callbacks;
      return new Promise(() => {});
    });
    chatApi.getTurn.mockResolvedValue(
      turnSnapshot({ status: "WAITING_JOB", output_text: "保留正文" }),
    );
    await act(async () => handlers?.onStatus({ phase: "waiting_job" }));
    expect(result.current.turn?.status).toBe("WAITING_JOB");
    act(() => handlers?.onStatus({ phase: "reset", baseline: "权威正文" }));
    expect(result.current.streamedText).toBe("权威正文");
    act(() => handlers?.onStatus({ phase: "generating" }));
    expect(result.current.turn?.status).toBe("RUNNING");
  });
  it("工具调用前的正文段移出正文；断开时工具态转 INTERRUPTED", async () => {
    let handlers: StreamHandlers | undefined;
    let finish: (() => void) | undefined;
    const { result } = await setup((callbacks) => {
      handlers = callbacks;
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    act(() => handlers?.onToken("先核对时间。", "segment-1"));
    expect(result.current.streamedText).toBe("先核对时间。");
    act(() => {
      handlers?.onToolCall({
        tool: "get_current_time",
        query: "",
        segmentId: "segment-1",
        process: {
          id: "p-1",
          session_id: "s-1",
          user_message_id: "u-1",
          assistant_message_id: null,
          status: "RUNNING",
          started_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ended_at: null,
          elapsed_ms: 0,
          history_saved: true,
          entries: [
            {
              kind: "tool",
              id: "call-1",
              tool: "get_current_time",
              query: "",
              status: "RUNNING",
              hits: null,
            },
          ],
        },
      });
      handlers?.onToken("当前时间已经核对。", "segment-2");
    });
    expect(result.current.streamedText).toBe("当前时间已经核对。");
    // 连接断开（未再见终态）：钩子按快照对账；快照返回 INTERRUPTED 时过程收口。
    chatApi.getTurn.mockResolvedValue(
      turnSnapshot({
        status: "INTERRUPTED",
        output_text: "当前时间已经核对。",
        process: {
          id: "p-1",
          session_id: "s-1",
          user_message_id: "u-1",
          assistant_message_id: null,
          status: "INTERRUPTED",
          started_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ended_at: new Date().toISOString(),
          elapsed_ms: 100,
          history_saved: true,
          entries: [
            {
              kind: "tool",
              id: "call-1",
              tool: "get_current_time",
              query: "",
              status: "INTERRUPTED",
              hits: null,
            },
          ],
        },
      }),
    );
    await act(async () => finish?.());
    await waitFor(() => {
      expect(result.current.responseProcess?.entries?.[0]).toMatchObject({
        status: "INTERRUPTED",
      });
    });
  });

  it("done 后失效提案和批量稿查询并清除在途态", async () => {
    const { invalidate, result } = await setup(
      (handlers) =>
        new Promise((resolve) => {
          handlers.onDone({ content: "最终回答", memoryUsed: [] });
          resolve();
        }),
    );
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: PROPOSALS_KEY }),
      );
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: [...libraryKeys.all, "batch-draft"],
      });
      expect(result.current.isStreaming).toBe(false);
    });
  });

  it("error 事件后失效提案查询（提案可能已落库）", async () => {
    const { invalidate } = await setup(
      (handlers) =>
        new Promise((resolve) => {
          handlers.onError({ code: "INTERNAL_ERROR", detail: "出错了" });
          resolve();
        }),
    );
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: PROPOSALS_KEY }),
      );
    });
  });

  it("订阅断开（非用户中止）后快照对账收尾并失效提案查询", async () => {
    const { invalidate } = await setup(() =>
      Promise.reject(
        Object.assign(new Error("aborted"), { name: "AbortError" }),
      ),
    );
    // 快照对账发现终态失败：错误呈现 + 提案查询失效（断线前可能已落库）。
    chatApi.getTurn.mockResolvedValue(
      turnSnapshot({
        status: "FAILED",
        error_message: "回答生成失败，请稍后重试",
      }),
    );
    await waitFor(
      () => {
        expect(invalidate).toHaveBeenCalledWith(
          expect.objectContaining({ queryKey: PROPOSALS_KEY }),
        );
      },
      { timeout: 4000 },
    );
  });
});

describe("useChatTurns 停止与会话恢复", () => {
  it("只提交所选不确定分支，并将选择纳入稳定决定身份", async () => {
    const delegations = ["child-A", "child-B"].map((execution_id) => ({
      execution_id,
      execution_attempt: 1,
      request_ids: [`request-${execution_id}`],
    }));
    chatApi.activeTurn.mockResolvedValue(
      turnSnapshot({
        status: "WAITING_USER",
        waiting_reason: {
          kind: "DELEGATION_UNCERTAIN",
          snapshot_id: "snapshot-1",
          delegations,
        },
      }),
    );
    chatApi.resumeTurn.mockReturnValue(new Promise(() => {}));
    chatApi.turnEvents.mockReturnValue(new Promise(() => {}));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useChatTurns("s-1"), { wrapper });
    await waitFor(() =>
      expect(result.current.turn?.status).toBe("WAITING_USER"),
    );
    act(() => result.current.resume("RETRY_DELEGATIONS", ["child-B"]));
    const first = chatApi.resumeTurn.mock.calls[0][1];
    expect(first.delegations).toEqual([delegations[1]]);
    act(() => result.current.resume("RETRY_DELEGATIONS", ["child-B"]));
    expect(chatApi.resumeTurn.mock.calls[1][1].decision_id).toBe(
      first.decision_id,
    );
    act(() => result.current.resume("RETRY_DELEGATIONS", ["child-A"]));
    expect(chatApi.resumeTurn.mock.calls[2][1].decision_id).not.toBe(
      first.decision_id,
    );
    act(() => result.current.resume("ACCEPT_PARTIAL"));
    expect(chatApi.resumeTurn.mock.calls[3][1].delegations).toEqual(
      delegations,
    );
  });
  it("停止发持久取消指令，不 abort 订阅连接", async () => {
    let finish: (() => void) | undefined;
    const { result } = await setup(
      (handlers) =>
        new Promise((resolve) => {
          finish = () => {
            handlers.onStatus({ phase: "cancelled" });
            resolve();
          };
        }),
    );
    expect(result.current.isStreaming).toBe(true);
    chatApi.cancelTurn.mockResolvedValue({
      turn: turnSnapshot({ cancel_requested: true }),
    });
    act(() => result.current.stop());
    await waitFor(() => {
      expect(chatApi.cancelTurn).toHaveBeenCalledWith(TURN_ID);
      expect(result.current.stopping).toBe(true);
    });
    await act(async () => finish?.());
  });

  it("停止请求失败就地呈现错误，不静默吞错", async () => {
    const { result } = await setup(() => new Promise(() => {}));
    // 网络未送达：可操作文案（非原始异常文本）。
    chatApi.cancelTurn.mockRejectedValue(new TypeError("fetch failed"));
    act(() => result.current.stop());
    await waitFor(() => {
      expect(result.current.streamError).not.toBeNull();
    });
    // 服务端域内裁决沿用 ADR-0017 本地化文案；按钮未进入停止态可重试。
    chatApi.cancelTurn.mockRejectedValue(new ApiError(404, "对话轮次不存在"));
    act(() => result.current.stop());
    await waitFor(() => {
      expect(result.current.streamError).toBe("对话轮次不存在");
    });
  });

  it("受理未确认（网络失败）保留 request_id：重试携带同一身份", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    chatApi.activeTurn.mockResolvedValue(null);
    const submitCalls: string[] = [];
    chatApi.submitTurn.mockImplementation(
      async (_sid: string, body: { requestId: string }) => {
        submitCalls.push(body.requestId);
        if (submitCalls.length === 1) throw new TypeError("fetch failed");
        return turnSnapshot();
      },
    );
    chatApi.turnEvents.mockResolvedValue(undefined);
    chatApi.getTurn.mockResolvedValue(turnSnapshot());
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useChatTurns("s-1"), { wrapper });
    await act(async () => {
      await result.current.send("网络抖动问题", false);
    });
    expect(result.current.streamError).toBe("fetch failed");
    await act(async () => {
      await result.current.send("网络抖动问题", false);
    });
    expect(submitCalls).toHaveLength(2);
    expect(submitCalls[0]).toBe(submitCalls[1]);
  });

  it("断线重连以快照正文为基准重置本地拼接，再从游标续订", async () => {
    let attempt = 0;
    const { result } = await setup(
      () =>
        new Promise<void>((resolve) => {
          attempt += 1;
          if (attempt === 1) {
            // 第一次订阅被网络中断（非用户中止、无终态）。
            throw Object.assign(new Error("network down"), {
              name: "NetworkError",
            });
          }
          resolve();
        }),
    );
    // 快照对账：在途 + 已推进到 5，正文=服务端权威基准。
    chatApi.getTurn.mockResolvedValue(
      turnSnapshot({ last_seq: 5, output_text: "快照基准正文" }),
    );
    await waitFor(
      () => {
        expect(result.current.streamedText).toBe("快照基准正文");
      },
      { timeout: 4000 },
    );
    // 续订从快照 last_seq 开始（缺口不重放，规格 §5）。
    await waitFor(() => {
      expect(chatApi.turnEvents).toHaveBeenLastCalledWith(
        TURN_ID,
        5,
        expect.anything(),
        expect.anything(),
      );
    });
  });

  it("打开会话时恢复在途轮次：快照正文与过程先落地，再从游标续订", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    chatApi.activeTurn.mockResolvedValue(
      turnSnapshot({
        last_seq: 3,
        output_text: "恢复前的部分输出",
      }),
    );
    chatApi.getTurn.mockResolvedValue(
      turnSnapshot({
        last_seq: 3,
        output_text: "恢复前的部分输出",
      }),
    );
    chatApi.turnEvents.mockResolvedValue(undefined);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useChatTurns("s-1"), { wrapper });
    await waitFor(() => {
      expect(result.current.isStreaming).toBe(true);
      expect(result.current.streamedText).toBe("恢复前的部分输出");
    });
    expect(chatApi.turnEvents).toHaveBeenCalledWith(
      TURN_ID,
      3,
      expect.anything(),
      expect.anything(),
    );
  });

  it("恢复快照后继续收 token：正文追加在快照基准之后而非覆盖", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    let handlers: StreamHandlers | undefined;
    chatApi.activeTurn.mockResolvedValue(
      turnSnapshot({ last_seq: 7, output_text: "prefix" }),
    );
    chatApi.getTurn.mockResolvedValue(
      turnSnapshot({ last_seq: 7, output_text: "prefix" }),
    );
    chatApi.turnEvents.mockImplementation(
      (_turnId: string, afterSeq: number, next: StreamHandlers) => {
        // 只接本用例 hook 的订阅（游标 7）：其它用例卸载后可能补一次调用。
        if (afterSeq !== 7) return new Promise<void>(() => {});
        handlers = next;
        return new Promise<void>(() => {});
      },
    );
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useChatTurns("s-1"), { wrapper });
    await waitFor(() => {
      expect(result.current.streamedText).toBe("prefix");
      expect(handlers).toBeDefined();
    });
    // 快照是权威基准（规格 §5）：从 last_seq 续订的 token 只能追加在它之后。
    act(() => handlers?.onToken("suffix", "segment-1"));
    expect(result.current.streamedText).toBe("prefixsuffix");
  });

  it.each(["仅快照", "旧段跨越快照", "本地已有完成段"])(
    "恢复形态收到 revision（%s）：保留完成段并替换旧半段",
    async (shape) => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      let handlers: StreamHandlers | undefined;
      // 返回会话后快照与后续增量可能共享旧段；revision 必须按权威基准完整替换。
      chatApi.activeTurn.mockResolvedValue(
        turnSnapshot({ last_seq: 5, output_text: "已完成段旧半段" }),
      );
      chatApi.getTurn.mockResolvedValue(
        turnSnapshot({ last_seq: 5, output_text: "已完成段旧半段" }),
      );
      chatApi.turnEvents.mockImplementation(
        (_turnId: string, afterSeq: number, next: StreamHandlers) => {
          if (afterSeq !== 5) return new Promise<void>(() => {});
          handlers = next;
          return new Promise<void>(() => {});
        },
      );
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      const { result } = renderHook(() => useChatTurns("s-1"), { wrapper });
      await waitFor(() => {
        expect(result.current.streamedText).toBe("已完成段旧半段");
        expect(handlers).toBeDefined();
      });
      const baseline =
        shape === "本地已有完成段" ? "已完成段新增完成段" : "已完成段";
      const invalidate = vi.spyOn(client, "invalidateQueries");
      act(() => {
        if (shape === "旧段跨越快照") handlers?.onToken("旧段后续", "seg-old");
        if (shape === "本地已有完成段")
          handlers?.onToken("新增完成段", "seg-complete");
        handlers?.onStatus({
          phase: "revising",
          replacesSegment: "seg-old",
          baseline,
        });
        handlers?.onToken("重新生成的正文", "seg-new");
      });
      // 旧半段必须被替换（规格 §10：不得把新半段追加到旧半段之后）。
      expect(result.current.streamedText).toBe(`${baseline}重新生成的正文`);
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: chatKeys.messages("s-1"),
      });
    },
  );

  it("断线重连恢复快照后继续收 token：正文追加在快照基准之后而非覆盖", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    let rejectedOnce = false;
    let handlers: StreamHandlers | undefined;
    chatApi.activeTurn.mockResolvedValue(
      turnSnapshot({ last_seq: 7, output_text: "prefix" }),
    );
    chatApi.getTurn.mockResolvedValue(
      turnSnapshot({ last_seq: 7, output_text: "prefix" }),
    );
    chatApi.turnEvents.mockImplementation(
      (_turnId: string, afterSeq: number, next: StreamHandlers) => {
        // 只接本用例 hook 的订阅（游标 7）：其它用例卸载后可能补一次调用。
        if (afterSeq !== 7) return new Promise<void>(() => {});
        if (!rejectedOnce) {
          // 第一次订阅被网络中断（非用户中止、无终态）→ 走快照对账重连。
          rejectedOnce = true;
          return Promise.reject(
            Object.assign(new Error("network down"), { name: "NetworkError" }),
          );
        }
        handlers = next;
        return new Promise<void>(() => {});
      },
    );
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useChatTurns("s-1"), { wrapper });
    await waitFor(
      () => {
        expect(result.current.streamedText).toBe("prefix");
        expect(handlers).toBeDefined();
      },
      { timeout: 4000 },
    );
    expect(chatApi.turnEvents).toHaveBeenCalledWith(
      TURN_ID,
      7,
      expect.anything(),
      expect.anything(),
    );
    act(() => handlers?.onToken("suffix", "segment-1"));
    expect(result.current.streamedText).toBe("prefixsuffix");
  });
});
