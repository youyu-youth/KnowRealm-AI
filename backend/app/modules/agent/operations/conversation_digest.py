"""提交已生成的对话总结，复用文稿、建议和回执事务。"""

import json
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.modules.agent.auth_mode import effective_session_auth_mode
from app.modules.agent.bound_input import snapshot_for
from app.modules.agent.operations.document_changes import (
    APPEND_DIGEST_ACTION,
    REWRITE_DOCUMENT_ACTION,
    digest_paragraphs,
)
from app.modules.agent.operations.registry import (
    direct_authorization,
    get_operation,
    run_operation_applier,
    should_execute_directly,
)
from app.modules.agent.runs.schemas import OperationAuthorization
from app.modules.agent.runs.service import record_direct_execution
from app.modules.agent.runtime import AgentRuntimeContext
from app.modules.agent.schemas import DigestResult
from app.modules.agent.turns.models import ChatTurn
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import ProposalCreateRequest, ProposalStatus
from app.modules.workspace_document.changes import invalid_selection, preview_document_changes
from app.modules.workspace_document.digest_schemas import DigestOutput
from app.modules.workspace_document.digest_sources import validate_digest
from app.modules.workspace_document.schemas import (
    DocumentChangePayload,
    WorkspaceDocumentCreate,
    WorkspaceDocumentSave,
)
from app.modules.workspace_document.service import WorkspaceDocumentService
from app.shared.errors import CodedHTTPException

CREATE_DIGEST_ACTION = "create_conversation_digest"


async def finish_digest(
    session: AsyncSession, turn: ChatTurn, output: DigestOutput, runtime: AgentRuntimeContext
) -> DigestResult:
    bound = snapshot_for(turn)
    assert bound is not None and bound.digest is not None
    await validate_digest(session, turn.session_id, bound.digest)
    target = bound.document_target
    if bound.digest.destination == "new":
        if not output.title or not output.paragraphs or output.changes:
            raise invalid_selection("新总结稿需要标题和正文")
        document = await WorkspaceDocumentService.create_core(
            session,
            WorkspaceDocumentCreate(
                request_id=str(uuid4()), title=output.title, session_id=UUID(turn.session_id)
            ),
        )
        saved = await WorkspaceDocumentService.save_core(
            session,
            document.id,
            WorkspaceDocumentSave(
                base_revision=document.revision,
                title=document.title,
                format_version=1,
                body=digest_paragraphs(output.paragraphs),
            ),
        )
        await WorkspaceDocumentService.checkpoint(session, document, "ai_edit")
        result = DigestResult(document_id=saved.id, revision=saved.revision)
        await record_direct_execution(
            session,
            action=CREATE_DIGEST_ACTION,
            level="L1",
            target=("workspace_document", saved.id),
            payload_json=json.dumps({"turn_id": turn.id}),
            authorization=OperationAuthorization(
                trigger="USER_MANUAL", session_id=turn.session_id, message_id=turn.user_message_id
            ),
            result_dict=result.model_dump(mode="json"),
        )
        return result

    assert target is not None
    append = bound.digest.destination == "append"
    if (append and (not output.paragraphs or output.changes)) or (
        not append and (not output.changes or output.paragraphs)
    ):
        raise invalid_selection("模型提交的总结与指定操作不符")
    action = APPEND_DIGEST_ACTION if append else REWRITE_DOCUMENT_ACTION
    spec = get_operation(action)
    assert spec is not None
    change = DocumentChangePayload(
        turn_id=UUID(turn.id),
        document_id=target.document_id,
        base_revision=target.revision,
        title=target.title,
        append_paragraphs=output.paragraphs if append else None,
        changes=[] if append else preview_document_changes(target, output.changes),
    )
    created = await ProposalService.create_core(
        session,
        ProposalCreateRequest(
            proposal_type=spec.proposal_type,
            payload=change.model_dump(mode="json"),
            session_id=turn.session_id,
            message_id=turn.user_message_id,
            target_type="workspace_document",
            target_id=str(target.document_id),
        ),
    )
    result = DigestResult(proposal_id=created.id)
    mode = effective_session_auth_mode(turn.session_id, runtime.auth_mode)
    if not should_execute_directly(mode, spec.level):
        return result
    proposal = await ProposalService.get(session, created.id)
    try:
        async with session.begin_nested():
            applied = await run_operation_applier(session, spec, change, created.id)
            if not should_execute_directly(
                effective_session_auth_mode(turn.session_id, runtime.auth_mode), spec.level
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
                target=("workspace_document", str(target.document_id)),
                payload_json=change.model_dump_json(),
                authorization=direct_authorization(runtime, mode),
                result_dict=applied.model_dump(mode="json"),
            )
            operation.proposal_id = proposal.id
            proposal.status = ProposalStatus.APPLIED
            proposal.result_json = applied.model_dump_json()
            proposal.decided_at = utcnow()
    except CodedHTTPException as exc:
        if exc.code != "OPERATION_APPROVAL_REQUIRED":
            proposal.status = ProposalStatus.FAILED
            proposal.error_code = exc.code
        return result
    return DigestResult(proposal_id=created.id, **applied.model_dump())
