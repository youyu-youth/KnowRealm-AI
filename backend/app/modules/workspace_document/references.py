import json
from typing import cast

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.context_budget.rules import context_rules, require_source_allowed
from app.modules.agent.message_service import validate_sendable_chat
from app.modules.agent.models import ChatSession
from app.modules.knowledge_point.models import KnowledgePoint
from app.modules.library.models import LibraryItemRecord
from app.modules.library.retrieval import LibraryRetrievalService, RetrievalScope
from app.modules.library.schemas import ChatScope
from app.modules.library.shared_refs import shared_alive_record_ids
from app.modules.quiz.models import Quiz
from app.modules.record.models import Record
from app.modules.workspace_document.reference_schemas import (
    ObjectReference,
    ObjectReferenceList,
    ObjectReferencePreview,
    ReferenceKind,
)
from app.shared.errors import CodedHTTPException


class ObjectReferenceService:
    @staticmethod
    async def scope(session: AsyncSession, session_id: str | None) -> RetrievalScope:
        if session_id is None:
            return RetrievalScope(ChatScope.ALL)
        chat = await session.get(ChatSession, session_id)
        if chat is None or chat.deleted_at is not None:
            raise CodedHTTPException(
                code="CHAT_SESSION_NOT_FOUND", status_code=404, detail="对话不存在或已删除"
            )
        await validate_sendable_chat(session, chat)
        return RetrievalScope(chat.scope, chat.record_id, chat.library_item_id, chat.course_id)

    @staticmethod
    async def list_references(
        session: AsyncSession, session_id: str | None, query: str
    ) -> ObjectReferenceList:
        scope = await ObjectReferenceService.scope(session, session_id)
        records = select(Record.id).where(Record.deleted_at.is_(None))
        if scope.scope == ChatScope.FREE:
            return ObjectReferenceList(items=[], truncated=False)
        if scope.scope == ChatScope.RECORD:
            records = records.where(Record.id == scope.record_id)
        elif scope.scope == ChatScope.COURSE:
            records = records.where(
                or_(
                    Record.course_id == scope.course_id,
                    Record.id.in_(shared_alive_record_ids(scope.course_id or "")),
                )
            )
        elif scope.scope == ChatScope.LIBRARY_ITEM:
            records = records.where(
                Record.id.in_(
                    select(LibraryItemRecord.record_id).where(
                        LibraryItemRecord.library_item_id == scope.library_item_id
                    )
                )
            )
        if session_id:
            _, rules = await context_rules(session, session_id, current=True)
            records = records.where(
                Record.id.not_in(
                    [
                        value.removeprefix("record:")
                        for value in rules.excluded_source_ids
                        if value.startswith("record:")
                    ]
                )
            )
        items: list[ObjectReference] = []
        for kind, model, title in (
            ("knowledge_point", KnowledgePoint, KnowledgePoint.name),
            ("quiz", Quiz, Quiz.stem),
        ):
            rows = await session.execute(
                select(model.id, model.record_id, title, model.updated_at)
                .where(
                    model.deleted_at.is_(None),
                    model.record_id.in_(records),
                    model.generation_status.in_(("DRAFT", "ACTIVE")),
                    title.contains(query.strip(), autoescape=True),
                )
                .order_by(model.updated_at.desc(), model.id)
                .limit(51)
            )
            for identity, record_id, name, updated_at in rows:
                try:
                    await LibraryRetrievalService.read_asset_title(
                        session, scope, "record", record_id
                    )
                    if session_id:
                        await require_source_allowed(session, session_id, f"record:{record_id}")
                except CodedHTTPException:
                    continue
                items.append(
                    ObjectReference(
                        kind=cast(ReferenceKind, kind),
                        object_id=identity,
                        record_id=record_id,
                        title=name,
                        updated_at=updated_at,
                    )
                )
        return ObjectReferenceList(items=items[:50], truncated=len(items) > 50)

    @staticmethod
    async def preview(
        session: AsyncSession, kind: ReferenceKind, object_id: str, session_id: str | None
    ) -> ObjectReferencePreview:
        scope = await ObjectReferenceService.scope(session, session_id)
        model = KnowledgePoint if kind == "knowledge_point" else Quiz
        title = KnowledgePoint.name if kind == "knowledge_point" else Quiz.stem
        # 只选择题面与状态列，审核答案和练习答案始终留在各自领域入口。
        fields = (
            (KnowledgePoint.detail,)
            if kind == "knowledge_point"
            else (Quiz.options_json, Quiz.answered_at)
        )
        row = (
            await session.execute(
                select(
                    model.id,
                    model.record_id,
                    title,
                    model.updated_at,
                    model.generation_status,
                    *fields,
                ).where(
                    model.id == object_id,
                    model.deleted_at.is_(None),
                    model.generation_status.in_(("DRAFT", "ACTIVE")),
                )
            )
        ).one_or_none()
        if row is None:
            raise CodedHTTPException(
                code="CONTEXT_SOURCE_UNAVAILABLE", status_code=404, detail="引用对象已失效"
            )
        record_title = await LibraryRetrievalService.read_asset_title(
            session, scope, "record", row[1]
        )
        if session_id:
            await require_source_allowed(session, session_id, f"record:{row[1]}")
        return ObjectReferencePreview(
            reference=ObjectReference(
                kind=kind, object_id=row[0], record_id=row[1], title=row[2], updated_at=row[3]
            ),
            record_title=record_title,
            generation_status=row[4],
            detail=row[5] if kind == "knowledge_point" else "",
            options=cast(list[str], json.loads(row[5])) if kind == "quiz" else [],
            answered=kind == "quiz" and row[6] is not None,
        )
