// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { server } from "@/mocks/server";
import { renderWithQuery } from "@/test/test-utils";
import { DurableBatchDraft } from "@/features/workbench/DurableBatchDraft";
import type { BatchDraft } from "@/features/workbench/batchDraftApi";

vi.mock("@/services/tauri/sidecar", () => ({
  getSidecarConfig: vi.fn().mockResolvedValue({
    baseUrl: "http://127.0.0.1:43127",
    token: "test-launch-token",
  }),
}));

it("保存编辑后按实际修订批准，保存失败保留输入并禁止批准", async () => {
  let draft: BatchDraft = {
    id: "draft-1",
    proposal_id: "proposal-1",
    revision: 1,
    approved_revision: null,
    proposal_status: "PENDING",
    error_code: null,
    saved_at: "2026-10-27T08:00:00Z",
    payload: {
      auth_mode: "REQUEST_APPROVAL",
      plan_version: 1,
      intent: "NEW",
      items: [
        {
          action: "create_course",
          name: "Redis",
          learning_context: "INTEREST",
          depth: "BEGINNER",
        },
      ],
    },
    snapshot: {
      plan_version: 1,
      items: [{ action: "create_course", state: {} }],
    },
  };
  let fail = false;
  server.use(
    http.get("*/api/proposals/proposal-1/batch-draft", () =>
      HttpResponse.json(draft),
    ),
    http.put("*/api/proposals/proposal-1/batch-draft", async ({ request }) => {
      if (fail)
        return HttpResponse.json(
          { code: "BATCH_DRAFT_REVISION_CONFLICT", detail: "保存冲突" },
          { status: 409 },
        );
      const body = (await request.json()) as {
        items: BatchDraft["payload"]["items"];
      };
      draft = {
        ...draft,
        revision: draft.revision + 1,
        payload: { ...draft.payload, items: body.items },
      };
      return HttpResponse.json(draft);
    }),
  );
  const approve = vi.fn();
  renderWithQuery(
    <>
      {["chat", "workbench"].map((view) => (
        <div key={view} data-testid={view}>
          <DurableBatchDraft
            proposalId="proposal-1"
            busy={false}
            onConfirm={approve}
            onReject={vi.fn()}
          />
        </div>
      ))}
    </>,
  );
  const chat = within(screen.getByTestId("chat"));
  const workbench = within(screen.getByTestId("workbench"));
  const name = await chat.findByRole("textbox", { name: "名称" });
  fireEvent.change(name, { target: { value: "Redis 实践" } });
  const accept = chat.getByRole("button", { name: "确认执行本计划" });
  await waitFor(() => expect(accept).toBeEnabled());
  fireEvent.click(accept);
  expect(approve).toHaveBeenCalledWith({
    draft_id: "draft-1",
    draft_revision: 2,
  });
  fail = true;
  fireEvent.change(name, { target: { value: "保留未保存输入" } });
  await chat.findByRole("alert");
  expect(name).toHaveValue("保留未保存输入");
  expect(accept).toBeDisabled();
  fail = false;
  fireEvent.change(workbench.getByRole("textbox", { name: "名称" }), {
    target: { value: "工作台修正稿" },
  });
  expect(workbench.getByRole("alert")).toBeVisible();
  expect(accept).toBeDisabled();
  fireEvent.click(workbench.getByRole("button", { name: "重试保存" }));
  await waitFor(() => expect(accept).toBeEnabled());
  expect(name).toHaveValue("工作台修正稿");
  fireEvent.click(accept);
  expect(approve).toHaveBeenLastCalledWith({
    draft_id: "draft-1",
    draft_revision: 3,
  });
});
