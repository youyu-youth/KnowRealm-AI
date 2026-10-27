"""批量计划回归使用实际持久稿件修订确认，旧延展保持原协议。"""

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.runs.drafts import BatchDraftService
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import AgentProposalOut


async def confirm_saved_batch(session: AsyncSession, proposal_id: str) -> AgentProposalOut:
    async with session.begin():
        draft = await BatchDraftService.find(session, proposal_id)
    return await ProposalService.confirm(
        session,
        proposal_id,
        draft_id=draft.id if draft is not None else None,
        draft_revision=draft.revision if draft is not None else None,
    )
