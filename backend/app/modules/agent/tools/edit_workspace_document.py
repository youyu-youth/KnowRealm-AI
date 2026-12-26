"""只允许模型提出冻结范围内的纯文字替换。"""

import json
from uuid import UUID

from langchain_core.tools import tool

from app.modules.agent.bound_input import snapshot_for
from app.modules.agent.budget.service import budgeted, mark_output
from app.modules.agent.operations.content_changes import submit_content_change
from app.modules.agent.operations.document_changes import (
    EDIT_DOCUMENT_ACTION,
    REWRITE_DOCUMENT_ACTION,
)
from app.modules.agent.runtime import current_agent_runtime
from app.modules.agent.schemas import AgentId
from app.modules.agent.turns.models import ChatTurn
from app.modules.workspace_document.changes import invalid_selection, preview_document_changes
from app.modules.workspace_document.schemas import DocumentChangePayload, DocumentTextChange
from app.shared.errors import CodedHTTPException


@tool
@budgeted(lambda: json.dumps({"ok": False, "error": "TOOL_CALL_LIMIT"}))
async def edit_workspace_document(changes: list[DocumentTextChange]) -> str:
    """用户明确要求改写、精简、补充或整理本轮绑定的文稿时使用。

    依据 document_target.fragments 提供的 node_id、child_index 替换其中的 text。
    保留未选择的文字、格式、来源及引用节点。禁止使用 Markdown 全文、业务属性或数组路径。
    只解释或回答问题时不用此工具。没有绑定目标时请用户从工作台选择文稿。
    待审批、已应用或冲突以工具回执为准，冲突时不要重新生成。
    """
    runtime = current_agent_runtime()
    if (
        runtime is None
        or runtime.turn_id is None
        or runtime.execution_id is not None
        or runtime.agent_id != AgentId.GENERAL
    ):
        return json.dumps({"ok": False, "error": "AGENT_CONTEXT_UNBOUND"})
    try:
        async with runtime.session_factory() as session:
            turn = await session.get(ChatTurn, runtime.turn_id)
            snapshot = snapshot_for(turn) if turn else None
        target = snapshot.document_target if snapshot else None
        if target is None:
            raise invalid_selection("请先选择要修改的文稿和范围")
        result = await submit_content_change(
            runtime,
            EDIT_DOCUMENT_ACTION if target.ranges else REWRITE_DOCUMENT_ACTION,
            DocumentChangePayload(
                turn_id=UUID(runtime.turn_id),
                document_id=target.document_id,
                base_revision=target.revision,
                title=target.title,
                changes=preview_document_changes(target, changes),
            ),
        )
        for entry in [*result.get("proposals", []), result.get("executed", {})]:
            if "payload" in entry:
                entry["payload"] = {
                    "document_id": str(target.document_id),
                    "base_revision": target.revision,
                }
    except CodedHTTPException as exc:
        result = {"ok": False, "error": exc.code, "detail": exc.detail}
    output = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
    mark_output(output)
    return output
