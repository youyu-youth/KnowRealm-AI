"""复用提案生命周期保存批量稿，按所见修订批准，旧卡通过新预览继续。"""

import json
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.modules.agent.runs.draft_models import BatchPlanDraft
from app.modules.agent.runs.draft_schemas import (
    BatchDraftOut,
    BatchDraftSave,
    BatchRepreviewRequest,
)
from app.modules.agent.runs.schemas import BatchPlanPayload, BatchPlanSnapshot
from app.modules.library.models import AgentProposal
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import (
    AgentProposalOut,
    ProposalCreateRequest,
    ProposalStatus,
    ProposalType,
)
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
        from app.modules.agent.runs.plans import CompiledBatchPlan, extension_run

        raw = json.loads(proposal.payload_json)
        if raw.get("intent") not in ("NEW", "EXTEND"):
            return None
        # 提案框架序列化会补齐默认 null；仅去掉这些已校验数据的默认值。
        raw["items"] = [
            {name: value for name, value in item.items() if value is not None}
            for item in raw["items"]
        ]
        payload = BatchPlanPayload.model_validate(raw)
        proposal.payload_json = payload.model_dump_json(exclude_none=True)
        if payload.intent == "NEW" and (
            proposal.target_id is not None
            or proposal.target_type is not None
            or payload.plan_version != 1
        ):
            raise draft_conflict()
        compiled = CompiledBatchPlan.compile(payload)
        if payload.intent == "EXTEND":
            if proposal.target_type != "agent_run" or proposal.target_id != payload.run_id:
                raise draft_conflict()
            run = await extension_run(session, payload, proposal.session_id)
            await compiled.bind_extension(session, run)
        await compiled.capture_snapshots(session)
        proposal.payload_json = payload.model_dump_json(exclude_none=True)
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
            source_proposal_id=draft.source_proposal_id,
        )

    @staticmethod
    async def read(session: AsyncSession, proposal_id: str) -> BatchDraftOut:
        proposal = await ProposalService.get(session, proposal_id)
        draft = await BatchDraftService.find(session, proposal_id)
        if draft is None:
            raise CodedHTTPException(
                code="PROPOSAL_EDIT_NOT_SUPPORTED",
                status_code=422,
                detail="旧格式计划需重新预览后编辑",
            )
        return BatchDraftService.out(draft, proposal)

    @staticmethod
    async def save(session: AsyncSession, proposal_id: str, body: BatchDraftSave) -> BatchDraftOut:
        async with session.begin():
            return await BatchDraftService.save_core(session, proposal_id, body)

    @staticmethod
    async def save_core(
        session: AsyncSession, proposal_id: str, body: BatchDraftSave
    ) -> BatchDraftOut:
        from app.modules.agent.runs.plans import CompiledBatchPlan, extension_run

        # 与确认/拒绝共用提案写锁，避免保存和批准各自读到旧状态。
        claim = await session.execute(
            update(AgentProposal)
            .where(AgentProposal.id == proposal_id, AgentProposal.status.in_(("PENDING", "FAILED")))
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
        if (
            len(payload.items) < len(previous.items)
            or (previous.intent != "NEW" and len(payload.items) != len(previous.items))
            or any(
                old.action != new.action
                or old.depends_on != new.depends_on
                or old.operation_id != new.operation_id
                for old, new in zip(
                    previous.items, payload.items[: len(previous.items)], strict=True
                )
            )
        ):
            raise CodedHTTPException(
                code="PROPOSAL_PAYLOAD_INVALID",
                status_code=422,
                detail="不支持删除、重排步骤或修改依赖",
            )
        compiled = CompiledBatchPlan.compile(payload)
        if payload.intent == "EXTEND":
            run = await extension_run(session, payload, proposal.session_id)
            await compiled.extension_operations(session, run)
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
        if payload.intent is None:
            raise CodedHTTPException(
                code="BATCH_PLAN_REPREVIEW_REQUIRED",
                status_code=409,
                detail="旧计划需重新预览后批准",
            )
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
    async def repreview(
        session: AsyncSession, proposal_id: str, body: BatchRepreviewRequest
    ) -> AgentProposalOut:
        async with session.begin():
            return await BatchDraftService.repreview_core(session, proposal_id, body)

    @staticmethod
    async def repreview_core(
        session: AsyncSession, proposal_id: str, body: BatchRepreviewRequest
    ) -> AgentProposalOut:
        from app.modules.agent.runs.models import AgentRun
        from app.modules.agent.runs.plans import (
            PLAN_TARGET_TYPE,
            CompiledBatchPlan,
            extension_run,
            parse_plan_payload,
        )

        await session.execute(
            update(AgentProposal)
            .where(AgentProposal.id == proposal_id)
            .values(status=AgentProposal.status)
        )
        source = await ProposalService.get(session, proposal_id)
        if source.proposal_type != ProposalType.OP_BATCH:
            raise CodedHTTPException(
                code="PROPOSAL_EDIT_NOT_SUPPORTED", status_code=422, detail="仅支持批量计划"
            )
        replacement = await session.scalar(
            select(BatchPlanDraft).where(BatchPlanDraft.source_proposal_id == proposal_id)
        )
        if replacement is not None:
            saved = BatchPlanPayload.model_validate_json(replacement.payload_json)
            if (
                body.intent != saved.intent
                or (body.run_id is not None and body.run_id != saved.run_id)
                or (
                    body.base_plan_version is not None
                    and body.base_plan_version != saved.base_plan_version
                )
            ):
                raise draft_conflict()
            return await ProposalService.read(session, replacement.proposal_id)
        if source.status not in (ProposalStatus.PENDING, ProposalStatus.FAILED):
            raise CodedHTTPException(
                code="PROPOSAL_ALREADY_DECIDED", status_code=409, detail="提案已处理"
            )
        draft = await BatchDraftService.find(session, proposal_id)
        previous = (
            BatchPlanPayload.model_validate_json(draft.payload_json)
            if draft
            else parse_plan_payload(source)
        )
        run_id = body.run_id or previous.run_id or source.target_id
        if body.intent == "EXTEND":
            run = await session.get(AgentRun, run_id) if run_id else None
            if run is None or run.session_id != source.session_id:
                raise CodedHTTPException(
                    code="AGENT_RUN_NOT_FOUND", status_code=404, detail="请明确要延展的任务"
                )
            base_version = (
                body.base_plan_version if body.base_plan_version is not None else run.plan_version
            )
        else:
            if body.run_id is not None or body.base_plan_version is not None:
                raise draft_conflict()
            run_id = None
            base_version = None
        raw = previous.model_dump(mode="json", exclude_none=True)
        raw.update(intent=body.intent, plan_version=base_version + 1 if base_version else 1)
        raw.pop("run_id", None)
        raw.pop("base_plan_version", None)
        if body.intent == "EXTEND":
            raw.update(run_id=run_id, base_plan_version=base_version)
        if body.intent == "NEW":
            for item in raw["items"]:
                item.pop("operation_id", None)
        else:
            payload = BatchPlanPayload.model_validate(raw)
            run = await extension_run(session, payload, source.session_id)
            compiled = CompiledBatchPlan.compile(payload)
            await compiled.bind_extension(session, run, refresh=True)
            raw = payload.model_dump(mode="json", exclude_none=True)
        created = await ProposalService.create_core(
            session,
            ProposalCreateRequest(
                proposal_type=ProposalType.OP_BATCH,
                payload=raw,
                session_id=source.session_id,
                message_id=source.message_id,
                target_type=PLAN_TARGET_TYPE if run_id else None,
                target_id=run_id,
            ),
        )
        new_draft = await BatchDraftService.find(session, created.id)
        assert new_draft is not None
        new_draft.source_proposal_id = source.id
        source.status = ProposalStatus.REJECTED.value
        source.error_code = "BATCH_PLAN_REPREVIEW_REQUIRED"
        source.decided_at = utcnow()
        await session.flush()
        return created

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
