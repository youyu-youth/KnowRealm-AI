"""保存与修订不授予业务执行权，确认仍由提案事务内的领域校验器执法。"""

import json
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.modules.learning_plan.draft_models import LearningPlanDraft, LearningPlanDraftRevision
from app.modules.learning_plan.draft_schemas import (
    PlanDraftContent,
    PlanDraftOut,
    PlanDraftRestore,
    PlanDraftSave,
)
from app.modules.learning_plan.models import LearningPlan, LearningPlanItem
from app.modules.library.models import AgentProposal
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import ProposalStatus
from app.shared.errors import CodedHTTPException


def draft_conflict() -> CodedHTTPException:
    return CodedHTTPException(
        code="PLAN_DRAFT_REVISION_CONFLICT",
        status_code=409,
        detail="草稿修订已变化或与确认预览不一致，请重新读取后确认",
    )


class PlanDraftService:
    @staticmethod
    async def pending_for_goal(
        session: AsyncSession, goal_id: str, session_id: str
    ) -> list[dict[str, object]]:
        rows = await session.execute(
            select(AgentProposal, LearningPlanDraft)
            .outerjoin(LearningPlanDraft, LearningPlanDraft.proposal_id == AgentProposal.id)
            .where(
                AgentProposal.proposal_type.in_(("OP_PLAN_CONFIRM", "OP_PLAN_REGENERATE")),
                AgentProposal.status.in_(("PENDING", "FAILED")),
                AgentProposal.session_id == session_id,
                func.json_extract(AgentProposal.payload_json, "$.goal_id") == goal_id,
                LearningPlanDraft.deleted_at.is_(None),
            )
            .order_by(AgentProposal.created_at)
        )
        result: list[dict[str, object]] = []
        for proposal, draft in rows:
            raw = (
                (await PlanDraftService.content(session, draft)).payload_json
                if draft is not None
                else proposal.payload_json
            )
            result.append(
                {
                    "proposal_id": proposal.id,
                    "status": proposal.status,
                    "draft_id": draft.id if draft is not None else None,
                    "draft_revision": draft.revision if draft is not None else None,
                    "payload": PlanDraftContent.model_validate_json(raw).model_dump(mode="json"),
                }
            )
        return result

    @staticmethod
    async def find(session: AsyncSession, proposal_id: str) -> LearningPlanDraft | None:
        return await session.scalar(
            select(LearningPlanDraft).where(
                LearningPlanDraft.proposal_id == proposal_id, LearningPlanDraft.deleted_at.is_(None)
            )
        )

    @staticmethod
    async def ensure_core(session: AsyncSession, proposal: AgentProposal) -> LearningPlanDraft:
        if proposal.proposal_type not in ("OP_PLAN_CONFIRM", "OP_PLAN_REGENERATE"):
            raise CodedHTTPException(
                code="PROPOSAL_EDIT_NOT_SUPPORTED", status_code=422, detail="该提案不支持计划编辑稿"
            )
        payload = PlanDraftContent.model_validate_json(proposal.payload_json)
        base_plan_id = None
        if proposal.proposal_type == "OP_PLAN_REGENERATE":
            snapshot = json.loads(proposal.snapshot_json or "{}")
            base_plan_id = await session.scalar(
                select(LearningPlan.id).where(
                    LearningPlan.goal_id == str(payload.goal_id),
                    LearningPlan.plan_version == snapshot.get("active_plan_version"),
                )
            )
        draft_id = str(uuid4())
        now = utcnow()
        historical_applied = proposal.status == "APPLIED"
        # 首条写语句取得 SQLite 写锁，重复打开/并发保存/确认共享相同的串行边界。
        inserted = await session.execute(
            insert(LearningPlanDraft)
            .values(
                id=draft_id,
                proposal_id=proposal.id,
                goal_id=str(payload.goal_id),
                base_plan_id=base_plan_id,
                revision=1,
                approved_revision=1 if historical_applied else None,
                original_available=not historical_applied,
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing(index_elements=["proposal_id"])
        )
        if isinstance(inserted, CursorResult) and inserted.rowcount == 1:
            items = [item for phase in payload.phases for item in phase.items]
            actual_items: list[LearningPlanItem] = []
            if historical_applied and proposal.result_json:
                result: object = json.loads(proposal.result_json)
                plan_id = (
                    cast("dict[str, object]", result).get("plan_id")
                    if isinstance(result, dict)
                    else None
                )
                if isinstance(plan_id, str):
                    actual_items = list(
                        (
                            await session.scalars(
                                select(LearningPlanItem)
                                .where(LearningPlanItem.plan_id == plan_id)
                                .order_by(LearningPlanItem.priority)
                            )
                        ).all()
                    )
            if len(actual_items) == len(items):
                for item, actual in zip(items, actual_items, strict=True):
                    item.draft_item_id = UUID(actual.id)
            else:
                for item in items:
                    item.draft_item_id = uuid4()
            session.add(
                LearningPlanDraftRevision(
                    draft_id=draft_id,
                    revision=1,
                    payload_json=payload.model_dump_json(),
                    created_at=now,
                )
            )
            await session.flush()
        draft = await PlanDraftService.find(session, proposal.id)
        assert draft is not None
        return draft

    @staticmethod
    async def content(
        session: AsyncSession, draft: LearningPlanDraft, revision: int | None = None
    ) -> LearningPlanDraftRevision:
        row = await session.scalar(
            select(LearningPlanDraftRevision).where(
                LearningPlanDraftRevision.draft_id == draft.id,
                LearningPlanDraftRevision.revision
                == (revision if revision is not None else draft.revision),
            )
        )
        if row is None:
            raise draft_conflict()
        return row

    @staticmethod
    async def out(
        session: AsyncSession,
        draft: LearningPlanDraft,
        proposal: AgentProposal,
        revision: int | None = None,
    ) -> PlanDraftOut:
        row = await PlanDraftService.content(session, draft, revision)
        return PlanDraftOut(
            id=draft.id,
            proposal_id=proposal.id,
            goal_id=draft.goal_id,
            base_plan_id=draft.base_plan_id,
            revision=row.revision,
            approved_revision=draft.approved_revision,
            original_available=draft.original_available,
            decision_reason=(
                "REPLACED"
                if draft.decision_reason == "REPLACED"
                else "DISCARDED"
                if draft.decision_reason == "DISCARDED"
                else None
            ),
            proposal_status=proposal.status,
            payload=PlanDraftContent.model_validate_json(row.payload_json),
            saved_at=row.created_at,
        )

    @staticmethod
    async def save_core(
        session: AsyncSession, draft: LearningPlanDraft, payload: PlanDraftContent
    ) -> None:
        previous = PlanDraftContent.model_validate_json(
            (await PlanDraftService.content(session, draft)).payload_json
        )
        known_ids = {item.draft_item_id for phase in previous.phases for item in phase.items}
        locked_before = [
            (phase.title, item)
            for phase in previous.phases
            for item in phase.items
            if item.user_locked
        ]
        locked_after = [
            (phase.title, item)
            for phase in payload.phases
            for item in phase.items
            if item.user_locked
        ]
        if locked_before != locked_after:
            raise CodedHTTPException(
                code="PLAN_DRAFT_INVALID", status_code=422, detail="不能更换保留项的身份或内容"
            )
        seen: set[UUID] = set()
        for phase in payload.phases:
            for item in phase.items:
                if item.draft_item_id is None:
                    item.draft_item_id = uuid4()
                elif item.draft_item_id not in known_ids:
                    raise CodedHTTPException(
                        code="PLAN_DRAFT_INVALID",
                        status_code=422,
                        detail="草稿条目身份不属于当前修订",
                    )
                if item.draft_item_id in seen:
                    raise CodedHTTPException(
                        code="PLAN_DRAFT_INVALID", status_code=422, detail="草稿条目身份不能重复"
                    )
                seen.add(item.draft_item_id)
        if payload == previous:
            return
        draft.revision += 1
        draft.updated_at = utcnow()
        session.add(
            LearningPlanDraftRevision(
                draft_id=draft.id,
                revision=draft.revision,
                payload_json=payload.model_dump_json(),
                created_at=draft.updated_at,
            )
        )
        await session.flush()

    @staticmethod
    async def bind_confirmation(
        session: AsyncSession,
        proposal: AgentProposal,
        draft_id: str | None,
        revision: int | None,
        edited_payload: dict[str, object] | None,
    ) -> dict[str, object] | None:
        draft = await PlanDraftService.find(session, proposal.id)
        if draft is None:
            raise draft_conflict()
        if draft_id != draft.id or revision != draft.revision or edited_payload is not None:
            raise draft_conflict()
        payload = PlanDraftContent.model_validate_json(
            (await PlanDraftService.content(session, draft)).payload_json
        )
        draft.approved_revision = revision
        return payload.business_payload(regenerate=proposal.proposal_type == "OP_PLAN_REGENERATE")

    @staticmethod
    async def item_ids(session: AsyncSession, proposal_id: str) -> list[str] | None:
        draft = await PlanDraftService.find(session, proposal_id)
        if draft is None or draft.approved_revision is None:
            return None
        content = PlanDraftContent.model_validate_json(
            (await PlanDraftService.content(session, draft, draft.approved_revision)).payload_json
        )
        return [str(item.draft_item_id) for phase in content.phases for item in phase.items]

    @staticmethod
    async def read(
        session: AsyncSession, proposal_id: str, revision: int | None = None
    ) -> PlanDraftOut:
        async with session.begin():
            proposal = await ProposalService.get(session, proposal_id)
            draft = await PlanDraftService.ensure_core(session, proposal)
            await session.refresh(proposal)
            return await PlanDraftService.out(session, draft, proposal, revision)

    @staticmethod
    async def save(
        session: AsyncSession, proposal_id: str, body: PlanDraftSave | PlanDraftRestore
    ) -> PlanDraftOut:
        async with session.begin():
            proposal = await ProposalService.get(session, proposal_id)
            draft = await PlanDraftService.ensure_core(session, proposal)
            await session.refresh(proposal)
            if proposal.status not in (ProposalStatus.PENDING.value, ProposalStatus.FAILED.value):
                raise CodedHTTPException(
                    code="PROPOSAL_ALREADY_DECIDED",
                    status_code=409,
                    detail="提案已处理，请重新生成预览",
                )
            if draft.revision != body.base_revision:
                raise draft_conflict()
            if isinstance(body, PlanDraftRestore):
                row = await PlanDraftService.content(session, draft, body.restore_revision)
                payload = PlanDraftContent.model_validate_json(row.payload_json)
                current = (await PlanDraftService.out(session, draft, proposal)).payload
                current_ids = {
                    item.draft_item_id for phase in current.phases for item in phase.items
                }
                for phase in payload.phases:
                    for item in phase.items:
                        if item.draft_item_id not in current_ids:
                            item.draft_item_id = None
            else:
                payload = body.payload
            await ProposalService.validate_draft_edit(
                session,
                proposal,
                payload.business_payload(regenerate=proposal.proposal_type == "OP_PLAN_REGENERATE"),
            )
            await PlanDraftService.save_core(session, draft, payload)
            return await PlanDraftService.out(session, draft, proposal)

    @staticmethod
    async def replay_matches(
        session: AsyncSession,
        proposal: AgentProposal,
        draft_id: str | None,
        revision: int | None,
        edited_payload: dict[str, object] | None,
    ) -> bool:
        draft = await PlanDraftService.find(session, proposal.id)
        return (
            draft is not None
            and draft.id == draft_id
            and draft.approved_revision is not None
            and draft.approved_revision == revision
            and edited_payload is None
        )

    @staticmethod
    async def reject_core(session: AsyncSession, proposal: AgentProposal, replaced: bool) -> None:
        draft = await PlanDraftService.ensure_core(session, proposal)
        draft.decision_reason = "REPLACED" if replaced else "DISCARDED"
