"""基于本轮冻结人工稿产生结构化建议，不另调模型或创建 Agent loop。"""

import json
from uuid import UUID

from langchain_core.tools import tool
from pydantic import ValidationError

from app.modules.agent.bound_input import snapshot_for
from app.modules.agent.budget.service import budgeted, mark_output
from app.modules.agent.operations.content_changes import submit_content_change
from app.modules.agent.operations.plan_draft_changes import (
    invalid_change,
)
from app.modules.agent.runtime import current_agent_runtime
from app.modules.agent.schemas import AgentId
from app.modules.agent.turns.models import ChatTurn
from app.modules.learning_plan.draft_models import LearningPlanDraft
from app.modules.learning_plan.draft_schemas import (
    PlanDraftChangePayload,
    PlanDraftContent,
    PlanDraftEditItem,
    PlanDraftItemChange,
)
from app.modules.learning_plan.drafts import PlanDraftService
from app.shared.errors import CodedHTTPException


async def submit_changes(
    changes: list[PlanDraftItemChange] | None = None, replacement: PlanDraftContent | None = None
) -> str:
    runtime = current_agent_runtime()
    if runtime is None or runtime.turn_id is None or runtime.agent_id != AgentId.GENERAL:
        return json.dumps({"ok": False, "error": "AGENT_CONTEXT_UNBOUND"})
    try:
        async with runtime.session_factory() as session:
            turn = await session.get(ChatTurn, runtime.turn_id)
            snapshot = snapshot_for(turn) if turn else None
            target = snapshot.target if snapshot else None
            if target is None:
                raise invalid_change(
                    "请先用 get_plan(bind_draft=True) 读取并固定明确的草稿及任务范围"
                )
            draft = await session.get(LearningPlanDraft, str(target.object_id))
            if draft is None:
                raise invalid_change("目标稿件已不可用")
            content = PlanDraftContent.model_validate_json(
                (await PlanDraftService.content(session, draft, target.revision)).payload_json
            )
        if replacement is not None:
            if target.item_ids:
                raise invalid_change("整稿重写需要绑定整份草稿，不能扩大所选任务范围")
            content = replacement
        else:
            if not changes or len({c.draft_item_id for c in changes}) != len(changes):
                raise invalid_change("修改任务不能为空或重复")
            available = {i.draft_item_id for p in content.phases for i in p.items}
            allowed = set(target.item_ids) if target.item_ids else available
            if any(c.draft_item_id not in allowed for c in changes):
                raise invalid_change("任务不属于本轮选定范围")
            by_id = {c.draft_item_id: c for c in changes}
            for phase in content.phases:
                for index, item in enumerate(phase.items):
                    change = by_id.get(item.draft_item_id) if item.draft_item_id else None
                    if change is None:
                        continue
                    fields = change.model_dump(exclude_none=True, exclude={"draft_item_id"})
                    if not fields:
                        raise invalid_change("至少提供一个实际修改字段")
                    phase.items[index] = PlanDraftEditItem.model_validate(
                        {**item.model_dump(), **fields}
                    )
        # 局部性来自服务器冻结的选区；模型不能自行声明低风险。
        action = "update_plan_draft" if target.item_ids else "rewrite_plan_draft"
        result = await submit_content_change(
            runtime,
            action,
            PlanDraftChangePayload(
                turn_id=UUID(runtime.turn_id),
                draft_id=target.object_id,
                base_revision=target.revision,
                item_ids=target.item_ids,
                payload=content,
            ),
        )
        # 模型只收到回执摘要；未选中的正文不会经工具结果再次外发。
        for entry in result.get("proposals", []):
            entry["payload"] = {"draft_id": str(target.object_id), "base_revision": target.revision}
        if "executed" in result:
            result["executed"]["payload"] = {
                "draft_id": str(target.object_id),
                "base_revision": target.revision,
            }
        return json.dumps(result, ensure_ascii=False, separators=(",", ":"))
    except CodedHTTPException as exc:
        return json.dumps(
            {"ok": False, "error": exc.code, "detail": exc.detail}, ensure_ascii=False
        )
    except ValidationError:
        return json.dumps({"ok": False, "error": "PLAN_DRAFT_INVALID"})


def budget_rejection() -> str:
    return json.dumps({"ok": False, "error": "TOOL_CALL_LIMIT"})


@tool
@budgeted(budget_rejection)
async def update_plan_draft(changes: list[PlanDraftItemChange]) -> str:
    """用户明确要求调整本轮绑定的学习稿任务时使用，不用于解释或追问。

    依据 target_content 中的实际人工稿和稳定 draft_item_id，只传要求修改的字段。
    不能通过数组位置定位，不能改动保留项。明确选择的任务范围按三档授权审阅或应用；
    未选择任务的整稿调整在帮我批准模式仍须审阅。修订冲突保留建议，禁止自动重试或重新生成。
    只修改编辑稿，不能采纳正式学习计划；用户明确要另一份方案时沿用原生成工具另建草稿。
    本轮尚未固定目标时，先用 get_plan 查询并以 bind_draft=True 固定明确目标，不要求手动绑定。
    """
    result = await submit_changes(changes=changes)
    mark_output(result)
    return result


@tool
@budgeted(budget_rejection)
async def rewrite_plan_draft(payload: PlanDraftContent) -> str:
    """仅当用户明确要求重写本轮绑定的整份学习计划编辑稿时使用。

    payload 基于 target_content 的基础修订；已有条目保留稳定 draft_item_id，新增条目不填身份。
    保留项原样保留，目标与每日硬上限不能被静默更换。请求批准/帮我批准均先审阅；
    完全访问校验后应用。不能替代正式计划采纳，也不用于另建独立方案。
    本轮尚未固定目标时，先用 get_plan(bind_draft=True) 读取并固定用户明确要求重写的整稿。
    """
    result = await submit_changes(replacement=payload)
    mark_output(result)
    return result
