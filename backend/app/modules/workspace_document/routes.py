from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.workspace_document.digest_schemas import DocumentDigestSources
from app.modules.workspace_document.digest_sources import document_digest_sources
from app.modules.workspace_document.excerpt_schemas import (
    AnswerExcerptCreate,
    AnswerExcerptOut,
    AnswerSourceOut,
)
from app.modules.workspace_document.excerpts import AnswerExcerptService
from app.modules.workspace_document.reference_schemas import (
    ObjectReferenceList,
    ObjectReferencePreview,
    ReferenceKind,
)
from app.modules.workspace_document.references import ObjectReferenceService
from app.modules.workspace_document.schemas import (
    DocumentHistorySummary,
    DocumentListOut,
    DocumentListQuery,
    DocumentManagement,
    DocumentManagementResult,
    WorkspaceDocumentCreate,
    WorkspaceDocumentOut,
    WorkspaceDocumentSave,
)
from app.modules.workspace_document.service import WorkspaceDocumentService
from app.shared.deps import get_db, require_launch_token

router = APIRouter(
    prefix="/api/workspace-documents",
    tags=["workspace-documents"],
    dependencies=[Depends(require_launch_token)],
)


@router.post("/answer-excerpts", response_model=AnswerExcerptOut, status_code=201)
async def create_answer_excerpt(
    data: AnswerExcerptCreate, session: AsyncSession = Depends(get_db)
) -> AnswerExcerptOut:
    return await AnswerExcerptService.create(session, data)


@router.get("/answer-excerpts/{excerpt_id}/source", response_model=AnswerSourceOut)
async def answer_excerpt_source(
    excerpt_id: UUID, session: AsyncSession = Depends(get_db)
) -> AnswerSourceOut:
    return await AnswerExcerptService.source(session, str(excerpt_id))


@router.get("/object-references", response_model=ObjectReferenceList)
async def object_references(
    session_id: UUID | None = None,
    query: str = Query(default="", max_length=200),
    session: AsyncSession = Depends(get_db),
) -> ObjectReferenceList:
    return await ObjectReferenceService.list_references(
        session, str(session_id) if session_id else None, query
    )


@router.get("/object-references/{kind}/{object_id}", response_model=ObjectReferencePreview)
async def object_reference_preview(
    kind: ReferenceKind,
    object_id: UUID,
    session_id: UUID | None = None,
    session: AsyncSession = Depends(get_db),
) -> ObjectReferencePreview:
    return await ObjectReferenceService.preview(
        session, kind, str(object_id), str(session_id) if session_id else None
    )


@router.get("", response_model=DocumentListOut)
async def list_documents(
    query: Annotated[DocumentListQuery, Query()], session: AsyncSession = Depends(get_db)
) -> DocumentListOut:
    return await WorkspaceDocumentService.list_documents(session, query)


@router.get("/{document_id}/history", response_model=list[DocumentHistorySummary])
async def document_history(
    document_id: UUID,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=30, ge=1, le=100),
    session: AsyncSession = Depends(get_db),
) -> list[DocumentHistorySummary]:
    return await WorkspaceDocumentService.history(
        session, str(document_id), offset=offset, limit=limit
    )


@router.get("/{document_id}/digest-sources", response_model=list[DocumentDigestSources])
async def digest_sources(
    document_id: UUID, session: AsyncSession = Depends(get_db)
) -> list[DocumentDigestSources]:
    return await document_digest_sources(session, str(document_id))


@router.get("/{document_id}/revisions/{revision}", response_model=WorkspaceDocumentOut)
async def document_revision(
    document_id: UUID, revision: int, session: AsyncSession = Depends(get_db)
) -> WorkspaceDocumentOut:
    return await WorkspaceDocumentService.read_revision(session, str(document_id), revision)


@router.post("/{document_id}/manage", response_model=DocumentManagementResult)
async def manage_document(
    document_id: UUID, data: DocumentManagement, session: AsyncSession = Depends(get_db)
) -> DocumentManagementResult:
    return await WorkspaceDocumentService.manage(session, str(document_id), data)


@router.post("", response_model=WorkspaceDocumentOut, status_code=201)
async def create_document(
    data: WorkspaceDocumentCreate, session: AsyncSession = Depends(get_db)
) -> WorkspaceDocumentOut:
    return await WorkspaceDocumentService.create(session, data)


@router.get("/{document_id}", response_model=WorkspaceDocumentOut)
async def get_document(
    document_id: UUID, session: AsyncSession = Depends(get_db)
) -> WorkspaceDocumentOut:
    return await WorkspaceDocumentService.read_current(session, str(document_id))


@router.put("/{document_id}", response_model=WorkspaceDocumentOut)
async def save_document(
    document_id: UUID, data: WorkspaceDocumentSave, session: AsyncSession = Depends(get_db)
) -> WorkspaceDocumentOut:
    return await WorkspaceDocumentService.save(session, str(document_id), data)
