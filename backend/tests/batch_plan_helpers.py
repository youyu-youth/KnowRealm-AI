"""批量回归按夹具中唯一任务的明确身份、版本和持久稿件修订提交。"""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.agent.runs.drafts import BatchDraftService
from app.modules.agent.runs.service import list_nonterminal_runs
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import AgentProposalOut


async def batch_request(
    factory: async_sessionmaker[AsyncSession], items: list[dict[str, Any]], session_id: str
) -> dict[str, Any]:
    async with factory() as session:
        runs = await list_nonterminal_runs(session, session_id)
    assert len(runs) <= 1, "夹具必须明确选择多个任务中的目标"
    if not runs:
        return {"intent": "NEW", "items": items}
    return {
        "intent": "EXTEND",
        "run_id": runs[0].id,
        "base_plan_version": runs[0].plan_version,
        "items": items,
    }


async def confirm_saved_batch(session: AsyncSession, proposal_id: str) -> AgentProposalOut:
    async with session.begin():
        draft = await BatchDraftService.find(session, proposal_id)
    return await ProposalService.confirm(
        session,
        proposal_id,
        draft_id=draft.id if draft is not None else None,
        draft_revision=draft.revision if draft is not None else None,
    )
