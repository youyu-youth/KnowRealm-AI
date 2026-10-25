"""删除指定学习计划版本的受控工具。"""

import json
from typing import Any

from langchain_core.tools import tool

from app.modules.agent.operations.plan_delete import DELETE_PLAN_ACTION
from app.modules.agent.operations.registry import lenient_tool_args_schema, submit_operation
from app.modules.agent.runtime import current_agent_runtime
from app.modules.agent.schemas import PlanDeletePayload

DELETE_PLAN_TOOL_NAME = "delete_plan"


@tool(args_schema=lenient_tool_args_schema(PlanDeletePayload))
async def delete_plan(**kwargs: Any) -> str:
    """删除一个已生成的学习计划版本，支持当前版本和历史版本。

    必须先用 list_goals/get_plan 查询真实目标和版本 id，不能猜测 plan_id。
    用户未指明版本且有多个候选时先询问。一次只删除一个明确版本。
    保留学习目标、课程资料、已产生的学习成果；当前版删除后旧版不会自动启用。
    这是 L3 删除操作，遵循当前授权档位；返回待确认提案不代表已经删除。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return json.dumps({"ok": False, "error": "AGENT_CONTEXT_UNBOUND", "proposals": []})
    result = await submit_operation(
        runtime,
        DELETE_PLAN_ACTION,
        {key: value for key, value in kwargs.items() if value is not None},
    )
    return json.dumps(result, ensure_ascii=False, separators=(",", ":"))
