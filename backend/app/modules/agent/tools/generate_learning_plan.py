"""学习计划草案生成工具：生成结果按轮次效果身份保存，不采纳正式计划。

「基于这门课的资料生成四周学习计划」→ 本工具聚合课程资料（标题 + 已确认
总结 + 复用既有检索的逐字引文）交给 LLM 产出结构化草案，再由确定性排期器
铺排日期（不超期限、每日总量与每日投入相容——脚本优先、LLM 次之）。返回
的草案保存为可编辑候选稿，用户在工作台确认后计划才生效。纯目标起点（课程无
资料）返回建议学习内容与资料缺口清单，引导补充资料（用户故事 8）。
"""

import json
from datetime import date
from typing import Annotated, Any, cast

from langchain_core.tools import tool
from loguru import logger
from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.budget.service import budgeted, mark_output
from app.modules.agent.operations.plan_draft import save_generated_draft
from app.modules.agent.runtime import current_agent_runtime
from app.modules.agent.schemas import PlanConfirmPayload
from app.modules.agent.turns.effects import (
    EffectExecutionError,
    complete_effect,
    current_tool_call_identity,
    prepare_effect,
)
from app.modules.agent.turns.models import ChatTurn, ChatTurnToolEffect
from app.modules.learning_plan.generation import (
    PlanGenerationService,
    draft_summary,
)
from app.modules.learning_plan.scheduling import ScheduleInfeasible, local_today
from app.modules.learning_plan.service import GoalService, PlanService
from app.modules.llm.service import StructuredGenerationCheckpoint, StructuredGenerationError
from app.shared.errors import CodedHTTPException

GENERATE_PLAN_TOOL_NAME = "generate_learning_plan"


def _budget_rejection() -> str:
    return json.dumps(
        {
            "ok": False,
            "error": "TOOL_CALL_LIMIT",
            "message": "本轮工具调用已达上限，请基于已获得的结果回答。",
        },
        ensure_ascii=False,
    )


@tool
@budgeted(_budget_rejection)
async def generate_learning_plan(
    goal_id: str | None = None,
    daily_limit_minutes: Annotated[int | None, Field(ge=1, le=1440)] = None,
    retry_generation_id: str | None = None,
) -> str:
    """为目标生成学习计划草案（尚未采纳）：用户说「帮我生成学习计划 / 制定四周计划」时使用。

    必须传 goal_id（先用 list_goals 确认，目标要先存在）。基于课程已有资料
    生成阶段划分、逐项内容、时长与理由，日期由系统按顺序与每日预算铺排；
    课程还没有资料时返回建议学习内容与资料缺口清单。生成成功自动保存独立编辑稿，
    返回 proposal_id / draft_id / draft_revision；只摘要阶段、项数和日期范围，
    请用户在工作台编辑及确认，不再调用 confirm_plan 重建同一草案。
    严禁把 JSON 或代码块原文输出到回复正文；用户想
    调整已保存编辑稿时改用 update_plan_draft / rewrite_plan_draft；明确另做一份方案才重新生成。

    用户明确说“每天最多/不得超过”时传 daily_limit_minutes；它仅约束本计划，
    不代表所有计划的总上限。普通每日投入仍是建议预算。
    重试已有失败请求时传 retry_generation_id（工作台提供的原生成身份），
    系统恢复原目标和每日上限，省略其他参数；不得从历史自行猜测或放宽约束。
    """
    runtime = current_agent_runtime()
    identity = current_tool_call_identity()
    retry_request: dict[str, Any] | None = None
    if retry_generation_id is not None:
        if runtime is None:
            return json.dumps({"ok": False, "error": "AGENT_CONTEXT_UNBOUND"})
        async with runtime.session_factory() as session:
            source = await session.scalar(
                select(ChatTurnToolEffect)
                .join(ChatTurn, ChatTurn.id == ChatTurnToolEffect.turn_id)
                .where(
                    ChatTurnToolEffect.id == retry_generation_id,
                    ChatTurnToolEffect.tool_name == GENERATE_PLAN_TOOL_NAME,
                    ChatTurn.session_id == runtime.session_id,
                )
            )
            previous: dict[str, Any] = (
                json.loads(source.result_json or "{}") if source is not None else {}
            )
            source_request = previous.get("request")
            if isinstance(source_request, dict):
                retry_generation_id = cast(dict[str, Any], source_request).get(
                    "retry_generation_id", retry_generation_id
                )
            recovered = await session.scalar(
                select(ChatTurnToolEffect.result_json)
                .join(ChatTurn, ChatTurn.id == ChatTurnToolEffect.turn_id)
                .where(
                    ChatTurn.session_id == runtime.session_id,
                    ChatTurnToolEffect.tool_name == GENERATE_PLAN_TOOL_NAME,
                    ChatTurnToolEffect.status == "SUCCEEDED",
                    func.json_extract(
                        ChatTurnToolEffect.result_json, "$.request.retry_generation_id"
                    )
                    == retry_generation_id,
                    func.json_extract(ChatTurnToolEffect.result_json, "$.ok") == 1,
                )
                .order_by(ChatTurnToolEffect.created_at)
                .limit(1)
            )
            if recovered is not None:
                previous = json.loads(recovered)
        original = previous.get("request")
        if not isinstance(original, dict):
            return json.dumps({"ok": False, "error": "PLAN_GENERATION_FAILED"})
        original = cast(dict[str, Any], original)
        if not isinstance(original.get("goal_id"), str):
            return json.dumps({"ok": False, "error": "PLAN_GENERATION_FAILED"})
        if (goal_id is not None and goal_id != original["goal_id"]) or (
            daily_limit_minutes is not None
            and daily_limit_minutes != original.get("daily_limit_minutes")
        ):
            return json.dumps({"ok": False, "error": "EFFECT_FINGERPRINT_CONFLICT"})
        if previous.get("ok") is True:
            payload = json.dumps(previous, ensure_ascii=False)
            mark_output(payload)
            return payload
        if not isinstance(original.get("goal_updated_at"), str) or not isinstance(
            original.get("start_date"), str
        ):
            return json.dumps(
                {
                    "ok": False,
                    "error": "OPERATION_SNAPSHOT_STALE",
                    "message": "原生成请求缺少目标状态或起始日期，请明确发起新请求。",
                },
                ensure_ascii=False,
            )
        retry_request = original
        goal_id = original["goal_id"]
        daily_limit_minutes = original.get("daily_limit_minutes")
    if goal_id is None:
        return _not_found()
    if runtime is None or runtime.turn_id is None or identity is None:
        return await _generate_learning_plan(
            goal_id,
            daily_limit_minutes,
            retry_request["goal_updated_at"] if retry_request else None,
            date.fromisoformat(retry_request["start_date"]) if retry_request else None,
        )
    args: dict[str, object] = {"goal_id": goal_id}
    if retry_generation_id is not None:
        args["retry_generation_id"] = retry_generation_id
    if daily_limit_minutes is not None:
        args["daily_limit_minutes"] = daily_limit_minutes
    try:
        prepared = await prepare_effect(runtime, GENERATE_PLAN_TOOL_NAME, args)
        if prepared is not None and prepared.replay is not None:
            payload = json.dumps(prepared.replay, ensure_ascii=False, separators=(",", ":"))
            mark_output(payload)
            return payload
        async with runtime.session_factory() as session, session.begin():
            if not await runtime.turn_write_allowed(session):
                return json.dumps({"ok": False, "error": "CHAT_TURN_CANCELLED"})
            effect = await session.scalar(
                select(ChatTurnToolEffect).where(
                    ChatTurnToolEffect.turn_id == runtime.turn_id,
                    ChatTurnToolEffect.namespace == identity.namespace,
                    ChatTurnToolEffect.logical_call_id == identity.logical_call_id,
                    ChatTurnToolEffect.effect_index == 0,
                )
            )
            assert effect is not None
            if effect.result_json is None:
                if retry_request is not None:
                    basis = {
                        "goal_updated_at": retry_request["goal_updated_at"],
                        "start_date": retry_request["start_date"],
                    }
                else:
                    goal = await GoalService.get(session, goal_id)
                    basis = {
                        "goal_updated_at": goal.updated_at.isoformat()
                        if goal is not None
                        else None,
                        "start_date": local_today().isoformat(),
                    }
                effect.result_json = json.dumps({**args, **basis})
            request = json.loads(effect.result_json)

        async def save_model_result(session: AsyncSession, output: dict[str, object]) -> bool:
            row = await session.get(ChatTurnToolEffect, effect.id)
            assert row is not None
            row.result_json = json.dumps({**request, "model_result": output}, ensure_ascii=False)
            return True

        payload = await _generate_learning_plan(
            goal_id,
            daily_limit_minutes,
            request.get("goal_updated_at"),
            date.fromisoformat(request["start_date"]) if request.get("start_date") else None,
            StructuredGenerationCheckpoint(request.get("model_result"), save_model_result),
        )
        result: dict[str, object] = json.loads(payload)
        result["goal_id"] = goal_id
        request_basis = {
            **args,
            "goal_updated_at": request.get("goal_updated_at"),
            "start_date": request.get("start_date"),
        }
        result["request"] = request_basis
        async with runtime.session_factory() as session, session.begin():
            if not await runtime.turn_write_allowed(session):
                return json.dumps({"ok": False, "error": "CHAT_TURN_CANCELLED"})
            if result.get("ok") is True and isinstance(result.get("plan"), dict):
                try:
                    result.update(
                        await save_generated_draft(
                            session,
                            PlanConfirmPayload.model_validate(result["plan"]),
                            runtime.session_id,
                            request.get("goal_updated_at"),
                        )
                    )
                    result["message"] = (
                        "草稿已保存，尚未采纳。请用户在工作台编辑并确认该 proposal_id；"
                        "不要再次调用 confirm_plan 创建相同草稿。"
                    )
                except CodedHTTPException as exc:
                    result = {
                        "ok": False,
                        "error": exc.code,
                        "goal_id": goal_id,
                        "request": request_basis,
                    }
            await complete_effect(session, runtime, GENERATE_PLAN_TOOL_NAME, args, result=result)
        payload = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
        mark_output(payload)
        return payload
    except EffectExecutionError as exc:
        return json.dumps({"ok": False, "error": exc.code}, ensure_ascii=False)


async def _generate_learning_plan(
    goal_id: str,
    daily_limit_minutes: int | None = None,
    goal_updated_at: str | None = None,
    start_date: date | None = None,
    checkpoint: StructuredGenerationCheckpoint | None = None,
) -> str:
    runtime = current_agent_runtime()
    if runtime is None:
        return json.dumps({"ok": False, "error": "AGENT_CONTEXT_UNBOUND"}, ensure_ascii=False)
    if runtime.llm_provider is None or not runtime.llm_provider.api_key:
        return json.dumps({"ok": False, "error": "LLM_PROVIDER_UNCONFIGURED"}, ensure_ascii=False)
    try:
        async with runtime.session_factory() as session:
            goal = await GoalService.get(session, goal_id)
            if goal is None:
                return _not_found()
            if goal_updated_at is not None and goal.updated_at.isoformat() != goal_updated_at:
                return json.dumps({"ok": False, "error": "OPERATION_SNAPSHOT_STALE"})
            if goal.status != "ACTIVE":
                return json.dumps(
                    {
                        "ok": False,
                        "error": "GOAL_NOT_ACTIVE",
                        "message": "目标已完结或归档，只有进行中的目标可以生成计划。",
                    },
                    ensure_ascii=False,
                )
            await PlanService.require_no_active(session, goal.id)
            materials = await PlanGenerationService.gather_materials(session, goal.course_id)
            evidence = await PlanGenerationService.retrieve_evidence(
                session, goal.course_id, goal.title
            )
        # LLM 调用期间不占 DB 连接（资料上下文已提取完毕）。
        outcome = await PlanGenerationService.generate(
            session_factory=runtime.session_factory,
            goal=goal,
            provider=runtime.llm_provider,
            today=start_date or local_today(),
            materials=materials,
            evidence=evidence,
            daily_limit_minutes=daily_limit_minutes,
            write_guard=runtime.turn_write_allowed,
            checkpoint=checkpoint,
        )
    except StructuredGenerationError as exc:
        return json.dumps({"ok": False, "error": exc.code}, ensure_ascii=False)
    except CodedHTTPException as exc:
        # 提交时状态依赖拒绝（已有进行中计划等）零草案转述，模型如实转述错误码语义。
        return json.dumps({"ok": False, "error": exc.code}, ensure_ascii=False)
    except ScheduleInfeasible as exc:
        return json.dumps(
            {
                "ok": False,
                "error": "PLAN_SCHEDULE_INFEASIBLE",
                "message": (
                    f"{exc}。请修正草案（精简总量 / 拆分超预算单项），"
                    "或建议用户延长期限、提高每日投入。"
                ),
            },
            ensure_ascii=False,
        )
    except Exception:
        logger.warning("generate_learning_plan_failed", error_code="PLAN_GENERATION_FAILED")
        return json.dumps({"ok": False, "error": "PLAN_GENERATION_FAILED"}, ensure_ascii=False)
    if outcome.kind == "SUGGESTIONS":
        assert outcome.suggestions is not None
        body: dict[str, object] = {
            "ok": True,
            "suggestions": outcome.suggestions.model_dump(mode="json"),
            "message": (
                "课程还没有资料，无法生成正式计划。请向用户转述建议学习内容与"
                "资料缺口，引导先补充资料（导入文档 / 网页剪藏 / 粘贴文本 / 录音），"
                "资料就绪后再生成正式计划。"
            ),
        }
        payload = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
        mark_output(payload)
        return payload
    assert outcome.plan is not None and outcome.constraints is not None
    body = {
        "ok": True,
        "plan": outcome.plan.model_dump(mode="json"),
        "total_estimated_minutes": outcome.total_minutes,
        "materials_used": outcome.materials_used,
        "message": (
            f"{draft_summary(outcome.plan)}。只向用户摘要阶段、项数和日期范围，"
            "完整预览在工作台查看。用户认可后把草案"
            "原样传给 confirm_plan 的参数提交确认——草案 JSON 只进工具参数，"
            "不要在回复正文输出 JSON 或代码块；生成结果可从工作台查看，尚未采纳为正式计划。"
        ),
    }
    payload = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
    mark_output(payload)
    return payload


def _not_found() -> str:
    return json.dumps(
        {
            "ok": False,
            "error": "GOAL_NOT_FOUND",
            "message": "目标不存在或所属课程已删除；请先用 list_goals 确认目标 id，不要猜测。",
        },
        ensure_ascii=False,
    )
