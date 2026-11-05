import json

from pydantic import JsonValue
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.context_budget.retrieval import digest, validate_evidence
from app.modules.agent.context_budget.rules import (
    context_rules,
    history_identities,
    require_source_allowed,
    turn_allowed,
)
from app.modules.agent.message_service import validate_sendable_chat
from app.modules.agent.models import ChatMessage, ChatSession
from app.modules.agent.schemas import ChatRole, parse_citations
from app.modules.workspace_document.excerpt_schemas import (
    AnswerCitationStatus,
    AnswerExcerptCreate,
    AnswerExcerptOut,
    AnswerReferenceNode,
    AnswerSourceOut,
)
from app.modules.workspace_document.models import WorkspaceAnswerExcerpt
from app.shared.errors import CodedHTTPException


class AnswerExcerptService:
    @staticmethod
    async def get(session: AsyncSession, excerpt_id: str) -> AnswerExcerptOut:
        row = await session.get(WorkspaceAnswerExcerpt, excerpt_id)
        if row is None:
            raise CodedHTTPException(
                code="CONTEXT_SOURCE_UNAVAILABLE", status_code=404, detail="回答摘录不存在"
            )
        return AnswerExcerptOut.model_validate_json(row.snapshot_json)

    @staticmethod
    async def message(session: AsyncSession, session_id: str, message_id: str) -> ChatMessage:
        chat = await session.get(ChatSession, session_id)
        row = await session.get(ChatMessage, message_id)
        if (
            chat is None
            or chat.deleted_at is not None
            or row is None
            or row.session_id != session_id
            or row.role != ChatRole.ASSISTANT
        ):
            raise CodedHTTPException(
                code="CONTEXT_SOURCE_UNAVAILABLE", status_code=404, detail="原回答已不可读取"
            )
        await validate_sendable_chat(session, chat)
        segment, rules = await context_rules(session, session_id, current=True)
        await require_source_allowed(session, session_id, f"message:{message_id}", rules)
        identity = (await history_identities(session, session_id)).get(message_id)
        if identity and not turn_allowed(rules, segment, identity[0], identity[1]):
            raise CodedHTTPException(
                code="CONTEXT_SOURCE_UNAVAILABLE",
                status_code=404,
                detail="原回答不在当前可读历史中",
            )
        return row

    @staticmethod
    async def require_allowed(session: AsyncSession, excerpt: AnswerExcerptOut) -> None:
        _, rules = await context_rules(session, excerpt.session_id, current=True)
        if excerpt.turn_id and excerpt.turn_id in rules.excluded_turn_ids:
            raise CodedHTTPException(
                code="CONTEXT_SOURCE_EXCLUDED", status_code=409, detail="原回答已被排除"
            )
        for source_id in excerpt.source_ids:
            await require_source_allowed(session, excerpt.session_id, source_id, rules)

    @staticmethod
    async def create(session: AsyncSession, data: AnswerExcerptCreate) -> AnswerExcerptOut:
        parameters = json.dumps(
            {
                **data.model_dump(mode="json", exclude={"request_id", "expected_content"}),
                "content_version": digest(data.expected_content),
            },
            ensure_ascii=False,
            sort_keys=True,
        )
        async with session.begin():
            existing = await session.get(WorkspaceAnswerExcerpt, str(data.request_id))
            if existing:
                if existing.request_json != parameters:
                    raise CodedHTTPException(
                        code="WORKSPACE_DOCUMENT_REQUEST_CONFLICT",
                        status_code=409,
                        detail="同一摘录请求的参数已变化，请重新添加",
                    )
                return AnswerExcerptOut.model_validate_json(existing.snapshot_json)
            row = await AnswerExcerptService.message(
                session, str(data.session_id), str(data.message_id)
            )
            if row.content != data.expected_content:
                raise CodedHTTPException(
                    code="CONTEXT_SOURCE_STALE", status_code=409, detail="回答已变化，请重新选择"
                )
            citations = parse_citations(row.citations_json)
            sources = {f"message:{row.id}"}
            for citation in citations:
                if citation.record_id:
                    sources.add(f"record:{citation.record_id}")
                if citation.library_item_id:
                    sources.add(f"library:{citation.library_item_id}")
            identity = (await history_identities(session, row.session_id)).get(row.id)
            result = AnswerExcerptOut(
                id=str(data.request_id),
                session_id=row.session_id,
                message_id=row.id,
                turn_id=identity[0] if identity else None,
                content_version=digest(row.content),
                content=data.selection if data.selection is not None else row.content,
                is_selection=data.selection is not None,
                citations=citations,
                source_ids=sorted(sources),
            )
            await AnswerExcerptService.require_allowed(session, result)
            await session.execute(
                insert(WorkspaceAnswerExcerpt)
                .values(
                    id=result.id, request_json=parameters, snapshot_json=result.model_dump_json()
                )
                .on_conflict_do_nothing(index_elements=["id"])
            )
            stored = await session.get(WorkspaceAnswerExcerpt, result.id)
            assert stored is not None
            if stored.request_json != parameters:
                raise CodedHTTPException(
                    code="WORKSPACE_DOCUMENT_REQUEST_CONFLICT",
                    status_code=409,
                    detail="同一摘录请求的参数已变化，请重新添加",
                )
            return AnswerExcerptOut.model_validate_json(stored.snapshot_json)

    @staticmethod
    async def validate_nodes(session: AsyncSession, body: list[dict[str, JsonValue]]) -> None:
        pending: list[JsonValue] = list(body)
        while pending:
            node = pending.pop()
            if not isinstance(node, dict):
                continue
            if node.get("type") == "answer_reference":
                reference = AnswerReferenceNode.model_validate(node)
                stored = await AnswerExcerptService.get(session, reference.excerpt.id)
                if reference.excerpt != stored or reference.children != [{"text": ""}]:
                    raise CodedHTTPException(
                        code="WORKSPACE_DOCUMENT_SELECTION_INVALID",
                        status_code=422,
                        detail="回答引用与已保存摘录不一致，请重新添加",
                    )
            children = node.get("children")
            if isinstance(children, list):
                pending.extend(children)

    @staticmethod
    async def source(session: AsyncSession, excerpt_id: str) -> AnswerSourceOut:
        excerpt = await AnswerExcerptService.get(session, excerpt_id)
        result = AnswerSourceOut(
            session_id=excerpt.session_id,
            message_id=excerpt.message_id,
            content_version=excerpt.content_version,
            available=False,
            content=None,
            citations=[
                AnswerCitationStatus(citation=c, available=False) for c in excerpt.citations
            ],
        )
        try:
            row = await AnswerExcerptService.message(
                session, excerpt.session_id, excerpt.message_id
            )
            await AnswerExcerptService.require_allowed(session, excerpt)
            if digest(row.content) != excerpt.content_version:
                return result
        except CodedHTTPException:
            return result
        chat = await session.get(ChatSession, excerpt.session_id)
        assert chat is not None
        for status in result.citations:
            try:
                await validate_evidence(session, chat, [status.citation.model_dump()])
                status.available = True
            except CodedHTTPException:
                pass
        result.available = all(status.available for status in result.citations)
        result.content = row.content if result.available else None
        return result
