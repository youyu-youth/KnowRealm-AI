"""内容修改建议先持久化，再按本轮授权应用；复用提案、效果身份与回执。"""

import json
from dataclasses import replace
from typing import Any

from loguru import logger
from pydantic import BaseModel
from sqlalchemy import select, update

from app.db.base import utcnow
from app.modules.agent.auth_mode import effective_session_auth_mode
from app.modules.agent.operations.registry import (
    direct_authorization,
    get_operation,
    run_operation_applier,
    should_execute_directly,
    submit_operation,
)
from app.modules.agent.runs.models import AgentOperation
from app.modules.agent.runs.schemas import AuthMode
from app.modules.agent.runs.service import record_direct_execution
from app.modules.agent.runtime import AgentRuntimeContext
from app.modules.library.models import AgentProposal
from app.modules.library.proposals import ProposalService
from app.shared.errors import CodedHTTPException


async def submit_content_change(
    runtime: AgentRuntimeContext, action: str, payload: BaseModel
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
    # 已完成结果先于授权分流恢复，降档只阻止尚未执行的修改。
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
                return submitted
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
                target=spec.target_resolver(payload) if spec.target_resolver else None,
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
            "content_change_apply_failed action={} proposal_id={} error_type={}",
            action,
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
