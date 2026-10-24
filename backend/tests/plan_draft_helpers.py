"""计划确认回归共用的公开保存、读取与按修订确认接缝。"""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.learning_plan.draft_schemas import PlanDraftOut, PlanDraftSave
from app.modules.learning_plan.drafts import PlanDraftService
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import AgentProposalOut


async def confirm_saved_plan(session: AsyncSession, proposal_id: str) -> AgentProposalOut:
    draft = await PlanDraftService.read(session, proposal_id)
    return await ProposalService.confirm(
        session, proposal_id, draft_id=draft.id, draft_revision=draft.revision
    )


async def save_plan_edit(
    session: AsyncSession, proposal_id: str, payload: dict[str, Any]
) -> PlanDraftOut:
    draft = await PlanDraftService.read(session, proposal_id)
    return await PlanDraftService.save(
        session,
        proposal_id,
        PlanDraftSave.model_validate({"base_revision": draft.revision, "payload": payload}),
    )
