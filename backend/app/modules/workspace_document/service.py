import json
from typing import cast
from uuid import uuid4

from pydantic import JsonValue
from sqlalchemy import ColumnElement, func, or_, select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.modules.agent.models import ChatSession
from app.modules.agent.runs.models import AgentOperation
from app.modules.course.models import Course
from app.modules.workspace_document.models import (
    WorkspaceDocument,
    WorkspaceDocumentHistory,
    WorkspaceDocumentRequest,
    WorkspaceDocumentSession,
)
from app.modules.workspace_document.schemas import (
    DocumentHistorySummary,
    DocumentListOut,
    DocumentListQuery,
    DocumentManagement,
    DocumentManagementResult,
    DocumentReadSelection,
    DocumentReadSnapshot,
    DocumentSummary,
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
        deleted_at=document.deleted_at,
    )


class WorkspaceDocumentService:
    @staticmethod
    async def get(
        session: AsyncSession, document_id: str, *, include_deleted: bool = False
    ) -> WorkspaceDocument:
        document = await session.scalar(
            select(WorkspaceDocument).where(
                WorkspaceDocument.id == document_id,
                *([] if include_deleted else [WorkspaceDocument.deleted_at.is_(None)]),
            )
        )
        if document is None:
            raise CodedHTTPException(
                code="WORKSPACE_DOCUMENT_NOT_FOUND", status_code=404, detail="工作稿不存在或已删除"
            )
        return document

    @staticmethod
    async def read_current(session: AsyncSession, document_id: str) -> WorkspaceDocumentOut:
        document = await WorkspaceDocumentService.get(session, document_id)
        version = await session.get(WorkspaceDocumentHistory, (document_id, document.revision))
        result = document_out(document)
        result.ai_edit = version is not None and version.reason == "ai_edit"
        return result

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
    def linked_to(session_id: str):
        return ~WorkspaceDocumentService.hidden_from(session_id) & or_(
            WorkspaceDocument.session_id == session_id,
            select(AgentOperation.id)
            .where(
                func.json_extract(AgentOperation.result_json, "$.document_id")
                == WorkspaceDocument.id,
                func.json_extract(AgentOperation.authorization_json, "$.session_id") == session_id,
                AgentOperation.status == "SUCCEEDED",
                AgentOperation.action.in_(
                    (
                        "create_workspace_document",
                        "copy_workspace_document",
                        "restore_workspace_document",
                        "restore_workspace_document_revision",
                    )
                ),
            )
            .exists(),
            select(WorkspaceDocumentSession.document_id)
            .where(
                WorkspaceDocumentSession.document_id == WorkspaceDocument.id,
                WorkspaceDocumentSession.session_id == session_id,
                WorkspaceDocumentSession.is_linked.is_(True),
            )
            .exists(),
        )

    @staticmethod
    def hidden_from(session_id: str) -> ColumnElement[bool]:
        return (
            select(WorkspaceDocumentSession.document_id)
            .where(
                WorkspaceDocumentSession.document_id == WorkspaceDocument.id,
                WorkspaceDocumentSession.session_id == session_id,
                WorkspaceDocumentSession.is_linked.is_(False),
            )
            .exists()
        )

    @staticmethod
    async def list_documents(session: AsyncSession, query: DocumentListQuery) -> DocumentListOut:
        conditions: list[ColumnElement[bool]] = [
            WorkspaceDocument.deleted_at.is_not(None)
            if query.scope == "DELETED"
            else WorkspaceDocument.deleted_at.is_(None)
        ]
        if query.scope == "CURRENT":
            if query.session_id is None:
                return DocumentListOut(items=[], total=0)
            conditions.append(WorkspaceDocumentService.linked_to(str(query.session_id)))
        if query.query:
            conditions.append(WorkspaceDocument.title.contains(query.query, autoescape=True))
        total = await session.scalar(
            select(func.count()).select_from(WorkspaceDocument).where(*conditions)
        )
        documents = await session.scalars(
            select(WorkspaceDocument)
            .where(*conditions)
            .order_by(WorkspaceDocument.updated_at.desc(), WorkspaceDocument.id)
            .offset(query.offset)
            .limit(query.limit)
        )
        return DocumentListOut(
            items=[DocumentSummary.model_validate(d, from_attributes=True) for d in documents],
            total=total or 0,
        )

    @staticmethod
    async def checkpoint(session: AsyncSession, document: WorkspaceDocument, reason: str) -> None:
        await session.execute(
            insert(WorkspaceDocumentHistory)
            .values(
                document_id=document.id,
                revision=document.revision,
                title=document.title,
                body_json=document.body_json,
                format_version=document.format_version,
                reason=reason,
                created_at=utcnow(),
            )
            .on_conflict_do_nothing(index_elements=["document_id", "revision"])
        )

    @staticmethod
    async def history(
        session: AsyncSession, document_id: str, *, offset: int = 0, limit: int = 30
    ) -> list[DocumentHistorySummary]:
        await WorkspaceDocumentService.get(session, document_id, include_deleted=True)
        versions = await session.scalars(
            select(WorkspaceDocumentHistory)
            .where(WorkspaceDocumentHistory.document_id == document_id)
            .order_by(WorkspaceDocumentHistory.revision.desc())
            .offset(offset)
            .limit(limit)
        )
        return [DocumentHistorySummary.model_validate(v, from_attributes=True) for v in versions]

    @staticmethod
    async def read_revision(
        session: AsyncSession, document_id: str, revision: int
    ) -> WorkspaceDocumentOut:
        document = await WorkspaceDocumentService.get(session, document_id)
        if document.revision == revision:
            return document_out(document)
        version = await session.get(WorkspaceDocumentHistory, (document_id, revision))
        if version is None:
            raise CodedHTTPException(
                code="WORKSPACE_DOCUMENT_REVISION_NOT_FOUND",
                status_code=404,
                detail="指定修订未保留，请查看历史列表；不会读取最新稿替代",
            )
        return document_out(document).model_copy(
            update={
                "title": version.title,
                "body": json.loads(version.body_json),
                "revision": version.revision,
                "format_version": version.format_version,
                "updated_at": version.created_at,
            }
        )

    @staticmethod
    async def read_selection(
        session: AsyncSession, selection: DocumentReadSelection, *, references_only: bool = False
    ) -> DocumentReadSnapshot:
        document = await WorkspaceDocumentService.read_revision(
            session, str(selection.document_id), selection.revision
        )
        selected = set(selection.node_ids)
        found: set[str] = set()
        parts: list[str] = []
        sources: set[str] = set()
        from app.modules.agent.bound_input import snapshot_for
        from app.modules.agent.turns.models import ChatTurn
        from app.modules.workspace_document.digest_sources import digest_operations

        for operation in await digest_operations(session, document.id, document.revision):
            turn_id = json.loads(operation.payload_json).get("turn_id")
            if isinstance(turn_id, str):
                turn = await session.get(ChatTurn, turn_id)
                bound = snapshot_for(turn) if turn else None
                if bound and bound.digest:
                    sources.add(f"digest:{turn_id}")
        # 副本沿既有请求事实保留来源，改换稿件身份不能绕过已排除的原稿。
        parent = document.id
        while parent:
            parent = await session.scalar(
                select(WorkspaceDocumentRequest.document_id).where(
                    func.json_extract(WorkspaceDocumentRequest.result_json, "$.document_id")
                    == parent,
                    func.json_extract(WorkspaceDocumentRequest.parameters_json, "$.action")
                    == "copy",
                )
            )
            if parent:
                sources.add(f"document:{parent}")

        async def visit(node: JsonValue, included: bool, inherited_sources: set[str]) -> None:
            if not isinstance(node, dict):
                return
            identity = node.get("id")
            if isinstance(identity, str) and identity in selected:
                found.add(identity)
                included = True
            if node.get("type") == "answer_reference":
                from app.modules.workspace_document.excerpt_schemas import AnswerReferenceNode
                from app.modules.workspace_document.excerpts import AnswerExcerptService

                reference = AnswerReferenceNode.model_validate(node)
                legacy = reference.children == [{"text": ""}]
                found_before = len(found)
                if not legacy:
                    for child in reference.children:
                        await visit(child, included, inherited_sources)
                if not included and len(found) == found_before:
                    return
                excerpt = await AnswerExcerptService.get(session, reference.excerpt.id)
                await AnswerExcerptService.require_allowed(session, excerpt)
                sources.update(inherited_sources | set(excerpt.source_ids))
                sources.add(f"excerpt:{excerpt.id}")
                if legacy:
                    parts.append(excerpt.content + "\n")
                return
            if node.get("type") == "object_reference" and included:
                from app.modules.workspace_document.reference_schemas import ObjectReferenceNode

                reference = ObjectReferenceNode.model_validate(node).reference
                sources.update(inherited_sources | {f"record:{reference.record_id}"})
                parts.append(f"[{reference.kind}:{reference.object_id}] {reference.title}\n")
                return
            source = node.get("source_id")
            if isinstance(source, str) and source.startswith(("record:", "library:", "document:")):
                inherited_sources = inherited_sources | {source}
            if included:
                sources.update(inherited_sources)
                text = node.get("text")
                if isinstance(text, str) and not references_only:
                    parts.append(text)
                formula = node.get("texExpression")
                if isinstance(formula, str):
                    parts.append(f"${formula}$")
            children = node.get("children")
            if isinstance(children, list):
                for child in children:
                    await visit(child, included, inherited_sources)
                if included:
                    url = node.get("url")
                    if isinstance(url, str) and not references_only:
                        parts.append(f" ({url})")
                    if not references_only:
                        parts.append("\n")

        for node in document.body:
            await visit(cast(JsonValue, node), not selected, set())
        text = "".join(parts).rstrip("\n")
        if (
            found != selected
            or selection.start > len(text)
            or (selection.end is not None and selection.end > len(text))
        ):
            raise CodedHTTPException(
                code="WORKSPACE_DOCUMENT_SELECTION_INVALID",
                status_code=422,
                detail="节点或选区不属于指定修订，请重新选择",
            )
        return DocumentReadSnapshot(
            **selection.model_dump(),
            title=document.title,
            content=text[selection.start : selection.end],
            source_ids=sorted(sources),
        )

    @staticmethod
    async def manage(
        session: AsyncSession, document_id: str, data: DocumentManagement
    ) -> DocumentManagementResult:
        async with session.begin():
            return await WorkspaceDocumentService.manage_core(session, document_id, data)

    @staticmethod
    async def manage_core(
        session: AsyncSession, document_id: str, data: DocumentManagement
    ) -> DocumentManagementResult:
        # 先取得写锁再回查请求，保证并发重试也只提交一次。
        await session.execute(
            update(WorkspaceDocument)
            .where(WorkspaceDocument.id == document_id)
            .values(revision=WorkspaceDocument.revision)
        )
        parameters = json.dumps(
            {"document_id": document_id, **data.model_dump(mode="json")}, sort_keys=True
        )
        previous = await session.get(WorkspaceDocumentRequest, data.request_id)
        if previous:
            if previous.parameters_json != parameters:
                raise CodedHTTPException(
                    code="WORKSPACE_DOCUMENT_REQUEST_CONFLICT",
                    status_code=409,
                    detail="同一请求的参数已变化，请重新操作",
                )
            return DocumentManagementResult.model_validate_json(previous.result_json)
        document = await WorkspaceDocumentService.get(session, document_id, include_deleted=True)
        if document.revision != data.base_revision or (
            (document.deleted_at is not None) != (data.action == "restore")
        ):
            raise CodedHTTPException(
                code="WORKSPACE_DOCUMENT_REVISION_CONFLICT",
                status_code=409,
                detail="工作稿修订或删除状态已变化，请重新读取后操作",
            )
        already_linked = data.action == "link" and bool(
            await session.scalar(
                select(WorkspaceDocument.id).where(
                    WorkspaceDocument.id == document_id,
                    WorkspaceDocumentService.linked_to(str(data.session_id)),
                )
            )
        )
        if not already_linked:
            await WorkspaceDocumentService.checkpoint(session, document, data.action)
        result_document = document
        if data.action == "copy":
            result_document = await WorkspaceDocumentService.create_core(
                session,
                WorkspaceDocumentCreate(
                    request_id=str(uuid4()),
                    title=data.title or document.title,
                    session_id=data.session_id,
                ),
            )
            result_document.body_json = document.body_json
            result_document.format_version = document.format_version
            await WorkspaceDocumentService.checkpoint(session, result_document, "copy")
        elif data.action == "restore_revision":
            assert data.revision is not None
            version = await WorkspaceDocumentService.read_revision(
                session, document_id, data.revision
            )
            document.title = version.title
            document.body_json = json.dumps(version.body, ensure_ascii=False)
            document.format_version = version.format_version
        elif data.action == "delete":
            document.deleted_at = utcnow()
        elif data.action == "restore":
            document.deleted_at = None
        elif data.action in ("link", "unlink"):
            identity = str(data.session_id)
            if data.action == "link":
                await WorkspaceDocumentService.validate_links(
                    session,
                    WorkspaceDocumentCreate(
                        request_id=data.request_id,
                        title=document.title,
                        session_id=data.session_id,
                    ),
                )
                await session.execute(
                    insert(WorkspaceDocumentSession)
                    .values(document_id=document_id, session_id=identity, is_linked=True)
                    .on_conflict_do_update(
                        index_elements=["document_id", "session_id"], set_={"is_linked": True}
                    )
                )
            else:
                await session.execute(
                    insert(WorkspaceDocumentSession)
                    .values(document_id=document_id, session_id=identity, is_linked=False)
                    .on_conflict_do_update(
                        index_elements=["document_id", "session_id"], set_={"is_linked": False}
                    )
                )
                if document.session_id == identity:
                    document.session_id = None
        if data.action not in ("copy", "checkpoint") and not already_linked:
            document.revision += 1
            document.updated_at = utcnow()
            await WorkspaceDocumentService.checkpoint(session, document, data.action)
        result = DocumentManagementResult(
            document_id=result_document.id,
            revision=result_document.revision,
            action=data.action,
            deleted=result_document.deleted_at is not None,
        )
        session.add(
            WorkspaceDocumentRequest(
                request_id=data.request_id,
                document_id=document_id,
                parameters_json=parameters,
                result_json=result.model_dump_json(),
            )
        )
        await session.flush()
        return result

    @staticmethod
    async def save(
        session: AsyncSession, document_id: str, data: WorkspaceDocumentSave
    ) -> WorkspaceDocumentOut:
        async with session.begin():
            return await WorkspaceDocumentService.save_core(session, document_id, data)

    @staticmethod
    async def save_core(
        session: AsyncSession,
        document_id: str,
        data: WorkspaceDocumentSave,
        *,
        checkpoint_reason: str | None = None,
    ) -> WorkspaceDocumentOut:
        await session.execute(
            update(WorkspaceDocument)
            .where(WorkspaceDocument.id == document_id)
            .values(revision=WorkspaceDocument.revision)
        )
        initial = await WorkspaceDocumentService.get(session, document_id)
        from app.modules.workspace_document.excerpts import AnswerExcerptService

        await AnswerExcerptService.validate_nodes(session, data.body)
        if checkpoint_reason:
            await WorkspaceDocumentService.checkpoint(session, initial, checkpoint_reason)
        elif initial.revision == 1:
            await WorkspaceDocumentService.checkpoint(session, initial, "created")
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
        await session.refresh(document)
        return document_out(document)
