import json
from uuid import uuid4

from sqlalchemy import select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.modules.agent.models import ChatSession
from app.modules.course.models import Course
from app.modules.workspace_document.models import WorkspaceDocument
from app.modules.workspace_document.schemas import (
    WorkspaceDocumentCreate,
    WorkspaceDocumentOut,
    WorkspaceDocumentSave,
)
from app.shared.errors import CodedHTTPException


def document_out(document: WorkspaceDocument) -> WorkspaceDocumentOut:
    return WorkspaceDocumentOut(
        id=document.id,
        title=document.title,
        body=json.loads(document.body_json),
        format_version=document.format_version,
        revision=document.revision,
        course_id=document.course_id,
        session_id=document.session_id,
        created_at=document.created_at,
        updated_at=document.updated_at,
    )


class WorkspaceDocumentService:
    @staticmethod
    async def get(session: AsyncSession, document_id: str) -> WorkspaceDocument:
        document = await session.scalar(
            select(WorkspaceDocument).where(
                WorkspaceDocument.id == document_id, WorkspaceDocument.deleted_at.is_(None)
            )
        )
        if document is None:
            raise CodedHTTPException(
                code="WORKSPACE_DOCUMENT_NOT_FOUND", status_code=404, detail="工作稿不存在或已删除"
            )
        return document

    @staticmethod
    async def validate_links(session: AsyncSession, data: WorkspaceDocumentCreate) -> None:
        if data.course_id is not None:
            course = await session.get(Course, str(data.course_id))
            if course is None or course.deleted_at is not None or course.status != "ACTIVE":
                raise CodedHTTPException(
                    code="COURSE_NOT_FOUND", status_code=404, detail="课程不存在、已归档或已删除"
                )
        if data.session_id is not None:
            chat = await session.get(ChatSession, str(data.session_id))
            if chat is None or chat.deleted_at is not None:
                raise CodedHTTPException(
                    code="CHAT_SESSION_NOT_FOUND", status_code=404, detail="对话不存在或已删除"
                )

    @staticmethod
    async def create(session: AsyncSession, data: WorkspaceDocumentCreate) -> WorkspaceDocumentOut:
        async with session.begin():
            return document_out(await WorkspaceDocumentService.create_core(session, data))

    @staticmethod
    async def create_core(
        session: AsyncSession, data: WorkspaceDocumentCreate
    ) -> WorkspaceDocument:
        request_json = data.model_dump_json(exclude={"request_id"})
        existing = await session.scalar(
            select(WorkspaceDocument).where(WorkspaceDocument.request_id == data.request_id)
        )
        if existing is None:
            await WorkspaceDocumentService.validate_links(session, data)
            await session.execute(
                insert(WorkspaceDocument)
                .values(
                    id=str(uuid4()),
                    request_id=data.request_id,
                    request_json=request_json,
                    title=data.title,
                    body_json=json.dumps(
                        [{"id": str(uuid4()), "type": "p", "children": [{"text": ""}]}]
                    ),
                    course_id=str(data.course_id) if data.course_id else None,
                    session_id=str(data.session_id) if data.session_id else None,
                )
                .on_conflict_do_nothing(index_elements=["request_id"])
            )
            existing = await session.scalar(
                select(WorkspaceDocument).where(WorkspaceDocument.request_id == data.request_id)
            )
        assert existing is not None
        if existing.request_json != request_json:
            raise CodedHTTPException(
                code="WORKSPACE_DOCUMENT_REQUEST_CONFLICT",
                status_code=409,
                detail="同一创建请求的参数已变化，请重新创建",
            )
        if existing.deleted_at is not None:
            raise CodedHTTPException(
                code="WORKSPACE_DOCUMENT_NOT_FOUND",
                status_code=404,
                detail="此前创建的工作稿已删除，不会重复创建",
            )
        return existing

    @staticmethod
    async def save(
        session: AsyncSession, document_id: str, data: WorkspaceDocumentSave
    ) -> WorkspaceDocumentOut:
        async with session.begin():
            changed = await session.scalar(
                update(WorkspaceDocument)
                .where(
                    WorkspaceDocument.id == document_id,
                    WorkspaceDocument.deleted_at.is_(None),
                    WorkspaceDocument.revision == data.base_revision,
                    WorkspaceDocument.format_version == data.format_version,
                )
                .values(
                    title=data.title,
                    body_json=json.dumps(data.body, ensure_ascii=False),
                    revision=WorkspaceDocument.revision + 1,
                    updated_at=utcnow(),
                )
                .returning(WorkspaceDocument.id)
            )
            document = await WorkspaceDocumentService.get(session, document_id)
            if changed is None:
                raise CodedHTTPException(
                    code="WORKSPACE_DOCUMENT_REVISION_CONFLICT",
                    status_code=409,
                    detail="工作稿已在其他窗口更新或格式不兼容，请保留当前内容并重新读取",
                )
            return document_out(document)
