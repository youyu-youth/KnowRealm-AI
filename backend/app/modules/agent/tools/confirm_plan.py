"""计划确认工具（通用 Agent 第三阶段工单 02）：confirm_plan 动作的工具壳。

工具语义恒为「把草案提交给用户确认」（L2 批量创建）：默认档落 OP_PLAN_CONFIRM
提案＝草案确认卡（只读预览），AUTO_APPROVE 档仍落确认卡（草案卡即确认闸门）、
FULL_ACCESS 直执行；参数 schema 由注册项 payload schema 经
registry.lenient_tool_args_schema 派生，字段级与条件校验在提交时执法。
"""

import json
from typing import Any

from langchain_core.tools import tool
from pydantic import ValidationError
from sqlalchemy import select

from app.modules.agent.operations.plan_confirm import CONFIRM_PLAN_ACTION
from app.modules.agent.operations.registry import (
    lenient_tool_args_schema,
    submit_operation,
)
from app.modules.agent.runtime import current_agent_runtime
from app.modules.agent.schemas import PlanConfirmPayload
from app.modules.agent.turns.models import ChatTurnToolEffect
from app.modules.library.models import AgentProposal

CONFIRM_PLAN_TOOL_NAME = "confirm_plan"


@tool(args_schema=lenient_tool_args_schema(PlanConfirmPayload))
async def confirm_plan(**kwargs: Any) -> str:
    """把尚无确认入口的学习计划草案提交用户确认。

    generate_learning_plan 已返回 proposal_id 时直接打开该稿，不重复提交。
    兼容尚未保存的草案参数：goal_id 与 phases
    （每项含 action_type / content / estimated_minutes / reason / record_id /
    scheduled_date）。必须逐字段照抄草案、不加改动不删项——确认卡展示的与
    落库写入的是同一份载荷，改动会破坏一致性。草案 JSON 只通过本工具的参数
    传递，不要在回复正文输出 JSON 或代码块。用户在确认卡确认后计划才生效；
    排期与目标不符时工具会返回期望日期，按其修正后重交。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return json.dumps(
            {"ok": False, "error": "AGENT_CONTEXT_UNBOUND", "proposals": []},
            ensure_ascii=False,
        )
    if runtime.turn_id is not None:
        try:
            requested = PlanConfirmPayload.model_validate(kwargs)
        except ValidationError:
            requested = None
        async with runtime.session_factory() as session:
            results = await session.scalars(
                select(ChatTurnToolEffect.result_json).where(
                    ChatTurnToolEffect.turn_id == runtime.turn_id,
                    ChatTurnToolEffect.tool_name == "generate_learning_plan",
                    ChatTurnToolEffect.status == "SUCCEEDED",
                )
            )
            has_generated_draft = False
            for raw in results:
                generated = json.loads(raw or "{}")
                plan: dict[str, Any] | None = generated.get("plan")
                if (
                    not generated.get("proposal_id")
                    or not isinstance(plan, dict)
                    or plan.get("goal_id") != kwargs.get("goal_id")
                ):
                    continue
                has_generated_draft = True
                if requested is None:
                    continue
                payload = requested.model_dump(mode="json")
                # 工具参数归一化会将省略的上限补为 None；兼容调用只允许沿用原约束。
                if requested.daily_limit_minutes is None:
                    payload["daily_limit_minutes"] = plan.get("daily_limit_minutes")
                if plan != payload:
                    continue
                proposal = await session.get(AgentProposal, generated["proposal_id"])
                assert proposal is not None
                return json.dumps(
                    {
                        "ok": True,
                        "proposals": [
                            {
                                "proposal_id": proposal.id,
                                "action": CONFIRM_PLAN_ACTION,
                                "status": proposal.status,
                            }
                        ],
                    },
                    ensure_ascii=False,
                )
            if has_generated_draft:
                return json.dumps(
                    {"ok": False, "error": "PLAN_DRAFT_REVISION_CONFLICT", "proposals": []},
                    ensure_ascii=False,
                )
    payload = await submit_operation(
        runtime,
        CONFIRM_PLAN_ACTION,
        {key: value for key, value in kwargs.items() if value is not None},
    )
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
