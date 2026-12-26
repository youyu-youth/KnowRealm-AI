"""文稿修改建议复用通用操作的授权、提案和回执。"""

import json
from uuid import uuid4

from pydantic import JsonValue, ValidationError
from sqlalchemy import func, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.bound_input import snapshot_for, validate_snapshot
from app.modules.agent.models import ChatSession
from app.modules.agent.operations.registry import OperationLevel, OperationSpec, register_operation
from app.modules.agent.schemas import AgentId
from app.modules.agent.turns.models import ChatTurn
from app.modules.library.models import AgentProposal
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import ProposalStatus, ProposalType
from app.modules.workspace_document.changes import edit_document_body, invalid_selection
from app.modules.workspace_document.schemas import (
    DocumentChangeOut,
    DocumentChangePayload,
    WorkspaceDocumentCreated,
    WorkspaceDocumentSave,
)
from app.modules.workspace_document.service import WorkspaceDocumentService, document_out
from app.shared.errors import CodedHTTPException

EDIT_DOCUMENT_ACTION = "edit_workspace_document"
APPEND_DIGEST_ACTION = "append_conversation_digest"
REWRITE_DOCUMENT_ACTION = "rewrite_workspace_document"
DOCUMENT_CHANGE_TYPES = frozenset(
    {
        ProposalType.OP_DOCUMENT_UPDATE,
        ProposalType.OP_DOCUMENT_APPEND,
        ProposalType.OP_DOCUMENT_REWRITE,
    }
)


def digest_paragraphs(paragraphs: list[str]) -> list[dict[str, JsonValue]]:
    return [
        {"id": str(uuid4()), "type": "p", "children": [{"text": paragraph}]}
        for paragraph in paragraphs
    ]


async def mark_document_edited(session: AsyncSession, document_id: str, revision: int) -> None:
    """草稿仍由用户手动保存，只通知在途建议保留待比较。"""
    async with session.begin():
        await session.execute(
            update(ChatTurn)
            .where(
                ChatTurn.status != "CANCELLED",
                func.json_extract(
                    ChatTurn.execution_json, "$.bound_input.document_target.document_id"
                )
                == document_id,
                func.json_extract(ChatTurn.execution_json, "$.bound_input.document_target.revision")
                == revision,
            )
            .values(
                execution_json=func.json_set(
                    ChatTurn.execution_json, "$.document_edit_conflict", True
                )
            )
        )


async def read_document_change(
    session: AsyncSession, session_id: str, proposal_id: str
) -> DocumentChangeOut:
    proposal = await ProposalService.get(session, proposal_id)
    if proposal.session_id != session_id or proposal.proposal_type not in DOCUMENT_CHANGE_TYPES:
        raise CodedHTTPException(
            code="PROPOSAL_NOT_FOUND", status_code=404, detail="该会话没有此文稿修改建议"
        )
    change = DocumentChangePayload.model_validate_json(proposal.payload_json)
    turn = await session.get(ChatTurn, str(change.turn_id))
    return DocumentChangeOut(
        change=change,
        status=ProposalStatus(proposal.status),
        error_code=proposal.error_code,
        cancelled=turn is None or turn.cancel_requested or turn.status == "CANCELLED",
        conflicted=turn is not None and turn_has_document_conflict(turn),
        result=WorkspaceDocumentCreated.model_validate_json(proposal.result_json)
        if proposal.result_json
        else None,
    )


async def apply_document_change(
    session: AsyncSession, payload: DocumentChangePayload, execution_id: str
) -> WorkspaceDocumentCreated:
    proposal = await session.get(AgentProposal, execution_id)
    turn = await session.get(ChatTurn, str(payload.turn_id))
    chat = await session.get(ChatSession, turn.session_id) if turn else None
    snapshot = snapshot_for(turn) if turn else None
    target = snapshot.document_target if snapshot else None
    if (
        turn is None
        or chat is None
        or chat.deleted_at is not None
        or chat.agent_id != AgentId.GENERAL
        or proposal is None
        or proposal.session_id != turn.session_id
        or snapshot is None
        or target is None
        or target.document_id != payload.document_id
        or target.revision != payload.base_revision
        or bool(target.ranges) != (proposal.proposal_type == ProposalType.OP_DOCUMENT_UPDATE)
        or (proposal.proposal_type == ProposalType.OP_DOCUMENT_APPEND)
        != bool(snapshot.digest and snapshot.digest.destination == "append")
        or bool(payload.append_paragraphs)
        != (proposal.proposal_type == ProposalType.OP_DOCUMENT_APPEND)
    ):
        raise invalid_selection("建议必须绑定本轮的文稿、修订和范围")
    if turn.cancel_requested or turn.status == "CANCELLED":
        raise CodedHTTPException(
            code="CHAT_TURN_CANCEL_IN_PROGRESS", status_code=409, detail="本轮已停止"
        )
    document = await WorkspaceDocumentService.get(
        session, str(payload.document_id), include_deleted=True
    )
    if (
        turn_has_document_conflict(turn)
        or document.deleted_at is not None
        or document.revision != payload.base_revision
        or document.format_version != 1
    ):
        raise CodedHTTPException(
            code="WORKSPACE_DOCUMENT_REVISION_CONFLICT",
            status_code=409,
            detail="工作稿已修改或删除，请比较原建议和当前稿件",
        )
    await validate_snapshot(session, turn.session_id, snapshot)
    current = document_out(document)
    if payload.append_paragraphs:
        try:
            data = WorkspaceDocumentSave(
                base_revision=target.revision,
                title=current.title,
                format_version=1,
                body=[*current.body, *digest_paragraphs(payload.append_paragraphs)],
            )
        except ValidationError as exc:
            raise invalid_selection("追加后的正文超出工作稿限制") from exc
    else:
        data = edit_document_body(current, target, payload.changes)
    result = await WorkspaceDocumentService.save_core(
        session, document.id, data, checkpoint_reason="before_ai_edit"
    )
    await WorkspaceDocumentService.checkpoint(session, document, "ai_edit")
    return WorkspaceDocumentCreated(document_id=result.id, revision=result.revision)


def turn_has_document_conflict(turn: ChatTurn) -> bool:
    return bool(json.loads(turn.execution_json).get("document_edit_conflict"))


for action, proposal_type, level in (
    (EDIT_DOCUMENT_ACTION, ProposalType.OP_DOCUMENT_UPDATE, OperationLevel.L1),
    (APPEND_DIGEST_ACTION, ProposalType.OP_DOCUMENT_APPEND, OperationLevel.L1),
    (REWRITE_DOCUMENT_ACTION, ProposalType.OP_DOCUMENT_REWRITE, OperationLevel.L3),
):
    register_operation(
        OperationSpec(
            action=action,
            proposal_type=proposal_type,
            level=level,
            payload_schema=DocumentChangePayload,
            result_schema=WorkspaceDocumentCreated,
            applier=apply_document_change,
            target_resolver=lambda p: ("workspace_document", str(p.document_id)),
            undo_reason="可在工作稿历史中恢复原修订",
        )
    )
