// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, within, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQuery } from "@/test/test-utils";
import { server } from "@/mocks/server";
import { TEST_SIDECAR_URL } from "@/mocks/handlers";
import { ChatWorkbench } from "@/features/chat/workbench/ChatWorkbench";
import { useWorkbenchStore } from "@/features/chat/workbench/workbenchStore";
import type { WorkbenchItem } from "@/features/chat/workbench/api";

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
  fireEvent.keyDown(screen.getByRole("region", { name: "计划工作台" }), {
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
