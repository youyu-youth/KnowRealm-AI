"""学习计划版本删除，复用 L3 授权、执行前快照及操作回执。"""

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.operations.registry import OperationLevel, OperationSpec, register_operation
from app.modules.agent.schemas import PlanDeletePayload, PlanDeleteSnapshot
from app.modules.course.service import CourseService
from app.modules.learning_plan.schemas import PlanDeleteOut
from app.modules.learning_plan.service import PlanService
from app.modules.library.schemas import ProposalType
from app.shared.errors import CodedHTTPException

DELETE_PLAN_ACTION = "delete_plan"


async def capture_plan_delete_state(
    session: AsyncSession, payload: PlanDeletePayload
) -> PlanDeleteSnapshot:
    found = await PlanService.get_with_goal(session, payload.plan_id)
    if found is None:
        raise CodedHTTPException(
            code="PLAN_NOT_FOUND", status_code=404, detail="学习计划不存在或已删除"
        )
    plan, goal = found
    course = await CourseService.get(session, goal.course_id)
    assert course is not None
    items = await PlanService.list_items(session, plan.id)
    return PlanDeleteSnapshot(
        plan_id=plan.id,
        goal_id=goal.id,
        course_id=goal.course_id,
        course_name=course.name,
        title=goal.title,
        plan_version=plan.plan_version,
        status=plan.status,
        updated_at=plan.updated_at,
        goal_updated_at=goal.updated_at,
        item_versions={
            item.id: item.updated_at for item in sorted(items, key=lambda item: item.id)
        },
    )


def resolve_plan_target(payload: PlanDeletePayload) -> tuple[str, str]:
    return "plan", payload.plan_id


async def apply_plan_delete(
    session: AsyncSession, payload: PlanDeletePayload, _execution_id: str
) -> PlanDeleteOut:
    found = await PlanService.get_with_goal(session, payload.plan_id)
    if found is None:
        raise CodedHTTPException(
            code="PLAN_NOT_FOUND", status_code=404, detail="学习计划不存在或已删除"
        )
    return await PlanService.soft_delete_core(session, *found)


register_operation(
    OperationSpec(
        action=DELETE_PLAN_ACTION,
        proposal_type=ProposalType.OP_PLAN_DELETE,
        level=OperationLevel.L3,
        payload_schema=PlanDeletePayload,
        result_schema=PlanDeleteOut,
        applier=apply_plan_delete,
        capture_state=capture_plan_delete_state,
        target_resolver=resolve_plan_target,
        undo_reason="学习计划删除暂无恢复入口，学习目标、资料与既有学习成果保留",
    )
)
