"""读取当前会话的批量任务，复用历史详情服务与统一工具预算。"""

import json

from langchain_core.tools import tool

from app.modules.agent.budget.service import budgeted, mark_output
from app.modules.agent.runs.models import AgentRun
from app.modules.agent.runs.schemas import BatchPlanItemPayload
from app.modules.agent.runs.service import RunHistoryService
from app.modules.agent.runtime import current_agent_runtime


@tool
@budgeted(lambda: json.dumps({"ok": False, "run": None}))
async def get_run(run_id: str) -> str:
    """查询当前会话的批量任务版本、状态、原步骤编号与完整参数，只读且不授权执行。

    run_id 从当前任务摘要取得；多个任务时先向用户消歧，不猜测编号。
    修改尚未执行的步骤前先查本工具，operations 中 id 为原 operation_id，payload
    为可提交的原参数，status=PLANNED 才能改参。plan 提供原顺序、依赖与输出引用。
    修订时保留原参数，只改用户要求的字段，向 plan_batch_operations 传
    intent=EXTEND、run_id、plan_version 作为 base_plan_version，以及原 operation_id。
    创建类步骤也必须带原编号，省略编号会变成追加；不按名称推断身份。
    已执行或终态任务不可原位修订；查询不等于批准，改参仍需新提案重新批准。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return json.dumps({"ok": False, "error": "AGENT_CONTEXT_UNBOUND", "run": None})
    async with runtime.session_factory() as session:
        run = await session.get(AgentRun, run_id)
        if run is None or run.session_id != runtime.session_id:
            body: dict[str, object] = {"ok": False, "error": "AGENT_RUN_NOT_FOUND", "run": None}
        else:
            detail = await RunHistoryService.get_run_detail(session, run_id)
            body = {
                "ok": True,
                "run": {
                    **{
                        key: detail[key]
                        for key in ("id", "plan_version", "status", "cancel_requested", "plan")
                    },
                    # 执行载荷含领域默认字段，修订参数只投影计划工具接受的字段。
                    "operations": [
                        {
                            **{key: op[key] for key in ("id", "action", "status")},
                            "payload": {
                                key: value
                                for key, value in op["payload"].items()
                                if key in BatchPlanItemPayload.model_fields and value is not None
                            },
                        }
                        for op in detail["operations"]
                    ],
                },
            }
    payload = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
    mark_output(payload)
    return payload
