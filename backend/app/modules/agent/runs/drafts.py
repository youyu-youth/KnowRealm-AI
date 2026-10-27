"""复用提案生命周期，保存新建批量稿并按所见修订批准。"""

import json
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.modules.agent.runs.draft_models import BatchPlanDraft
from app.modules.agent.runs.draft_schemas import BatchDraftOut, BatchDraftSave
from app.modules.agent.runs.schemas import BatchPlanPayload, BatchPlanSnapshot
from app.modules.library.models import AgentProposal
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import ProposalStatus
from app.shared.errors import CodedHTTPException


def draft_conflict() -> CodedHTTPException:
    return CodedHTTPException(
        code="BATCH_DRAFT_REVISION_CONFLICT",
        status_code=409,
        detail="批量计划已变化，请重新读取预览",
    )


class BatchDraftService:
    @staticmethod
    async def find(session: AsyncSession, proposal_id: str) -> BatchPlanDraft | None:
        return await session.scalar(
            select(BatchPlanDraft).where(BatchPlanDraft.proposal_id == proposal_id)
        )

    @staticmethod
    async def ensure_core(session: AsyncSession, proposal: AgentProposal) -> object:
        from app.modules.agent.runs.plans import CompiledBatchPlan

        raw = json.loads(proposal.payload_json)
        if raw.get("intent") != "NEW":
            return None
        # 提案框架序列化会补齐默认 null；仅去掉这些已校验数据的默认值。
        raw["items"] = [
            {name: value for name, value in item.items() if value is not None}
            for item in raw["items"]
        ]
        payload = BatchPlanPayload.model_validate(raw)
        proposal.payload_json = payload.model_dump_json(exclude_none=True)
        if (
            proposal.target_id is not None
            or proposal.target_type is not None
            or payload.plan_version != 1
        ):
            raise draft_conflict()
        compiled = CompiledBatchPlan.compile(payload)
        await compiled.capture_snapshots(session)
        snapshot = compiled.snapshot_json()
        proposal.snapshot_json = snapshot
        draft = BatchPlanDraft(
            proposal_id=proposal.id,
            payload_json=payload.model_dump_json(exclude_none=True),
            snapshot_json=snapshot,
        )
        session.add(draft)
        await session.flush()
        return draft

    @staticmethod
    def out(draft: BatchPlanDraft, proposal: AgentProposal) -> BatchDraftOut:
        return BatchDraftOut(
            id=draft.id,
            proposal_id=proposal.id,
            revision=draft.revision,
            approved_revision=draft.approved_revision,
            proposal_status=ProposalStatus(proposal.status),
            error_code=proposal.error_code,
            payload=BatchPlanPayload.model_validate_json(draft.payload_json),
            snapshot=BatchPlanSnapshot.model_validate_json(draft.snapshot_json),
            saved_at=draft.updated_at,
        )

    @staticmethod
    async def read(session: AsyncSession, proposal_id: str) -> BatchDraftOut:
        proposal = await ProposalService.get(session, proposal_id)
        draft = await BatchDraftService.find(session, proposal_id)
        if draft is None:
            raise CodedHTTPException(
                code="PROPOSAL_EDIT_NOT_SUPPORTED",
                status_code=422,
                detail="仅新版新建批量计划支持编辑",
            )
        return BatchDraftService.out(draft, proposal)

    @staticmethod
    async def save(session: AsyncSession, proposal_id: str, body: BatchDraftSave) -> BatchDraftOut:
        from app.modules.agent.runs.plans import CompiledBatchPlan

        async with session.begin():
            # 与确认/拒绝共用提案写锁，避免保存和批准各自读到旧状态。
            claim = await session.execute(
                update(AgentProposal)
                .where(
                    AgentProposal.id == proposal_id, AgentProposal.status.in_(("PENDING", "FAILED"))
                )
                .values(status=AgentProposal.status)
            )
            if not isinstance(claim, CursorResult) or claim.rowcount != 1:
                await ProposalService.get(session, proposal_id)
                raise draft_conflict()
            proposal = await ProposalService.get(session, proposal_id)
            draft = await BatchDraftService.find(session, proposal_id)
            if draft is None or draft.revision != body.base_revision:
                raise draft_conflict()
            previous = BatchPlanPayload.model_validate_json(draft.payload_json)
            try:
                payload = BatchPlanPayload.model_validate(
                    {
                        **previous.model_dump(exclude_none=True),
                        "items": [item.model_dump(exclude_none=True) for item in body.items],
                    }
                )
            except ValidationError as exc:
                raise CodedHTTPException(
                    code="PROPOSAL_PAYLOAD_INVALID",
                    status_code=422,
                    detail="计划依赖或参数不符合要求",
                ) from exc
            if len(previous.items) != len(payload.items) or any(
                old.action != new.action or old.depends_on != new.depends_on
                for old, new in zip(previous.items, payload.items, strict=True)
            ):
                raise CodedHTTPException(
                    code="PROPOSAL_PAYLOAD_INVALID",
                    status_code=422,
                    detail="不支持删除、重排步骤或修改依赖",
                )
            compiled = CompiledBatchPlan.compile(payload)
            await compiled.capture_snapshots(session)
            draft.payload_json = payload.model_dump_json(exclude_none=True)
            draft.snapshot_json = compiled.snapshot_json()
            draft.revision += 1
            draft.updated_at = utcnow()
            proposal.error_code = None
            await session.flush()
            return BatchDraftService.out(draft, proposal)

    @staticmethod
    async def bind_confirmation(
        session: AsyncSession,
        proposal: AgentProposal,
        draft_id: str | None,
        revision: int | None,
        edited_payload: dict[str, Any] | None,
    ) -> dict[str, Any] | None:
        payload = BatchPlanPayload.model_validate_json(proposal.payload_json)
        if payload.intent != "NEW":
            if draft_id is not None or revision is not None or edited_payload is not None:
                raise draft_conflict()
            return None
        draft = await BatchDraftService.find(session, proposal.id)
        if (
            draft is None
            or draft.id != draft_id
            or draft.revision != revision
            or edited_payload is not None
        ):
            raise draft_conflict()
        draft.approved_revision = revision
        proposal.snapshot_json = draft.snapshot_json
        return BatchPlanPayload.model_validate_json(draft.payload_json).model_dump(
            mode="json", exclude_none=True
        )

    @staticmethod
    async def validate_approved(
        session: AsyncSession, proposal: AgentProposal, payload: dict[str, Any]
    ) -> dict[str, Any]:
        draft = await BatchDraftService.find(session, proposal.id)
        if (
            draft is None
            or draft.approved_revision != draft.revision
            or payload
            != BatchPlanPayload.model_validate_json(draft.payload_json).model_dump(
                mode="json", exclude_none=True
            )
        ):
            raise draft_conflict()
        return payload

    @staticmethod
    async def replay_matches(
        session: AsyncSession,
        proposal: AgentProposal,
        draft_id: str | None,
        revision: int | None,
        edited_payload: dict[str, Any] | None,
    ) -> bool:
        draft = await BatchDraftService.find(session, proposal.id)
        return (
            draft is not None
            and draft.id == draft_id
            and draft.approved_revision is not None
            and draft.approved_revision == revision
            and edited_payload is None
        )

    @staticmethod
    async def reject_core(session: AsyncSession, proposal: AgentProposal, replaced: bool) -> None:
        # 草稿保留供历史查看；拒绝提案不取消独立执行任务。
        pass
