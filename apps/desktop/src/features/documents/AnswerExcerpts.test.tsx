// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { ChatMessageList } from "@/features/chat/ChatMessageList";
import { DocumentEditor } from "@/features/documents/DocumentEditor";
import { WorkbenchContext } from "@/features/workbench/WorkbenchContext";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { renderWithQuery } from "@/test/test-utils";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

it.each(["menu", "drag"])(
  "%s 加入明确工作稿，可取消、删除、撤销并保存来源",
  async (mode) => {
    const message = {
      id: "message-1",
      session_id: "chat-1",
      role: "ASSISTANT" as const,
      content: "第一条回答 [1]",
      citations: [],
      created_at: "2026-11-05T00:00:00Z",
    };
    const excerpt = {
      id: "excerpt-1",
      session_id: "chat-1",
      message_id: message.id,
      turn_id: null,
      content_version: "version-1",
      content: message.content,
      is_selection: false,
      citations: [],
      source_ids: ["message:message-1"],
    };
    const doc = {
      id: "doc-1",
      title: "已有工作稿",
      body: [{ id: "p-1", type: "p", children: [{ text: "原有正文" }] }],
      format_version: 1,
      revision: 1,
      course_id: null,
      session_id: "chat-1",
      created_at: message.created_at,
      updated_at: message.created_at,
    };
    let saved: unknown;
    let requests = 0;
    server.use(
      http.get(`${TEST_SIDECAR_URL}/api/workspace-documents/doc-1`, () =>
        HttpResponse.json(doc),
      ),
      http.get(`${TEST_SIDECAR_URL}/api/workspace-documents`, () =>
        HttpResponse.json({ items: [doc], total: 1 }),
      ),
      http.post(
        `${TEST_SIDECAR_URL}/api/workspace-documents/answer-excerpts`,
        () => {
          requests += 1;
          return HttpResponse.json(excerpt, { status: 201 });
        },
      ),
      http.put(
        `${TEST_SIDECAR_URL}/api/workspace-documents/doc-1`,
        async ({ request }) => {
          saved = await request.json();
          return HttpResponse.json({
            ...doc,
            ...(saved as object),
            revision: 2,
          });
        },
      ),
    );
    const router = createRouter({
      routeTree: createRootRoute(),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    renderWithQuery(
      <RouterContextProvider router={router}>
        <WorkbenchContext.Provider
          value={{
            sessionId: "chat-1",
            items: [
              {
                kind: "document",
                id: doc.id,
                title: doc.title,
                status: "DRAFT",
                draft_revision: 1,
              },
            ],
            openItem: vi.fn(),
            sendMessage: vi.fn(),
            canSend: false,
            registerSend: () => () => {},
          }}
        >
          <ChatMessageList
            messages={[message]}
            streamingText={null}
            isStreaming={false}
            streamError={null}
            onRetry={vi.fn()}
            sessionId="chat-1"
            defaultRecordId={null}
          />
          <DocumentEditor documentId={doc.id} />
        </WorkbenchContext.Provider>
      </RouterContextProvider>,
    );
    await screen.findByRole("textbox", { name: "文稿正文" });
    if (mode === "drag") {
      const source = screen.getByText(message.content).firstChild;
      if (!(source instanceof Text)) throw new Error("缺少实际回答文字");
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(source);
      selection?.removeAllRanges();
      selection?.addRange(range);
      const dataTransfer = {
        types: ["text/plain"],
        getData: () => message.content,
        setData: () => {},
        setDragImage: () => {},
        dropEffect: "copy",
        effectAllowed: "copy",
      };
      const drag = (target: Node, type: string) => {
        const event = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: 0,
          clientY: 0,
        });
        Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
        fireEvent(target, event);
      };
      const body = screen.getByRole("textbox", { name: "文稿正文" });
      drag(source, "dragstart");
      await act(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          ),
      );
      drag(body, "dragover");
      fireEvent.keyDown(window, { key: "Escape" });
      drag(body, "drop");
      expect(requests).toBe(0);
      expect(
        screen.queryByRole("group", { name: "回答摘录" }),
      ).not.toBeInTheDocument();
      drag(source, "dragstart");
      await act(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          ),
      );
      drag(body, "dragover");
      drag(body, "drop");
    } else {
      fireEvent.click(screen.getByRole("button", { name: "加入工作稿" }));
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(
        await within(dialog).findByRole("button", { name: "已有工作稿" }),
      );
      fireEvent.click(within(dialog).getByRole("button", { name: "添加摘录" }));
    }
    const reference = await screen.findByRole("group", { name: "回答摘录" });
    expect(requests).toBe(1);
    expect(reference).toHaveTextContent(message.content);
    expect(screen.getByText("未保存")).toBeVisible();
    fireEvent.click(
      within(reference).getByRole("button", { name: "删除摘录" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("group", { name: "回答摘录" }),
      ).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    expect(
      await screen.findByRole("group", { name: "回答摘录" }),
    ).toHaveTextContent(message.content);
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await screen.findByText("已保存 r2");
    expect(saved).toMatchObject({
      base_revision: 1,
      body: expect.arrayContaining([
        expect.objectContaining({ type: "answer_reference", excerpt }),
      ]),
    });
    expect((saved as { body: unknown[] }).body).toHaveLength(2);
  },
);
