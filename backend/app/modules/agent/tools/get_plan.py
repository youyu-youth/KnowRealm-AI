"""学习计划只读工具（通用 Agent 第三阶段工单 02）。

按 goal_id 区分生效计划与当前会话的待确认编辑稿，复用领域 Service 读取
最新持久修订；查询不构成批准。恒挂载全部会话类型，计入统一每轮预算与字符累计。
"""

import json

from langchain_core.tools import tool
from loguru import logger

from app.modules.agent.budget.service import budgeted, mark_output
from app.modules.agent.runtime import current_agent_runtime
from app.modules.learning_plan.drafts import PlanDraftService
from app.modules.learning_plan.service import GoalService, PlanService


def _payload(
    plan: dict[str, object] | None,
    *,
    ok: bool = True,
    message: str = "",
    drafts: list[dict[str, object]] | None = None,
) -> str:
    body: dict[str, object] = {"ok": ok, "plan": plan, "drafts": drafts or []}
    if message:
        body["message"] = message
    return json.dumps(body, ensure_ascii=False, separators=(",", ":"))


def _budget_rejection() -> str:
    return _payload(None, message="本轮查询次数已达上限，请基于已获得的查询结果直接回答。")


@tool
@budgeted(_budget_rejection)
async def get_plan(goal_id: str) -> str:
    """按目标 id 查询生效计划，以及当前会话待确认编辑稿的最新已保存修订与内容。

    用户想了解「我的学习计划是什么 / 接下来学什么」时使用：必须传 goal_id
    （可先用 list_goals 列出目标取得）。用户追问或说「确认」时也先查真实状态。
    plan 为空不代表没有草稿，须检查 drafts。drafts 是已提交的确认卡，不要再次
    调用 confirm_plan；请引导用户在工作台打开对应提案、核对修订后点确认。
    查询和聊天里的「确认」均不授予执行权。没有计划且 drafts 为空时才建议生成。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return json.dumps(
            {"ok": False, "error": "AGENT_CONTEXT_UNBOUND", "plan": None},
            ensure_ascii=False,
        )
    try:
        async with runtime.session_factory() as session:
            goal = await GoalService.get(session, goal_id)
            if goal is None:
                payload = _payload(
                    None,
                    ok=False,
                    message="目标不存在或所属课程已删除；请先用 list_goals 确认目标 id，不要猜测。",
                )
                mark_output(payload)
                return payload
            drafts = await PlanDraftService.pending_for_goal(session, goal.id, runtime.session_id)
            plan = await PlanService.get_active_for_goal(session, goal.id)
            if plan is None:
                payload = _payload(
                    None,
                    drafts=drafts,
                    message=(
                        "该目标还没有生效计划，但当前会话有待确认编辑稿；drafts 为最新已保存内容。"
                        "请在工作台打开对应提案核对修订后确认，不要重新提交确认卡。"
                        if drafts
                        else "该目标还没有生效的学习计划；可用 generate_learning_plan 生成草案。"
                    ),
                )
                mark_output(payload)
                return payload
            items = await PlanService.list_items(session, plan.id)
            projection = PlanService.plan_out(plan, items, course_id=goal.course_id)
    except Exception:
        logger.warning("get_plan_failed", error_code="PLAN_QUERY_FAILED")
        return _payload(None, ok=False, message="计划查询暂时失败，请稍后重试。")
    payload = _payload(projection.model_dump(mode="json"), drafts=drafts)
    mark_output(payload)
    return payload
