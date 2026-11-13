"""在对话范围内核对选中消息，来源失效时保留稿件及覆盖记录。"""

import json
from collections.abc import Mapping
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.context_budget.retrieval import digest, validate_evidence
from app.modules.agent.context_budget.rules import context_rules, history_identities, turn_allowed
from app.modules.agent.context_budget.schemas import ContextRules
from app.modules.agent.models import ChatMessage, ChatSession
from app.modules.agent.runs.models import AgentOperation
from app.modules.agent.schemas import ChatRole, parse_citations
from app.modules.agent.turns.models import ChatTurn
from app.modules.workspace_document.digest_schemas import (
    DigestMessage,
    DigestRequest,
    DigestSnapshot,
    DigestSourceMessage,
    DocumentDigestSources,
)
from app.modules.workspace_document.models import WorkspaceDocumentRequest
from app.shared.errors import CodedHTTPException


def invalid_digest_range() -> CodedHTTPException:
    return CodedHTTPException(
        code="CONTEXT_HISTORY_RANGE_INVALID", status_code=409, detail="请选择此对话已完成的消息"
    )


def require_digest_message(
    row: ChatMessage | None,
    session_id: str,
    identities: Mapping[str, tuple[str, int, str]],
    segment: int,
    rules: ContextRules,
) -> ChatMessage:
    identity = identities.get(row.id) if row else None
    if (
        row is None
        or row.session_id != session_id
        or row.role not in (ChatRole.USER, ChatRole.ASSISTANT)
        or not row.content.strip()
        or identity is None
        or identity[2] != "COMPLETED"
    ):
        raise invalid_digest_range()
    if f"message:{row.id}" in rules.excluded_source_ids or not turn_allowed(
        rules, segment, identity[0], identity[1]
    ):
        raise CodedHTTPException(
            code="CONTEXT_SOURCE_EXCLUDED", status_code=409, detail="消息已被排除或不在当前历史范围"
        )
    return row


async def freeze_digest(
    session: AsyncSession, session_id: str, data: DigestRequest
) -> DigestSnapshot:
    from app.modules.agent.message_service import validate_sendable_chat

    chat = await session.get(ChatSession, session_id)
    if chat is None or chat.deleted_at is not None:
        raise CodedHTTPException(
            code="CHAT_SESSION_NOT_FOUND", status_code=404, detail="原对话不存在或已删除"
        )
    await validate_sendable_chat(session, chat)
    identities = await history_identities(session, session_id)
    segment, rules = await context_rules(session, session_id, current=True)
    rows = list(
        await session.scalars(
            select(ChatMessage)
            .where(
                ChatMessage.session_id == session_id, ChatMessage.id.in_(map(str, data.message_ids))
            )
            .where(
                ~select(ChatTurn.id)
                .where(
                    ChatTurn.session_id == session_id,
                    func.json_type(ChatTurn.execution_json, "$.bound_input.digest") == "object",
                    or_(
                        ChatTurn.user_message_id == ChatMessage.id,
                        ChatTurn.final_message_id == ChatMessage.id,
                    ),
                )
                .exists()
            )
            .order_by(ChatMessage.created_at, ChatMessage.id)
        )
    )
    if len(rows) != len(data.message_ids):
        raise invalid_digest_range()
    messages: list[DigestMessage] = []
    for row in rows:
        require_digest_message(row, session_id, identities, segment, rules)
        citations = parse_citations(row.citations_json)
        await validate_evidence(
            session, chat, [source.model_dump() for source in citations], rules=rules
        )
        messages.append(
            DigestMessage(
                message_id=UUID(row.id),
                version=digest(row.content),
                role="USER" if row.role == ChatRole.USER else "ASSISTANT",
                content=row.content,
                created_at=row.created_at,
                citations=citations,
            )
        )
    return DigestSnapshot(
        destination=data.destination,
        message_ids=[message.message_id for message in messages],
        messages=messages,
    )


async def validate_digest(session: AsyncSession, session_id: str, snapshot: DigestSnapshot) -> None:
    current = await freeze_digest(session, session_id, snapshot)
    if current.messages != snapshot.messages:
        raise CodedHTTPException(
            code="CONTEXT_SOURCE_STALE", status_code=409, detail="所选消息或引用已变化，请重新选择"
        )


def digest_source_ids(snapshot: DigestSnapshot) -> set[str]:
    ids = {f"message:{message.message_id}" for message in snapshot.messages}
    for message in snapshot.messages:
        for citation in message.citations:
            if citation.record_id:
                ids.add(f"record:{citation.record_id}")
            if citation.library_item_id:
                ids.add(f"library:{citation.library_item_id}")
    return ids


async def digest_operations(
    session: AsyncSession, document_id: str, revision: int
) -> list[AgentOperation]:
    operations: list[AgentOperation] = []
    while True:
        operations.extend(
            await session.scalars(
                select(AgentOperation)
                .where(
                    AgentOperation.target_type == "workspace_document",
                    AgentOperation.target_id == document_id,
                    AgentOperation.status == "SUCCEEDED",
                    AgentOperation.action.in_(
                        (
                            "create_conversation_digest",
                            "append_conversation_digest",
                            "rewrite_workspace_document",
                        )
                    ),
                    func.json_extract(AgentOperation.result_json, "$.revision") <= revision,
                )
                .order_by(AgentOperation.created_at, AgentOperation.id)
            )
        )
        copy = await session.scalar(
            select(WorkspaceDocumentRequest).where(
                func.json_extract(WorkspaceDocumentRequest.result_json, "$.document_id")
                == document_id,
                func.json_extract(WorkspaceDocumentRequest.parameters_json, "$.action") == "copy",
            )
        )
        if copy is None:
            return operations
        document_id = copy.document_id
        revision = int(json.loads(copy.parameters_json)["base_revision"])


async def document_digest_sources(
    session: AsyncSession, document_id: str
) -> list[DocumentDigestSources]:
    from app.modules.agent.bound_input import snapshot_for
    from app.modules.agent.message_service import validate_sendable_chat
    from app.modules.workspace_document.service import WorkspaceDocumentService

    document = await WorkspaceDocumentService.get(session, document_id)
    operations = await digest_operations(session, document_id, document.revision)
    result: list[DocumentDigestSources] = []
    for operation in operations:
        turn_id = json.loads(operation.payload_json).get("turn_id")
        if not isinstance(turn_id, str):
            continue
        turn = await session.get(ChatTurn, turn_id)
        bound = snapshot_for(turn) if turn else None
        if turn is None or bound is None or bound.digest is None:
            continue
        chat = await session.get(ChatSession, turn.session_id)
        unavailable: str | None = "CONTEXT_SOURCE_UNAVAILABLE"
        if chat is not None and chat.deleted_at is None:
            try:
                await validate_sendable_chat(session, chat)
                unavailable = None
            except CodedHTTPException as exc:
                unavailable = exc.code
        identities = await history_identities(session, turn.session_id)
        segment, rules = await context_rules(session, turn.session_id, current=True)
        messages: list[DigestSourceMessage] = []
        for frozen in bound.digest.messages:
            error = unavailable
            if error is None and chat is not None:
                try:
                    row = require_digest_message(
                        await session.get(ChatMessage, str(frozen.message_id)),
                        chat.id,
                        identities,
                        segment,
                        rules,
                    )
                    if digest(row.content) != frozen.version:
                        raise CodedHTTPException(
                            code="CONTEXT_SOURCE_STALE", status_code=409, detail="原消息已变化"
                        )
                    await validate_evidence(
                        session,
                        chat,
                        [source.model_dump() for source in frozen.citations],
                        rules=rules,
                    )
                except CodedHTTPException as exc:
                    error = exc.code
            messages.append(
                DigestSourceMessage(
                    message_id=frozen.message_id,
                    version=frozen.version,
                    role=frozen.role,
                    created_at=frozen.created_at,
                    available=error is None,
                    error_code=error,
                    citations=frozen.citations if error is None else [],
                )
            )
        result.append(
            DocumentDigestSources(
                turn_id=turn.id,
                session_id=turn.session_id,
                revision=json.loads(operation.result_json or "{}")["revision"],
                messages=messages,
            )
        )
    return result
