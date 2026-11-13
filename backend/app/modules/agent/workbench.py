"""对话工作台只读投影：定位原领域事实，不调度、不复制业务状态。"""

import json
from typing import Literal, cast

from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.models import ChatSession
from app.modules.agent.operations.document_changes import DOCUMENT_CHANGE_TYPES
from app.modules.agent.runs.models import AgentOperation, AgentRun
from app.modules.agent.schemas import ChatScope
from app.modules.agent.session_service import ChatSessionService
from app.modules.agent.turns.models import ChatTurn, ChatTurnRun, ChatTurnToolEffect
from app.modules.jobs.models import ProcessingJob
from app.modules.learning_plan.draft_models import LearningPlanDraft
from app.modules.learning_plan.models import LearningGoal, LearningPlan
from app.modules.learning_plan.service import GoalService
from app.modules.library.models import AgentProposal
from app.modules.workspace_document.models import WorkspaceDocument
from app.modules.workspace_document.service import WorkspaceDocumentService
from app.shared.errors import CodedHTTPException

PLAN_PROPOSAL_TYPES = frozenset(
    {
        "OP_PLAN_DRAFT_UPDATE",
        "OP_PLAN_DRAFT_REWRITE",
        "OP_GOAL_CREATE",
        "OP_GOAL_UPDATE",
        "OP_PLAN_CONFIRM",
        "OP_PLAN_REGENERATE",
        "OP_PLAN_ITEM_UPDATE",
        "OP_PLAN_ITEM_COMPLETE",
        "OP_BATCH",
    }
)


class WorkbenchItemOut(BaseModel):
    kind: Literal["goal", "plan", "proposal", "run", "generation", "document"]
    id: str
    title: str
    status: str
    course_id: str | None = None
    goal_id: str | None = None
    version: int | None = None
    proposal_type: str | None = None
    message_id: str | None = None
    turn_id: str | None = None
    proposal_id: str | None = None
    run_id: str | None = None
    job_id: str | None = None
    draft_id: str | None = None
    draft_revision: int | None = None
    retry_generation_id: str | None = None
    error_code: str | None = None
    preview: dict[str, object] | None = None


class WorkbenchOut(BaseModel):
    items: list[WorkbenchItemOut]
    unavailable: bool = False


def object_json(value: str | None) -> dict[str, object]:
    parsed: object = json.loads(value or "{}")
    if not isinstance(parsed, dict):
        return {}
    return cast(dict[str, object], parsed)


def string_field(value: dict[str, object], key: str) -> str | None:
    field = value.get(key)
    return field if isinstance(field, str) else None


async def workbench_catalog(session: AsyncSession, session_id: str) -> WorkbenchOut:
    chat_out = await ChatSessionService.get_out(session, session_id)
    if chat_out is None:
        raise CodedHTTPException(
            code="CHAT_SESSION_NOT_FOUND", status_code=404, detail="对话不存在或已删除"
        )
    if chat_out.record_deleted or chat_out.course_deleted or chat_out.library_item_deleted:
        return WorkbenchOut(items=[], unavailable=True)
    chat = await session.get(ChatSession, session_id)
    assert chat is not None
    items: list[WorkbenchItemOut] = []
    goal_ids: set[str] = set()
    document_ids: set[str] = set()
    target_proposals = select(LearningPlanDraft.proposal_id).where(
        LearningPlanDraft.id.in_(
            select(AgentProposal.target_id).where(
                AgentProposal.session_id == session_id,
                AgentProposal.proposal_type.in_(("OP_PLAN_DRAFT_UPDATE", "OP_PLAN_DRAFT_REWRITE")),
            )
        ),
        LearningPlanDraft.deleted_at.is_(None),
    )
    proposals = await session.scalars(
        select(AgentProposal)
        .where(
            or_(AgentProposal.session_id == session_id, AgentProposal.id.in_(target_proposals)),
            AgentProposal.proposal_type.in_(PLAN_PROPOSAL_TYPES | DOCUMENT_CHANGE_TYPES),
        )
        .order_by(AgentProposal.created_at)
    )
    for proposal in proposals:
        payload = object_json(proposal.payload_json)
        is_document_change = proposal.proposal_type in DOCUMENT_CHANGE_TYPES
        if is_document_change and proposal.target_id:
            document_ids.add(proposal.target_id)
        snapshot = object_json(proposal.snapshot_json)
        result = object_json(proposal.result_json)
        goal_id = string_field(payload, "goal_id") or string_field(result, "goal_id")
        if goal_id:
            goal_ids.add(goal_id)
        items.append(
            WorkbenchItemOut(
                kind="proposal",
                id=proposal.id,
                title=string_field(payload, "title")
                or string_field(snapshot, "title")
                or string_field(payload, "content")
                or "",
                status=proposal.status,
                proposal_type=proposal.proposal_type,
                message_id=proposal.message_id,
                turn_id=string_field(payload, "turn_id") if is_document_change else None,
                goal_id=goal_id,
                proposal_id=proposal.id,
                run_id=string_field(result, "run_id"),
            )
        )
    runs = list(
        await session.scalars(
            select(AgentRun).where(AgentRun.session_id == session_id).order_by(AgentRun.created_at)
        )
    )
    run_ids = [run.id for run in runs]
    operations = list(
        await session.scalars(
            select(AgentOperation).where(
                or_(
                    AgentOperation.run_id.in_(run_ids),
                    func.json_extract(AgentOperation.authorization_json, "$.session_id")
                    == session_id,
                    AgentOperation.proposal_id.in_([item.id for item in items]),
                )
            )
        )
    )
    job_operations: dict[str, AgentOperation] = {}
    for operation in operations:
        payload = object_json(operation.payload_json)
        result = object_json(operation.result_json)
        if (
            operation.action
            in (
                "create_workspace_document",
                "copy_workspace_document",
                "restore_workspace_document",
                "restore_workspace_document_revision",
                "edit_workspace_document",
                "rewrite_workspace_document",
            )
            and operation.status == "SUCCEEDED"
        ):
            document_id = string_field(result, "document_id")
            if document_id:
                document_ids.add(document_id)
        goal_id = string_field(payload, "goal_id") or string_field(result, "goal_id")
        if goal_id:
            goal_ids.add(goal_id)
        job_id = string_field(result, "awaited_job_id")
        if operation.action == "generate_plan_draft" and job_id:
            job_operations[job_id] = operation
    run_origins = await session.execute(
        select(ChatTurnRun.run_id, ChatTurn)
        .join(ChatTurn, ChatTurn.id == ChatTurnRun.turn_id)
        .where(ChatTurnRun.run_id.in_(run_ids), ChatTurn.session_id == session_id)
        .order_by(ChatTurn.created_at)
    )
    origins: dict[str, ChatTurn] = {}
    for run_id, turn in run_origins:
        origins.setdefault(run_id, turn)
    for run in runs:
        items.append(
            WorkbenchItemOut(
                kind="run",
                id=run.id,
                title=run.instruction_text or "",
                status=run.status,
                version=run.plan_version,
                proposal_id=run.proposal_id,
                run_id=run.id,
                turn_id=origins[run.id].id if run.id in origins else None,
                message_id=origins[run.id].final_message_id if run.id in origins else None,
            )
        )
    if job_operations:
        jobs = await session.scalars(
            select(ProcessingJob)
            .where(ProcessingJob.id.in_(job_operations), ProcessingJob.job_type == "PLAN_DRAFT")
            .order_by(ProcessingJob.created_at)
        )
        for job in jobs:
            operation = job_operations[job.id]
            payload = object_json(job.input_json)
            result = object_json(job.result_json)
            goal_id = string_field(payload, "goal_id")
            if goal_id:
                goal_ids.add(goal_id)
            items.append(
                WorkbenchItemOut(
                    kind="generation",
                    id=job.id,
                    title="",
                    status=job.status,
                    goal_id=goal_id,
                    job_id=job.id,
                    run_id=operation.run_id,
                    proposal_id=string_field(result, "proposal_id"),
                    draft_id=string_field(result, "draft_id"),
                    draft_revision=(
                        value if isinstance(value := result.get("draft_revision"), int) else None
                    ),
                    turn_id=origins[operation.run_id].id if operation.run_id in origins else None,
                    message_id=(
                        origins[operation.run_id].final_message_id
                        if operation.run_id in origins
                        else None
                    ),
                    error_code=job.error_code,
                )
            )
    effects = await session.execute(
        select(ChatTurnToolEffect, ChatTurn)
        .join(ChatTurn, ChatTurn.id == ChatTurnToolEffect.turn_id)
        .where(
            ChatTurn.session_id == session_id,
            ChatTurnToolEffect.tool_name == "generate_learning_plan",
        )
        .order_by(ChatTurnToolEffect.created_at)
    )
    for effect, turn in effects:
        result = object_json(effect.result_json)
        plan = result.get("plan")
        goal_id = string_field(result, "goal_id")
        if goal_id:
            goal_ids.add(goal_id)
        status = (
            "SUCCEEDED"
            if effect.status == "SUCCEEDED"
            else (
                "PENDING"
                if turn.status == "QUEUED"
                else "RUNNING"
                if turn.status in {"RUNNING", "WAITING_JOB"}
                else turn.status
            )
        )
        if result.get("ok") is False:
            status = "FAILED"
        request = result.get("request")
        retry_id = (
            string_field(cast(dict[str, object], request), "retry_generation_id") or effect.id
            if isinstance(request, dict)
            else None
        )
        items.append(
            WorkbenchItemOut(
                kind="generation",
                id=effect.id,
                title="",
                status=status,
                goal_id=goal_id,
                turn_id=turn.id,
                message_id=turn.final_message_id,
                proposal_id=string_field(result, "proposal_id"),
                draft_id=string_field(result, "draft_id"),
                retry_generation_id=retry_id if status == "FAILED" else None,
                draft_revision=(
                    value if isinstance(value := result.get("draft_revision"), int) else None
                ),
                error_code=string_field(result, "error"),
                preview=cast(dict[str, object], plan) if isinstance(plan, dict) else None,
            )
        )
    by_proposal = {
        item.proposal_id: item for item in items if item.kind == "generation" and item.proposal_id
    }
    for item in items:
        if item.kind == "proposal" and item.id in by_proposal:
            origin = by_proposal[item.id]
            item.turn_id = origin.turn_id
            if not item.message_id:
                item.message_id = origin.message_id
    # 只有 COURSE 聚合课程目标；RECORD/LIBRARY_ITEM 不因 course_id 自动扩为全课。
    if chat.scope == ChatScope.COURSE and chat.course_id:
        goals = await GoalService.list_for_course(session, chat.course_id)
        goal_ids.update(goal.id for goal in goals or [])
    for goal_id in sorted(goal_ids):
        goal = await GoalService.get(session, goal_id)
        if goal is None:
            continue
        items.append(
            WorkbenchItemOut(
                kind="goal",
                id=goal.id,
                title=goal.title,
                status=goal.status,
                course_id=goal.course_id,
                goal_id=goal.id,
            )
        )
    visible_goal_ids = [item.id for item in items if item.kind == "goal"]
    plans = await session.scalars(
        select(LearningPlan)
        .join(LearningGoal, LearningGoal.id == LearningPlan.goal_id)
        .where(
            LearningGoal.id.in_(visible_goal_ids),
            LearningPlan.deleted_at.is_(None),
        )
        .order_by(LearningPlan.created_at)
    )
    goals_by_id = {item.id: item for item in items if item.kind == "goal"}
    for plan in plans:
        goal_item = goals_by_id[plan.goal_id]
        items.append(
            WorkbenchItemOut(
                kind="plan",
                id=plan.id,
                title=goal_item.title,
                status=plan.status,
                course_id=goal_item.course_id,
                goal_id=plan.goal_id,
                version=plan.plan_version,
            )
        )
    documents = await session.scalars(
        select(WorkspaceDocument)
        .where(
            or_(
                WorkspaceDocumentService.linked_to(session_id),
                WorkspaceDocument.id.in_(document_ids),
            ),
            WorkspaceDocument.deleted_at.is_(None),
            ~WorkspaceDocumentService.hidden_from(session_id),
        )
        .order_by(WorkspaceDocument.created_at)
    )
    items.extend(
        WorkbenchItemOut(
            kind="document",
            id=doc.id,
            title=doc.title,
            status="DRAFT",
            course_id=doc.course_id,
            draft_revision=doc.revision,
        )
        for doc in documents
    )
    return WorkbenchOut(items=items)
