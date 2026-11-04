from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.workspace_document.schemas import (
    WorkspaceDocumentCreate,
    WorkspaceDocumentOut,
    WorkspaceDocumentSave,
)
from app.modules.workspace_document.service import WorkspaceDocumentService, document_out
from app.shared.deps import get_db, require_launch_token

router = APIRouter(
    prefix="/api/workspace-documents",
    tags=["workspace-documents"],
    dependencies=[Depends(require_launch_token)],
)


@router.post("", response_model=WorkspaceDocumentOut, status_code=201)
async def create_document(
    data: WorkspaceDocumentCreate, session: AsyncSession = Depends(get_db)
) -> WorkspaceDocumentOut:
    return await WorkspaceDocumentService.create(session, data)


@router.get("/{document_id}", response_model=WorkspaceDocumentOut)
async def get_document(
    document_id: UUID, session: AsyncSession = Depends(get_db)
) -> WorkspaceDocumentOut:
    return document_out(await WorkspaceDocumentService.get(session, str(document_id)))


@router.put("/{document_id}", response_model=WorkspaceDocumentOut)
async def save_document(
    document_id: UUID, data: WorkspaceDocumentSave, session: AsyncSession = Depends(get_db)
) -> WorkspaceDocumentOut:
    return await WorkspaceDocumentService.save(session, str(document_id), data)
