"""批量计划编辑稿的读写入口；批准仍使用原提案确认 API。"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.runs.draft_schemas import (
    BatchDraftOut,
    BatchDraftSave,
    BatchRepreviewRequest,
)
from app.modules.agent.runs.drafts import BatchDraftService
from app.modules.library.schemas import AgentProposalOut
from app.shared.deps import get_db, require_launch_token

router = APIRouter(
    prefix="/api/proposals", tags=["batch-drafts"], dependencies=[Depends(require_launch_token)]
)


@router.get("/{proposal_id}/batch-draft", response_model=BatchDraftOut)
async def get_batch_draft(
    proposal_id: UUID, session: Annotated[AsyncSession, Depends(get_db)]
) -> BatchDraftOut:
    return await BatchDraftService.read(session, str(proposal_id))


@router.put("/{proposal_id}/batch-draft", response_model=BatchDraftOut)
async def save_batch_draft(
    proposal_id: UUID, body: BatchDraftSave, session: Annotated[AsyncSession, Depends(get_db)]
) -> BatchDraftOut:
    return await BatchDraftService.save(session, str(proposal_id), body)


@router.post("/{proposal_id}/batch-repreview", response_model=AgentProposalOut)
async def repreview_batch_plan(
    proposal_id: UUID,
    body: BatchRepreviewRequest,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> AgentProposalOut:
    return await BatchDraftService.repreview(session, str(proposal_id), body)
