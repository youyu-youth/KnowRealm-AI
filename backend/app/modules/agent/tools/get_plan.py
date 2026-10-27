"""学习计划只读工具（通用 Agent 第三阶段工单 02）。

按 goal_id 区分生效计划与当前会话的待确认编辑稿，复用领域 Service 读取
最新持久修订；查询不构成批准。恒挂载全部会话类型，计入统一每轮预算与字符累计。
"""

import json
from uuid import UUID

from langchain_core.tools import tool
from loguru import logger
from pydantic import ValidationError

from app.modules.agent.bound_input import bind_draft_for_edit
from app.modules.agent.budget.service import budgeted, mark_output
from app.modules.agent.runtime import current_agent_runtime
from app.modules.learning_plan.drafts import PlanDraftService
from app.modules.learning_plan.service import GoalService, PlanService
from app.shared.errors import CodedHTTPException


def _payload(
    plan: dict[str, object] | None,
    *,
    ok: bool = True,
    message: str = "",
    drafts: list[dict[str, object]] | None = None,
    versions: list[dict[str, object]] | None = None,
) -> str:
    body: dict[str, object] = {
        "ok": ok,
        "plan": plan,
        "drafts": drafts or [],
        "versions": versions or [],
    }
    if message:
        body["message"] = message
    return json.dumps(body, ensure_ascii=False, separators=(",", ":"))


def _budget_rejection() -> str:
    return _payload(None, message="本轮查询次数已达上限，请基于已获得的查询结果直接回答。")


@tool
@budgeted(_budget_rejection)
async def get_plan(
    goal_id: str,
    plan_id: str | None = None,
    bind_draft: bool = False,
    draft_id: str | None = None,
    item_ids: list[UUID] | None = None,
) -> str:
    """查询目标的可见版本列表、生效计划和当前会话待确认编辑稿。

    versions 包含当前与历史版本 id、版本号、状态、项数及日期；查询特定历史
    版本详情时同时传 plan_id。删除前从 versions 消歧，不猜测 id。

    用户想了解「我的学习计划是什么 / 接下来学什么」时使用：必须传 goal_id
    （可先用 list_goals 列出目标取得）。用户查询实时状态或说「确认」时也先查真实状态；
    仅解释本轮已绑定草稿或所选任务时，直接依据冻结快照，不用此工具重新猜测追问目标。
    plan 为空不代表没有草稿，须检查 drafts。drafts 是已提交的确认卡，不要再次
    调用 confirm_plan；请引导用户在工作台打开对应提案、核对修订后点确认。
    查询和聊天里的「确认」均不授予执行权。没有计划且 drafts 为空时才建议生成。

    用户明确继续调整已保存稿件时，可用 bind_draft=True 固定本轮目标和实际修订，
    再调用 update_plan_draft/rewrite_plan_draft，无需用户回页面重新绑定。
    目标唯一可省略 draft_id；有多稿须查询候选并向用户消歧，不能按最近一份猜。
    局部调整先查询稳定任务身份，再传 item_ids；整稿范围省略 item_ids。
    返回 bound_input 是实际冻结内容。已有目标不可被查询替换，重放不读取最新稿；
    固定目标只是读取准备，不批准内容修改或正式计划采纳。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return json.dumps(
            {"ok": False, "error": "AGENT_CONTEXT_UNBOUND", "plan": None},
            ensure_ascii=False,
        )
    try:
        if bind_draft:
            snapshot = await bind_draft_for_edit(runtime, goal_id, draft_id, item_ids)
            payload = json.dumps(
                {"ok": True, "bound_input": snapshot.model_dump(mode="json")},
                ensure_ascii=False,
                separators=(",", ":"),
            )
            mark_output(payload)
            return payload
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
            versions = [
                PlanService.version_out(
                    version, course_id=goal.course_id, item_count=count
                ).model_dump(mode="json")
                for version, count in await PlanService.list_versions_for_goal(session, goal.id)
            ]
            if plan_id is not None:
                found = await PlanService.get_with_goal(session, plan_id)
                if found is None or found[1].id != goal.id:
                    payload = _payload(None, ok=False, message="该目标下的计划版本不存在或已删除。")
                    mark_output(payload)
                    return payload
                plan = found[0]
            else:
                plan = await PlanService.get_active_for_goal(session, goal.id)
            if plan is None:
                payload = _payload(
                    None,
                    drafts=drafts,
                    versions=versions,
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
    except CodedHTTPException as exc:
        payload = json.dumps(
            {"ok": False, "error": exc.code, "detail": exc.detail, "params": exc.params},
            ensure_ascii=False,
        )
        mark_output(payload)
        return payload
    except ValidationError:
        payload = json.dumps({"ok": False, "error": "PLAN_DRAFT_INVALID"})
        mark_output(payload)
        return payload
    except Exception:
        logger.warning("get_plan_failed", error_code="PLAN_QUERY_FAILED")
        return _payload(None, ok=False, message="计划查询暂时失败，请稍后重试。")
    payload = _payload(projection.model_dump(mode="json"), drafts=drafts, versions=versions)
    mark_output(payload)
    return payload
