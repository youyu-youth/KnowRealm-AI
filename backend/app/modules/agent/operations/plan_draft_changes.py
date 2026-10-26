"""学习稿修改复用提案、Operation 和原修订；保存不代表正式计划采纳。"""

import json
from dataclasses import replace
from typing import Any

from loguru import logger
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.modules.agent.auth_mode import effective_session_auth_mode
from app.modules.agent.bound_input import snapshot_for
from app.modules.agent.operations.registry import (
    OperationLevel,
    OperationSpec,
    direct_authorization,
    get_operation,
    register_operation,
    run_operation_applier,
    should_execute_directly,
    submit_operation,
)
from app.modules.agent.runs.models import AgentOperation
from app.modules.agent.runs.schemas import AuthMode
from app.modules.agent.runs.service import record_direct_execution
from app.modules.agent.runtime import AgentRuntimeContext
from app.modules.agent.turns.models import ChatTurn
from app.modules.learning_plan.draft_models import LearningPlanDraft
from app.modules.learning_plan.draft_schemas import (
    PlanDraftChangeOut,
    PlanDraftChangePayload,
    PlanDraftChangeResult,
    PlanDraftContent,
)
from app.modules.learning_plan.drafts import PlanDraftService, draft_conflict
from app.modules.learning_plan.scheduling import require_daily_limit
from app.modules.library.models import AgentProposal
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import ProposalStatus, ProposalType
from app.shared.errors import CodedHTTPException

CHANGE_TYPES = {"OP_PLAN_DRAFT_UPDATE", "OP_PLAN_DRAFT_REWRITE"}


def invalid_change(detail: str) -> CodedHTTPException:
    return CodedHTTPException(code="PLAN_DRAFT_INVALID", status_code=422, detail=detail)


async def change_base(
    session: AsyncSession, payload: PlanDraftChangePayload
) -> tuple[LearningPlanDraft, PlanDraftContent]:
    turn = await session.get(ChatTurn, str(payload.turn_id))
    snapshot = snapshot_for(turn) if turn else None
    target = snapshot.target if snapshot else None
    if (
        target is None
        or target.object_id != payload.draft_id
        or target.revision != payload.base_revision
        or target.item_ids != payload.item_ids
    ):
        raise invalid_change("修改必须绑定本轮已保存的目标、修订及任务范围")
    draft = await session.get(LearningPlanDraft, str(payload.draft_id))
    if draft is None:
        raise draft_conflict()
    base = PlanDraftContent.model_validate_json(
        (await PlanDraftService.content(session, draft, payload.base_revision)).payload_json
    )
    return draft, base


async def apply_draft_change(
    session: AsyncSession, payload: PlanDraftChangePayload, _execution_id: str
) -> PlanDraftChangeResult:
    draft, base = await change_base(session, payload)
    turn = await session.get(ChatTurn, str(payload.turn_id))
    if turn is None or turn.cancel_requested or turn.status == "CANCELLED":
        raise CodedHTTPException(
            code="CHAT_TURN_CANCEL_IN_PROGRESS", status_code=409, detail="本轮已停止"
        )
    proposal = await ProposalService.get(session, draft.proposal_id)
    suggestion = await session.get(AgentProposal, _execution_id)
    if suggestion and suggestion.proposal_type == "OP_PLAN_DRAFT_UPDATE" and not payload.item_ids:
        raise invalid_change("自动局部修改必须绑定明确选中的任务范围")
    if draft.deleted_at is not None or proposal.status not in ("PENDING", "FAILED"):
        raise draft_conflict()
    if draft.revision != payload.base_revision:
        raise draft_conflict()
    candidate = payload.payload.model_copy(deep=True)
    if candidate == base:
        raise invalid_change("建议未包含实际变化，当前稿已保留")
    if (
        candidate.goal_id != base.goal_id
        or candidate.daily_limit_minutes != base.daily_limit_minutes
    ):
        raise invalid_change("AI 修改不能更换学习目标或解除已保存的每日上限")
    before = {i.draft_item_id: (p.title, i) for p in base.phases for i in p.items}
    after = {i.draft_item_id: (p.title, i) for p in candidate.phases for i in p.items}
    for identity, item in before.items():
        if item[1].user_locked and after.get(identity) != item:
            raise invalid_change("明确保留的任务必须原样保留，请先人工解除保留")
    if payload.item_ids:
        allowed = set(payload.item_ids)
        if len(base.phases) != len(candidate.phases) or any(
            old.title != new.title
            or [i.draft_item_id for i in old.items] != [i.draft_item_id for i in new.items]
            for old, new in zip(base.phases, candidate.phases, strict=True)
        ):
            raise invalid_change("局部修改不能增删、重排任务或改动阶段")
        if any(
            after.get(identity) != item
            for identity, item in before.items()
            if identity not in allowed
        ):
            raise invalid_change("修改超出本轮选定任务范围")
    await ProposalService.validate_draft_edit(
        session,
        proposal,
        candidate.business_payload(regenerate=proposal.proposal_type == "OP_PLAN_REGENERATE"),
    )
    original_spec = get_operation(
        "regenerate_plan" if proposal.proposal_type == "OP_PLAN_REGENERATE" else "confirm_plan"
    )
    assert original_spec is not None and original_spec.capture_state is not None
    original_payload = original_spec.payload_schema.model_validate(
        candidate.business_payload(regenerate=proposal.proposal_type == "OP_PLAN_REGENERATE")
    )
    current_state = await original_spec.capture_state(session, original_payload)
    if json.loads(proposal.snapshot_json or "null") != current_state.model_dump(mode="json"):
        raise CodedHTTPException(
            code="OPERATION_SNAPSHOT_STALE", status_code=409, detail="计划或目标已变化，请重新预览"
        )
    require_daily_limit(
        [(i.scheduled_date, i.estimated_minutes) for p in candidate.phases for i in p.items],
        candidate.daily_limit_minutes,
    )
    await PlanDraftService.save_core(session, draft, candidate)
    return PlanDraftChangeResult(
        draft_id=draft.id,
        proposal_id=proposal.id,
        goal_id=draft.goal_id,
        base_revision=payload.base_revision,
        revision=draft.revision,
    )


for action, proposal_type, level in (
    ("update_plan_draft", ProposalType.OP_PLAN_DRAFT_UPDATE, OperationLevel.L1),
    ("rewrite_plan_draft", ProposalType.OP_PLAN_DRAFT_REWRITE, OperationLevel.L3),
):
    register_operation(
        OperationSpec(
            action=action,
            proposal_type=proposal_type,
            level=level,
            payload_schema=PlanDraftChangePayload,
            result_schema=PlanDraftChangeResult,
            applier=apply_draft_change,
            target_resolver=lambda p: ("plan_draft", str(p.draft_id)),
            undo_reason="可在学习稿修订历史中恢复原稿",
        )
    )


async def submit_draft_change(
    runtime: AgentRuntimeContext, action: str, payload: PlanDraftChangePayload
) -> dict[str, Any]:
    # 先持久保存建议，自动应用失败时也保留内容；重放沿用原效果身份。
    submitted = await submit_operation(
        replace(runtime, auth_mode=AuthMode.REQUEST_APPROVAL),
        action,
        payload.model_dump(mode="json"),
    )
    if not submitted.get("ok"):
        return submitted
    spec = get_operation(action)
    assert spec is not None
    mode = effective_session_auth_mode(runtime.session_id, runtime.auth_mode)
    if not should_execute_directly(mode, spec.level):
        return submitted
    proposal_id = str(submitted["proposals"][0]["proposal_id"])
    try:
        async with runtime.session_factory() as session, session.begin():
            if not await runtime.turn_write_allowed(session):
                return {**submitted, "ok": False, "error": "CHAT_TURN_CANCELLED"}
            proposal = await ProposalService.get(session, proposal_id)
            if proposal.status in ("APPLIED", "FAILED", "REJECTED"):
                submitted["proposals"][0]["status"] = proposal.status
                submitted["suggestion_status"] = proposal.status
                if proposal.result_json:
                    submitted["result"] = json.loads(proposal.result_json)
                operation = await session.scalar(
                    select(AgentOperation).where(
                        AgentOperation.proposal_id == proposal.id,
                        AgentOperation.status == "SUCCEEDED",
                    )
                )
                if operation:
                    submitted["operation_id"] = operation.id
                return submitted
            mode = effective_session_auth_mode(runtime.session_id, runtime.auth_mode)
            if not should_execute_directly(mode, spec.level):
                return {**submitted, "ok": False, "error": "OPERATION_APPROVAL_REQUIRED"}
            result = await run_operation_applier(session, spec, payload, proposal.id)
            if not should_execute_directly(
                effective_session_auth_mode(runtime.session_id, runtime.auth_mode), spec.level
            ):
                raise CodedHTTPException(
                    code="OPERATION_APPROVAL_REQUIRED",
                    status_code=409,
                    detail="授权已降低，请审阅建议",
                )
            operation = await record_direct_execution(
                session,
                action=action,
                level=spec.level.value,
                target=("plan_draft", str(payload.draft_id)),
                payload_json=payload.model_dump_json(),
                authorization=direct_authorization(runtime, mode),
                result_dict=result.model_dump(mode="json"),
            )
            operation.proposal_id = proposal.id
            proposal.status = "APPLIED"
            proposal.result_json = result.model_dump_json()
            proposal.decided_at = utcnow()
    except CodedHTTPException as exc:
        async with runtime.session_factory() as session, session.begin():
            if await runtime.turn_write_allowed(session):
                await session.execute(
                    update(AgentProposal)
                    .where(
                        AgentProposal.id == proposal_id,
                        AgentProposal.status == "PENDING",
                    )
                    .values(status="FAILED", error_code=exc.code)
                )
        return {**submitted, "ok": False, "error": exc.code}
    except Exception as exc:
        logger.error(
            "plan_draft_change_apply_failed proposal_id={} error_type={}",
            proposal_id,
            type(exc).__name__,
        )
        async with runtime.session_factory() as session, session.begin():
            if await runtime.turn_write_allowed(session):
                await session.execute(
                    update(AgentProposal)
                    .where(
                        AgentProposal.id == proposal_id,
                        AgentProposal.status == "PENDING",
                    )
                    .values(status="FAILED", error_code="INTERNAL_ERROR")
                )
        return {**submitted, "ok": False, "error": "INTERNAL_ERROR"}
    return {
        **submitted,
        "executed": {
            "operation_id": operation.id,
            "action": action,
            "level": spec.level.value,
            "auth_mode": mode.value,
            "payload": payload.model_dump(mode="json"),
            "result": result.model_dump(mode="json"),
        },
    }


async def read_draft_change(
    session: AsyncSession, proposal_id: str, session_id: str
) -> PlanDraftChangeOut:
    proposal = await ProposalService.get(session, proposal_id)
    if proposal.proposal_type not in CHANGE_TYPES or proposal.session_id != session_id:
        raise invalid_change("该提案不是学习稿修改建议")
    payload = PlanDraftChangePayload.model_validate_json(proposal.payload_json)
    draft, base = await change_base(session, payload)
    original = await ProposalService.get(session, draft.proposal_id)
    turn = await session.get(ChatTurn, str(payload.turn_id))
    snapshot = snapshot_for(turn) if turn else None
    return PlanDraftChangeOut(
        id=proposal.id,
        title=snapshot.target_title if snapshot else None,
        status=ProposalStatus(proposal.status),
        error_code=proposal.error_code,
        change=payload,
        base=base,
        current=await PlanDraftService.out(session, draft, original)
        if draft.deleted_at is None
        else None,
        cancelled=turn is None or turn.cancel_requested or turn.status == "CANCELLED",
        result=PlanDraftChangeResult.model_validate_json(proposal.result_json)
        if proposal.result_json
        else None,
    )
