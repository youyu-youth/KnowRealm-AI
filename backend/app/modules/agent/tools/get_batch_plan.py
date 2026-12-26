"""读取当前会话的待批准批量稿；编辑与批准继续复用原领域入口。"""

import json

from langchain_core.tools import tool

from app.modules.agent.budget.service import budgeted, mark_output
from app.modules.agent.runs.drafts import BatchDraftService
from app.modules.agent.runtime import current_agent_runtime
from app.modules.library.proposals import ProposalService
from app.modules.library.schemas import ProposalListQuery, ProposalStatus, ProposalType
from app.shared.errors import CodedHTTPException


@tool
@budgeted(lambda: json.dumps({"ok": False, "plans": []}))
async def get_batch_plan(proposal_id: str | None = None) -> str:
    """查询当前会话批量计划卡的实际保存内容、提案编号和草稿修订，不批准执行。

    不传编号时列出当前会话待批准的批量计划；多个候选时先向用户消歧，不猜目标。
    用户给尚未批准的原计划追加内容或改参数时，先查询本工具，再向
    plan_batch_operations 传 proposal_id、revision 作为 base_revision 和完整 items。
    保留既有步骤顺序和依赖，新增步骤放末尾；不要重建一张独立计划并声称旧卡作废。
    已批准的任务改用 get_run；没有任务编号时先不传参数列出当前会话任务，核对真实状态。
    原任务仍活跃才按 EXTEND 处理；已结束或取消的任务不能延展。旧格式卡先重新预览。
    """
    runtime = current_agent_runtime()
    if runtime is None:
        return json.dumps({"ok": False, "error": "AGENT_CONTEXT_UNBOUND", "plans": []})
    try:
        async with runtime.session_factory() as session:
            if proposal_id is None:
                proposals = await ProposalService.list_proposals(
                    session,
                    ProposalListQuery(
                        session_id=runtime.session_id,
                        proposal_type=ProposalType.OP_BATCH,
                        status=ProposalStatus.PENDING,
                    ),
                )
            else:
                proposal = await ProposalService.read(session, proposal_id)
                if (
                    proposal.session_id != runtime.session_id
                    or proposal.proposal_type != ProposalType.OP_BATCH
                ):
                    raise CodedHTTPException(
                        code="PROPOSAL_NOT_FOUND", status_code=404, detail="计划不存在"
                    )
                proposals = [proposal]
            plans: list[dict[str, object]] = []
            for proposal in proposals:
                draft = await BatchDraftService.find(session, proposal.id)
                if draft is None:
                    plans.append({"proposal_id": proposal.id, "requires_repreview": True})
                else:
                    saved = await BatchDraftService.read(session, proposal.id)
                    plans.append(
                        saved.model_dump(
                            mode="json",
                            exclude_none=True,
                            include={"proposal_id", "revision", "proposal_status", "payload"},
                        )
                    )
        body: dict[str, object] = {"ok": True, "plans": plans}
    except CodedHTTPException as exc:
        body = {"ok": False, "error": exc.code, "plans": []}
    payload = json.dumps(body, ensure_ascii=False, separators=(",", ":"))
    mark_output(payload)
    return payload
